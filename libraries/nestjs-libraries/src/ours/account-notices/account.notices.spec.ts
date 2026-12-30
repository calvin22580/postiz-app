// The emails about account changes: who gets which, and what they say. The
// database and the mail provider are stand-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import type { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import type { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import type { AccountNoticesRepository } from './account.notices.repository';

vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('./account.notices.repository', () => ({ AccountNoticesRepository: class {} }));

import { accountDeletedEmail, assistantConnectedEmail, channelConnectedEmail, channelRemovedEmail, passwordChangedEmail } from './account.notices.emails';
import { AccountNoticesService, SETTLING_DAYS } from './account.notices.service';

const DAY = 24 * 60 * 60 * 1000;
const row = (id: string, more: object = {}) => ({
  id, name: `Channel ${id}`, customName: null as string | null, providerIdentifier: 'facebook',
  inBetweenSteps: false, internalId: id, rootInternalId: 'login', ...more,
});
const make = ({ age = 30, rows = [] as ReturnType<typeof row>[] } = {}) => {
  const repository = {
    account: vi.fn(async (): Promise<{ email: string } | null> => ({ email: 'owner@example.co.uk' })),
    business: vi.fn(async () => ({ name: 'Smith & Sons', createdAt: new Date(Date.now() - age * DAY) })),
    owners: vi.fn(async () => [{ user: { email: 'owner@example.co.uk' } }, { user: { email: 'partner@example.co.uk' } }]),
    channels: vi.fn(async () => rows),
    app: vi.fn(async (): Promise<{ name: string } | null> => ({ name: 'Claude' })),
    owned: vi.fn(async () => [{ organizationId: 'org-1' }, { organizationId: 'org-2' }]),
    disconnectApps: vi.fn(async () => 0),
  };
  const organisations = { updateApiKey: vi.fn(async () => ({ id: 'x' })) };
  const deliver = vi.fn(async (..._: any[]): Promise<any> => ({}));
  const mail = { hasProvider: vi.fn(() => true), emailService: { sendEmail: deliver } };
  const service = new AccountNoticesService(
    repository as unknown as AccountNoticesRepository,
    organisations as unknown as OrganizationService,
    {
      getSocialIntegration: (id: string) =>
        ({ facebook: { name: 'Facebook Page', pageRequiredToPost: true }, tumblr: { name: 'Tumblr' } })[id],
    } as unknown as IntegrationManager,
    mail as unknown as EmailService
  );
  const sent = () => deliver.mock.calls.map(([to, subject]) => [to, subject]);
  return { service, repository, organisations, mail, deliver, sent };
};

beforeEach(() => {
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
  vi.stubEnv('EMAIL_FROM_NAME', 'Kanosena');
  vi.stubEnv('EMAIL_FROM_ADDRESS', 'no-reply@example.test');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => { vi.restoreAllMocks(); });

describe('a new password', () => {
  it('disconnects assistants, replaces the keys of the businesses they own, then says so', async () => {
    const { service, repository, organisations, mail, sent } = make();
    repository.disconnectApps.mockResolvedValue(2);
    await service.passwordChanged('user-1');
    expect(repository.disconnectApps).toHaveBeenCalledWith('user-1');
    expect(organisations.updateApiKey.mock.calls).toEqual([['org-1'], ['org-2']]);
    await vi.waitFor(() => expect(sent()).toEqual([['owner@example.co.uk', 'Your password has been changed']]));
    expect(mail.emailService.sendEmail.mock.calls[0][2]).toContain('disconnected your AI assistants');
    // these can't be switched off, so no line about email choices
    expect(mail.emailService.sendEmail.mock.calls[0][2]).toContain('We always send these emails');
    expect(mail.emailService.sendEmail.mock.calls[0][2]).not.toContain('preferences');
  });

  it('replaces the other keys when one can’t be', async () => {
    const { service, organisations, sent } = make();
    organisations.updateApiKey.mockRejectedValueOnce(new Error('down'));
    await service.passwordChanged('user-1');
    expect(organisations.updateApiKey.mock.calls).toEqual([['org-1'], ['org-2']]);
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
  });

  it('disconnects assistants even when they can’t be counted', async () => {
    const { AccountNoticesRepository: Repository } = await vi.importActual<typeof import('./account.notices.repository')>('./account.notices.repository');
    const oAuthAuthorization = { count: vi.fn(async () => 2), updateMany: vi.fn(async () => ({ count: 3 })) };
    const none = {} as any;
    const repository = new Repository(none, none, none, none, none, { model: { oAuthAuthorization } } as any);
    expect(await repository.disconnectApps('user-1')).toBe(2);
    oAuthAuthorization.count.mockRejectedValue(new Error('down'));
    expect(await repository.disconnectApps('user-1')).toBe(0);
    expect(oAuthAuthorization.updateMany).toHaveBeenCalledTimes(2);
    expect(oAuthAuthorization.updateMany).toHaveBeenLastCalledWith({ where: { userId: 'user-1', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it('never fails the reset, whatever goes wrong', async () => {
    const { service, repository, organisations, mail, sent } = make();
    repository.disconnectApps.mockRejectedValue(new Error('down'));
    await expect(service.passwordChanged('user-1')).resolves.toBeUndefined();
    // the rest still happens
    expect(organisations.updateApiKey).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    repository.account.mockRejectedValue(new Error('down'));
    await expect(service.passwordChanged('user-1')).resolves.toBeUndefined();
    repository.account.mockResolvedValue({ email: 'owner@example.co.uk' });
    mail.emailService.sendEmail.mockRejectedValue(new Error('down'));
    await expect(service.passwordChanged('user-1')).resolves.toBeUndefined();
  });
});

describe('channels', () => {
  // Tumblr's own blog has its login's id, and signing in again marks it the same way
  it('leaves out one still waiting for a Page, but not a working one', async () => {
    const { service } = make({ rows: [
      row('a', { customName: 'High Street' }),
      row('b', { inBetweenSteps: true, internalId: 'login' }),
      row('c', { inBetweenSteps: true }),
      row('renewed', { internalId: 'login' }),
      row('d', { providerIdentifier: 'gone' }),
      row('e', { providerIdentifier: 'tumblr', inBetweenSteps: true, internalId: 'login' }),
    ] });
    expect(await service.channels('org-1')).toEqual([
      { id: 'a', name: 'High Street', platform: 'Facebook Page' },
      { id: 'c', name: 'Channel c', platform: 'Facebook Page' },
      { id: 'd', name: 'Channel d', platform: 'gone' },
      { id: 'e', name: 'Channel e', platform: 'Tumblr' },
    ]);
  });

  const old = { id: 'old', name: 'Old Page', platform: 'Facebook Page' };

  it('tells every owner about one that came or went', async () => {
    const added = make({ rows: [row('old'), row('new')] });
    await added.service.channelsChanged('org-1', [old]);
    expect(added.sent()).toEqual([
      ['owner@example.co.uk', 'A channel was connected'],
      ['partner@example.co.uk', 'A channel was connected'],
    ]);
    expect(added.mail.emailService.sendEmail.mock.calls[0][2]).toContain('“Channel new” (Facebook Page)');
    const removed = make();
    await removed.service.channelsChanged('org-1', [old]);
    expect(removed.sent()).toEqual([
      ['owner@example.co.uk', 'A channel was disconnected'],
      ['partner@example.co.uk', 'A channel was disconnected'],
    ]);
    expect(removed.mail.emailService.sendEmail.mock.calls[0][2]).toContain('“Old Page” (Facebook Page)');
  });

  it('says nothing about signing in again, or when it can’t tell', async () => {
    const same = make({ rows: [row('old')] });
    await same.service.channelsChanged('org-1', [old]);
    expect(same.sent()).toEqual([]);
    const unknown = make({ rows: [row('new')] });
    await unknown.service.channelsChanged('org-1', null);
    unknown.repository.channels.mockRejectedValue(new Error('down'));
    expect(await unknown.service.channels('org-1')).toBeNull();
    await unknown.service.channelsChanged('org-1', [old]);
    expect(unknown.sent()).toEqual([]);
  });

  it('doesn’t email about each one a new business connects, but does about one that goes', async () => {
    const young = make({ age: SETTLING_DAYS - 1, rows: [row('new')] });
    await young.service.channelsChanged('org-1', []);
    expect(young.sent()).toEqual([]);
    await young.service.channelsChanged('org-1', [old, { ...old, id: 'new' }]);
    expect(young.sent().map(([, subject]) => subject)).toEqual(['A channel was disconnected', 'A channel was disconnected']);
  });
});

it('an assistant goes to whoever let it in and the owners, a deleted account to the person themselves', async () => {
  const { service, sent, repository, deliver } = make();
  await service.assistantConnected('partner@example.co.uk', 'org-1', 'app');
  await service.accountDeleted('partner@example.co.uk');
  expect(sent()).toEqual([
    ['partner@example.co.uk', 'An AI assistant was connected'],
    ['owner@example.co.uk', 'An AI assistant was connected'],
    ['partner@example.co.uk', 'Your Kanosena account has been deleted'],
  ]);
  // only the person who let it in can see it in AI assistants
  expect(deliver.mock.calls[0][2]).toContain('/connect-claude');
  expect(deliver.mock.calls[1][2]).not.toContain('/connect-claude');
  expect(deliver.mock.calls[1][2]).toContain('Someone in your business let it in');
  repository.app.mockResolvedValue(null);
  await service.assistantConnected('partner@example.co.uk', 'org-1', 'app');
  expect(deliver.mock.calls[3][2]).toContain('<p>An AI assistant was allowed to use Smith &amp; Sons');
});

it('tries three times, and never puts the address in the log', async () => {
  const { service, deliver } = make();
  const logged = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  deliver.mockRejectedValue(new Error('refused me@example.co.uk'));
  await service.accountDeleted('me@example.co.uk');
  expect(deliver).toHaveBeenCalledTimes(3);
  expect(logged).toHaveBeenCalled();
  expect(JSON.stringify(logged.mock.calls)).not.toContain('example.co.uk');
});

it('sends nothing without an email provider', async () => {
  const { service, mail } = make();
  mail.hasProvider.mockReturnValue(false);
  await service.accountDeleted('me@example.co.uk');
  expect(mail.emailService.sendEmail).not.toHaveBeenCalled();
});

describe('the words', () => {
  const at = new Date('2026-07-01T11:05:00Z');
  const page = { name: 'Page', platform: 'Instagram\n(Facebook Business)' };

  it('escape and shorten names other people typed', () => {
    const bad = '<img src=x>' + 'a'.repeat(100);
    for (const { html } of [
      channelConnectedEmail('Smith', [{ name: bad, platform: 'X' }], at),
      channelRemovedEmail('Smith', [{ name: bad, platform: 'X' }], at),
      assistantConnectedEmail('Smith', bad, at),
    ]) {
      expect(html).not.toContain('<img');
      expect(html).not.toContain('a'.repeat(60));
      expect(html).not.toMatch(/undefined|“”/);
    }
    // a name can't carry an address into our email
    expect(assistantConnectedEmail('Smith', 'secure-login.example.com', at).html).toContain('<p>An AI assistant was allowed');
    expect(channelConnectedEmail('Smith', [{ name: 'https://bad.example', platform: 'Tumblr' }], at).html).toContain('<p>Tumblr was connected');
  });

  it('give the UK time, and say how to undo it', () => {
    const emails = [
      passwordChangedEmail(at, 1), channelConnectedEmail('Smith', [page], at), channelRemovedEmail('Smith', [page, page], at),
      assistantConnectedEmail('Smith', 'Claude', at),
    ];
    for (const { html } of emails) {
      expect(html).toContain('01/07/2026, 12:05 BST');
      expect(html).toContain('https://app.example.test/auth/forgot');
      expect(html).toContain('https://app.example.test/help-account-access.html');
      expect(html).not.toMatch(/undefined|Postiz/);
    }
    expect(emails[0].html).toContain('disconnected your AI assistant.');
    expect(passwordChangedEmail(at, 0).html).not.toContain('AI');
    expect(emails[1].html).toContain('(Instagram (Facebook Business)) was connected');
    expect(emails[2].subject).toBe('2 channels were disconnected');
    // no way back in once the account is gone: only a person can help
    expect(accountDeletedEmail(at).html).toContain('mailto:support@kanosena.com');
    expect(accountDeletedEmail(at).html).not.toContain('/auth/forgot');
  });
});
