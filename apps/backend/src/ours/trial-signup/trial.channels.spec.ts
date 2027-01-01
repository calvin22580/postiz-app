// OURS: real connection handlers and workspace policy. All stored data,
// providers, signed payloads and Redis state are fictional and in memory.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type { Organization } from '@prisma/client';
import { IntegrationsController } from '@gitroom/backend/api/routes/integrations.controller';
import { NoAuthIntegrationsController } from '@gitroom/backend/api/routes/no.auth.integrations.controller';
import { EnterpriseController } from '@gitroom/backend/api/routes/enterprise.controller';
import { PublicIntegrationsController } from '@gitroom/backend/public-api/routes/v1/public.integrations.controller';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { TrialChannelRepository } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.repository';
import { TrialChannelService } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.service';
import { RESTRICTED_NOTE } from '@gitroom/nestjs-libraries/ours/connector/connector.config';

const redis = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
const verifyJWT = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/auth/auth.service', () => ({ AuthService: { verifyJWT } }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/telegram/telegram.provider', () => ({
  OursTelegramProvider: class {
    getBotLinks = () => ({ bot: 'test' });
    getBotId = async () => ({});
  },
}));
vi.mock('@gitroom/nestjs-libraries/integrations/social/moltbook.provider', () => ({ MoltbookProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));
vi.mock('@gitroom/nestjs-libraries/upload/multer.stream.engine', () => ({ streamUploadOptions: () => ({}) }));
vi.mock('@gitroom/nestjs-libraries/chat/validation.schemas.helper', () => ({ getValidationSchemas: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/automations/automation.service', () => ({ AutomationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({ EncryptionService: class {}, integrationEncryptedFields: [] }));
vi.mock('@gitroom/backend/services/auth/permissions/permissions.service', () => ({ PermissionsService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('sharp', () => ({ default: vi.fn() }));

const trial = { id: 'trial' } as Organization;
const existing = { id: 'review' } as Organization;
const approved = ['facebook', 'instagram', 'threads', 'x', 'tumblr', 'discord', 'bluesky', 'wordpress', 'listmonk', 'telegram'];
const blocked = ['sandbox', 'instagram-standalone', 'linkedin-page', 'tiktok', 'youtube', 'devto', 'new-provider'];

function setup(identifier = 'youtube') {
  const findUnique = vi.fn(async ({ where }) => {
    const key = where.organizationId_period_metric;
    expect(key).toEqual({ organizationId: expect.any(String), period: 'lifetime', metric: 'publicTrialSignups' });
    return key.organizationId === trial.id ? { id: 'signup' } : null;
  });
  const repository = new TrialChannelRepository({ model: { oursUsageCounter: { findUnique } } } as never, null!);
  const generateAuthUrl = vi.fn(async () => ({ url: 'fictional', state: 'state', codeVerifier: 'proof' }));
  const authenticate = vi.fn();
  const fetchPageInformation = vi.fn();
  const providers = [...approved, ...blocked];
  const hidden = new Set<string>();
  const getMigrationTarget = vi.fn();
  const manager = {
    getAllowedSocialsIntegrations: () => providers,
    getLinkableSocialsIntegrations: () => providers,
    isHiddenProvider: (id: string) => hidden.has(id),
    getAllIntegrations: async () => ({
      social: providers.filter(id => !hidden.has(id)).map(identifier => ({ identifier, name: identifier })), article: [] as never[],
    }),
    getMigrationTarget,
    getSocialIntegration: (identifier: string) => ({
      identifier, generateAuthUrl, authenticate, fetchPageInformation, multiAdd: true, isChromeExtension: true,
    }),
  } as any;
  const policy = new TrialChannelService(repository, manager);
  const channel = { id: 'saved', internalId: 'account', providerIdentifier: identifier, inBetweenSteps: true };
  const store = {
    getIntegrationById: vi.fn(async () => channel),
    getIntegrationsList: vi.fn(async () => [channel]),
    enableChannel: vi.fn(),
  };
  const service = new IntegrationService(store as any, null!, manager, null!, null!, null!, null!, policy);
  const orgs = { getOrgById: async (id: string) => ({ id }), getOrgByApiKey: async () => trial } as any;
  const web = new IntegrationsController(manager, service, null!, null!, null!, null!);
  const callback = new NoAuthIntegrationsController(manager, service, null!, orgs, null!);
  const api = new PublicIntegrationsController(service, null!, null!, null!, manager, null!, null!, null!, orgs, null!, null!);
  const enterprise = new EnterpriseController(manager, orgs, service, null!);
  const state = new Map([
    ['organization:state', trial.id], ['login:state', 'proof'], ['provider:state', identifier],
    ['connectLink:token', JSON.stringify({ org: trial.id, integration: identifier })],
  ]);
  redis.get.mockImplementation(async (key: string) => state.get(key));
  return { web, api, callback, enterprise, state, service, store, hidden, getMigrationTarget,
    generateAuthUrl, authenticate, fetchPageInformation, findUnique, policy };
}

// OURS (2026-12-19): upstream v2.30.0 binds a connection to the browser that asked for it.
const browser = { cookies: { connect: 'tab' } } as never;
const reply = () => ({ cookie: vi.fn() }) as never;

beforeEach(() => {
  vi.stubEnv('OURS_RESTRICTED_PROVIDERS', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('public trial channel access', () => {
  it('limits the active workspace after signup closes and preserves the owner/review catalogue', async () => {
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
    const f = setup();
    expect((await f.web.availableChannels(trial)).social.map(p => p.identifier)).toEqual(approved);
    expect((await f.web.availableChannels(existing)).social.map(p => p.identifier)).toEqual([...approved, ...blocked]);
    for (const id of approved) {
      await expect(f.web.getIntegrationUrl(id, '', '', '', '', trial, browser, reply())).resolves.toEqual({ url: 'fictional' });
    }
    await expect(f.api.getIntegrationUrl('x', '', existing)).resolves.toEqual({ url: 'fictional' });
    await expect(f.web.getIntegrationUrl('tiktok', 'account', '', '', '', existing, browser, reply())).resolves.toEqual({ url: 'fictional' });
  });

  it.each(blocked)('denies %s before dashboard, API or enterprise OAuth or Redis writes', async id => {
    const f = setup(id);
    await expect(f.web.getIntegrationUrl(id, '', '', '', '', trial, browser, reply())).rejects.toThrow(ForbiddenException);
    await expect(f.api.getIntegrationUrl(id, 'account', trial)).rejects.toThrow(ForbiddenException);
    verifyJWT.mockReturnValue({ apiKey: 'fictional', redirectUrl: 'fictional', provider: id });
    await f.enterprise.redirectParams('fictional');
    expect(f.generateAuthUrl).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('checks the migrated target and the original provider even on refresh', async () => {
    const f = setup();
    f.getMigrationTarget.mockReturnValue('youtube');
    await expect(f.api.getIntegrationUrl('instagram', 'account', trial)).rejects.toThrow(ForbiddenException);
    f.getMigrationTarget.mockReturnValue('instagram');
    await expect(f.web.getIntegrationUrl('youtube', 'account', '', '', '', trial, browser, reply())).rejects.toThrow(ForbiddenException);
    expect(f.generateAuthUrl).not.toHaveBeenCalled();
  });

  it('offers the open channels only, and respects hidden providers on both surfaces', async () => {
    const f = setup();
    await expect(f.api.getIntegrationUrl('youtube', '', trial)).rejects.toMatchObject({
      status: 403, response: { channelUnavailable: true, err: true },
    });
    expect((await f.web.availableChannels(trial)).social.map(p => p.identifier)).toEqual(approved);
    f.hidden.add('facebook');
    await expect(f.api.getIntegrationUrl('facebook', '', trial)).rejects.toThrow(ForbiddenException);
    expect((await f.web.availableChannels(trial)).social.map(p => p.identifier)).toEqual(approved.slice(1));
    expect(f.generateAuthUrl).not.toHaveBeenCalled();
  });

  // Add Channel, onboarding, "Your first week" and the phone list all show
  // the channels as this answer lists them.
  it('offers a new workspace Facebook first, whatever the catalogue’s order, and leaves the others as they were', async () => {
    const catalogue = ['x', 'linkedin-page', 'threads', 'instagram', 'facebook', 'discord', 'bluesky', 'wordpress', 'listmonk', 'tumblr', 'telegram'];
    const manager = {
      isHiddenProvider: () => false,
      getAllIntegrations: async () => ({ social: catalogue.map(identifier => ({ identifier, name: identifier })), article: [] as never[] }),
    } as any;
    const repository = { fromPublicSignup: async (id: string) => id === trial.id } as unknown as TrialChannelRepository;
    const policy = new TrialChannelService(repository, manager);
    expect((await policy.offered(trial.id)).social.map(p => p.identifier)).toEqual(approved);
    expect((await policy.offered(existing.id)).social.map(p => p.identifier)).toEqual(catalogue);
  });

  it('rejects new and previously issued connect links without contacting a provider', async () => {
    const f = setup();
    await expect(f.api.createConnectLink(trial, { integration: 'youtube' })).rejects.toMatchObject({ status: 403 });
    await expect(f.service.createConnectLink(trial.id, 'tiktok')).rejects.toThrow(ForbiddenException);
    await expect(f.callback.getConnectLink('token')).rejects.toThrow(ForbiddenException);
    await expect(f.callback.startConnectLink('token')).rejects.toThrow(ForbiddenException);
    await expect(f.service.startConnectLink('token')).rejects.toThrow(ForbiddenException);
    expect(f.generateAuthUrl).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('still allows an approved connection link and a review workspace callback', async () => {
    const f = setup('discord');
    await expect(f.service.startConnectLink('token')).resolves.toEqual({ url: 'fictional' });
    expect(redis.set).toHaveBeenCalledWith('organization:state', trial.id, 'EX', 3600);
    f.state.set('organization:state', existing.id);
    f.state.set('provider:state', 'youtube');
    f.state.set('browser:state', 'tab');
    f.authenticate.mockResolvedValue('fictional refusal');
    await expect(f.callback.connectSocialMedia('youtube', { state: 'state', code: 'fake', timezone: '0' }, browser))
      .rejects.toMatchObject({ message: 'fictional refusal' });
    expect(f.authenticate).toHaveBeenCalledOnce();
  });

  it('uses the saved state workspace before token exchange, even without a saved provider', async () => {
    const f = setup();
    const body = { code: 'fictional', state: 'state', timezone: '0', organizationId: existing.id };
    await expect(f.callback.connectSocialMedia('youtube', body)).rejects.toThrow(ForbiddenException);
    f.state.delete('provider:state');
    await expect(f.callback.connectSocialMedia('sandbox', body)).rejects.toThrow(ForbiddenException);
    expect(f.authenticate).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('uses the stored provider for authenticated and public single and multiple page saves', async () => {
    const f = setup('linkedin-page');
    for (const fields of [{ page: 'one' }, { pages: ['one', 'two'] }]) {
      const body = { state: 'state', integration: 'facebook', ...fields };
      await expect(f.web.saveProviderPage(trial, 'saved', body)).rejects.toThrow(ForbiddenException);
      await expect(f.callback.saveProviderPage('saved', body)).rejects.toThrow(ForbiddenException);
    }
    expect(f.store.getIntegrationById).toHaveBeenCalledWith(trial.id, 'saved');
    expect(f.fetchPageInformation).not.toHaveBeenCalled();
  });

  it('blocks setup helpers, extension refresh and manual reactivation', async () => {
    const f = setup();
    f.hidden.add('telegram');
    await expect(f.web.getTelegramLinks(trial)).rejects.toThrow(ForbiddenException);
    await expect(f.web.getUpdates({ word: 'test' }, trial)).rejects.toThrow(ForbiddenException);
    await expect(f.web.moltbookRegister({ name: 'test', description: 'test' }, trial)).rejects.toThrow(ForbiddenException);
    await expect(f.web.moltbookStatus('test', trial)).rejects.toThrow(ForbiddenException);
    verifyJWT.mockReturnValue({ integrationId: 'saved', organizationId: trial.id, internalId: 'account', provider: 'youtube' });
    await expect(f.callback.extensionRefreshCookies({ jwt: 'test', cookies: 'test' })).rejects.toThrow(ForbiddenException);
    await expect(f.web.enableChannel(trial, 'saved')).rejects.toThrow(ForbiddenException);
    expect(f.authenticate).not.toHaveBeenCalled();
    expect(f.store.enableChannel).not.toHaveBeenCalled();
  });

  it('opens the Telegram setup helpers to a trial workspace', async () => {
    const f = setup();
    await expect(f.web.getTelegramLinks(trial)).resolves.toEqual({ bot: 'test' });
    await expect(f.web.getUpdates({ word: 'test' }, trial)).resolves.toEqual({});
  });

  it('does not fall back to unrestricted access if the origin query fails', async () => {
    const f = setup();
    f.findUnique.mockRejectedValue(new Error('offline'));
    await expect(f.web.availableChannels(trial)).rejects.toThrow('offline');
    await expect(f.web.getIntegrationUrl('youtube', '', '', '', '', trial, browser, reply())).rejects.toThrow('offline');
    expect(f.generateAuthUrl).not.toHaveBeenCalled();
  });
});

// OURS (2026-12-21): Add Channel, onboarding and the phone list name the
// platforms a review still limits; the assistant connector's catalogue is unchanged.
describe('platforms limited until review', () => {
  const note = RESTRICTED_NOTE;

  it('labels each restricted platform on the tile and explains it in the tooltip', async () => {
    vi.stubEnv('OURS_RESTRICTED_PROVIDERS', ' threads , tiktok,linkedin-page');
    const f = setup();
    const offered = (await f.web.availableChannels(existing)).social;
    const byId = Object.fromEntries(offered.map(p => [p.identifier, p]));
    expect(offered.map(p => p.identifier)).toEqual([...approved, ...blocked]);
    for (const id of ['threads', 'tiktok', 'linkedin-page']) {
      expect(byId[id]).toMatchObject({ name: `${id} (limited until review)`, toolTip: note });
    }
    for (const id of ['facebook', 'x', 'sandbox', 'youtube']) {
      expect(byId[id]).toEqual({ identifier: id, name: id });
    }
    expect((await f.policy.available(existing.id)).social.find(p => p.identifier === 'tiktok'))
      .toEqual({ identifier: 'tiktok', name: 'tiktok' });
  });

  it('leaves the catalogue alone when nothing is restricted, and keeps trial workspaces to their own list', async () => {
    vi.stubEnv('OURS_RESTRICTED_PROVIDERS', '');
    const f = setup();
    expect((await f.web.availableChannels(existing)).social.every(p => p.name === p.identifier)).toBe(true);
    vi.stubEnv('OURS_RESTRICTED_PROVIDERS', 'threads,tiktok,facebook');
    expect((await f.web.availableChannels(trial)).social.map(p => [p.identifier, p.name])).toEqual([
      ['facebook', 'facebook (limited until review)'], ['instagram', 'instagram'], ['threads', 'threads (limited until review)'],
      ['x', 'x'], ['tumblr', 'tumblr'],
      ['discord', 'discord'], ['bluesky', 'bluesky'], ['wordpress', 'wordpress'], ['listmonk', 'listmonk'], ['telegram', 'telegram'],
    ]);
  });

  it('keeps a platform\'s own tooltip after the review note', async () => {
    vi.stubEnv('OURS_RESTRICTED_PROVIDERS', 'threads');
    const manager = {
      isHiddenProvider: () => false,
      getAllIntegrations: async () => ({
        social: [{ identifier: 'threads', name: 'Threads', toolTip: 'Use your Threads profile.' }], article: [] as never[],
      }),
    } as any;
    const repository = { fromPublicSignup: async () => false } as unknown as TrialChannelRepository;
    const [threads] = (await new TrialChannelService(repository, manager).offered(existing.id)).social;
    expect(threads).toEqual({ identifier: 'threads', name: 'Threads (limited until review)', toolTip: `${note} Use your Threads profile.` });
  });
});

// OURS (2026-12-15): the shared list normally starts a provider lookup
// for missing scopes. The read-only assistant review must skip it.
it('skips the background scope check only for review lists', async () => {
  const { web, service, store } = setup('discord');
  store.getIntegrationsList.mockResolvedValue([]);
  const repair = vi.spyOn(service, 'fillMissingScopes').mockResolvedValue(undefined);
  expect(await web.getIntegrationList(existing, '1')).toEqual({ integrations: [] });
  expect(store.getIntegrationsList).toHaveBeenCalledWith(existing.id);
  expect(repair).not.toHaveBeenCalled();
  await web.getIntegrationList(existing);
  expect(repair).toHaveBeenCalledExactlyOnceWith(existing.id, []);
});
