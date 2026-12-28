// OURS (2026-12-23): what a connection has to get right before a draft is
// scheduled, and what the owner hears. Nothing here reaches a database, a
// channel or a mail server.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';

vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/calendar.service', () => ({ CalendarService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/calendar.repository', () => ({ CalendarRepository: class {} }));
vi.mock('./connector.service', () => ({ ConnectorService: class {} }));

import {
  CHANGED, ConnectorScheduleService, NOT_CONFIRMED, ONCE_ONLY, OTHER_CONNECTION, SCHEDULING_OFF,
} from './connector.schedule.service';

const org = 'org-1';
const caller = { connectionId: 'connection-1', userId: 'user-1', token: 'kct1_example' };
const photo = 'https://media.example.test/roof.jpg';
const PLAN_LIMIT = 'You’ve used all your scheduled posts this month.';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z'), toFake: ['Date'] });
  vi.stubEnv('OURS_MCP_CONNECTOR', 'true');
  vi.stubEnv('OURS_MCP_CONNECTOR_SCHEDULE', org);
  vi.stubEnv('OURS_MCP_CONNECTOR_SCHEDULE_PLATFORMS', 'facebook');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
  vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function setup() {
  const post = {
    id: 'post-1', group: 'group-1', state: 'DRAFT', creationMethod: 'MCP', parentPostId: null as string | null,
    integrationId: 'channel-1', content: 'Porch roofs & gutters', delay: 0, intervalInDays: null as number | null,
    publishDate: new Date('2026-12-23T15:15:00Z'), updatedAt: new Date('2026-12-23T09:00:00Z'),
    image: [{ id: 'photo-1', path: photo, alt: 'A new roof' }] as Record<string, unknown>[],
    tags: [{ tag: { name: 'Launch' } }],
  };
  const settings: Record<string, unknown> = { __type: 'facebook', post_type: 'post' };
  const record = { connectionId: caller.connectionId, scheduledAt: null as Date | null };
  const connection = {
    oauthApp: { name: 'Claude' }, user: { id: 'user-1', email: 'owner@example.invalid', sessionsValidAfter: null as Date | null },
  };
  const repository = {
    connection: vi.fn(async (): Promise<typeof connection | null> => connection),
    emails: vi.fn(async () => ['owner@example.invalid', 'partner@example.invalid']),
    saved: vi.fn(),
    post: vi.fn(async (): Promise<typeof record | null> => record),
    claim: vi.fn(async (_org: string, _post: string, _connection: string, data: { scheduledAt: Date }) => {
      if (record.scheduledAt) return false;
      record.scheduledAt = data.scheduledAt;
      return true;
    }),
    release: vi.fn(async () => { record.scheduledAt = null; }),
    scheduledSince: vi.fn(async () => 1),
    settledMedia: vi.fn(async (_org: string, paths: string[]) => new Set(paths)),
  };
  const channel = { status: 'ready', restriction: undefined as string | undefined };
  const plan = { allowed: true, reason: null as string | null };
  const connector = {
    channelAvailability: vi.fn(async () => ({ channels: { 'channel-1': channel } })),
    savingAllowed: vi.fn(async () => plan),
  };
  const calendar = {
    getPostsByGroup: vi.fn(async () => ({ group: post.group, posts: [post], settings, calendarCheck: 'f'.repeat(64), siblings: [] as never[] })),
    createPost: vi.fn(async (_org: string, _body: any, _session: any) => { post.state = 'QUEUE'; }),
  };
  const held = new Map<string, string>();
  const integration = { id: 'channel-1', name: 'Example Roofing', providerIdentifier: 'facebook', internalId: 'page-1' };
  const posts = {
    getPostsRecursively: vi.fn(async (): Promise<unknown[]> => [post]),
    validatePosts: vi.fn(async () => [{ valid: true, errors: true }] as object[]),
    mapTypeToPost: vi.fn(async (body: any) => structuredClone({
      ...body, posts: body.posts.map((p: any) => ({
        ...p, value: p.value.map((v: any) => ({ ...v, content: v.content.replace(/&(?!amp;)/g, '&amp;') })),
      })),
    })),
  };
  const provider = { name: 'Facebook Page', editor: 'normal' };
  const plugs: object[] = [];
  const notifications = { inAppNotification: vi.fn(async () => undefined), sendEmail: vi.fn(async () => undefined) };
  const service = new ConnectorScheduleService(
    repository as never, connector as never, calendar as never, { pages: async () => held } as never, posts as never,
    { getIntegrationById: async () => integration, getPlugs: async () => plugs } as never,
    { getSocialIntegration: () => provider } as never, notifications as never
  );
  const show = async () => {
    const { approvalCode, ...shown } = await service.show(org, caller, post.id) as
      Awaited<ReturnType<ConnectorScheduleService['show']>> & { approvalCode?: string; problems?: string[] };
    return { ...shown, approvalCode: approvalCode! };
  };
  const approve = ({ id, approvalCode, channel, publishesAt, openingWords }: Awaited<ReturnType<typeof show>>, from = caller) =>
    service.schedule(org, from, { id, approvalCode, channel, publishesAt, openingWords });
  return { service, post, settings, record, connection, repository, channel, plan, calendar, held, integration, provider, plugs, posts, notifications, show, approve };
}

describe('showing a draft for approval', () => {
  it('reads back a formatted post and its replies as each platform gets them, with the settings as saved', async () => {
    const s = setup();
    const thumbnail = 'https://media.example.test/thumb.jpg';
    s.post.content = '<p>Porch roofs &amp; gutters</p><p></p><p><strong>Free</strong> quotes</p>';
    const reply = {
      ...s.post, id: 'post-2', parentPostId: 'post-1', content: '<p>Call us</p>', delay: 5,
      image: [{ id: 'clip-1', path: 'https://media.example.test/clip.mp4', thumbnail }],
    };
    s.calendar.getPostsByGroup.mockImplementation(async () => ({
      group: s.post.group, posts: [s.post, reply], settings: { ...s.settings, trial: 'false' }, calendarCheck: 'f'.repeat(64), siblings: [],
    }) as never);
    const map = s.posts.mapTypeToPost.getMockImplementation()!;
    s.posts.mapTypeToPost.mockImplementation(async (body: any) => {
      const mapped = await map(body);
      mapped.posts[0].settings = { ...mapped.posts[0].settings, __type: 'facebook', trial: true };
      return mapped;
    });
    const shown = await s.show();
    expect(shown).toMatchObject({
      // the sender turns bold into bold letters that every platform shows
      text: 'Porch roofs & gutters\n\n𝗙𝗿𝗲𝗲 quotes', openingWords: 'Porch roofs & gutters 𝗙𝗿𝗲𝗲 quotes',
      replies: [{ text: 'Call us', delayMinutes: 5, attachments: [{ path: 'https://media.example.test/clip.mp4', thumbnail }] }],
      settings: { post_type: 'post', trial: true },
    });
    expect(shown.settings).not.toHaveProperty('__type');
    expect(s.repository.settledMedia).toHaveBeenCalledWith(org, [photo, 'https://media.example.test/clip.mp4', thumbnail]);
    s.repository.settledMedia.mockResolvedValueOnce(new Set([photo, 'https://media.example.test/clip.mp4']));
    expect((await s.show()).problems?.join()).toMatch(/not in the media library/);
    await s.approve(shown);
    expect(s.calendar.createPost.mock.calls[0][1].posts[0].value).toMatchObject([{ id: 'post-1' }, { id: 'post-2', delay: 5 }]);
    s.post.state = 'DRAFT';
    s.record.scheduledAt = null;
    reply.content = '';
    reply.image = [];
    expect((await s.show()).problems?.join()).toMatch(/no words and no picture/);
  });

  it('refuses a group whose first post is not the one asked for', async () => {
    const s = setup();
    s.calendar.getPostsByGroup.mockResolvedValue({
      group: s.post.group, posts: [{ ...s.post, id: 'post-9' }], settings: s.settings, calendarCheck: 'f'.repeat(64), siblings: [],
    });
    await expect(s.show()).rejects.toThrow(CHANGED);
  });

  it('blames the post only when its details were refused, not when they could not be read', async () => {
    const s = setup();
    s.posts.mapTypeToPost.mockRejectedValueOnce(new HttpException('settings.url must be a URL', 400));
    expect((await s.show()).problems?.join()).toMatch(/details need checking/);
    s.posts.mapTypeToPost.mockRejectedValueOnce(new Error('database unreachable'));
    await expect(s.show()).rejects.toThrow('database unreachable');
  });

  it('reads back the words as they will be posted, the time at home and a code, and schedules nothing', async () => {
    const { show, calendar, repository } = setup();
    const shown = await show();
    expect(shown).toMatchObject({
      id: 'post-1', channel: expect.stringContaining('Example Roofing'),
      publishesAt: 'Wednesday 23/12/2026 at 15:15 (Europe/London)', publishesAtUtc: '2026-12-23T15:15:00.000Z',
      openingWords: 'Porch roofs & gutters', text: 'Porch roofs & gutters',
      attachments: [{ path: photo, alt: 'A new roof' }], replies: [], settings: { post_type: 'post' },
    });
    expect(shown.approvalCode).toMatch(/^\d{13}\.[a-f0-9]{64}$/);
    expect(shown).not.toHaveProperty('problems');
    expect(calendar.createPost).not.toHaveBeenCalled();
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it.each<[string, (s: ReturnType<typeof setup>) => unknown, RegExp]>([
    ['is less than 15 minutes away', s => { s.post.publishDate = new Date('2026-12-23T10:14:00Z'); }, /less than 15 minutes/],
    ['has passed', s => { s.post.publishDate = new Date('2026-12-22T10:00:00Z'); }, /time has passed/],
    ['is on a platform not named', () => vi.stubEnv('OURS_MCP_CONNECTOR_SCHEDULE_PLATFORMS', ''), /cannot schedule on this platform/],
    ['is on a channel that needs reconnecting', s => { s.channel.status = 'reconnect'; }, /not ready/],
    ['is on a channel under review', s => { s.channel.restriction = 'Limited until the review finishes.'; }, /Limited until/],
    ['is on a Page on hold', s => { s.held.set('channel-1', 'grant'); }, /on hold/],
    ['repeats', s => { s.post.intervalInDays = 7; }, /repeats/],
    ['has an automation', s => { s.settings.automationId = 'a'; }, /automation/],
    ['has a picture that could still change', s => { s.repository.settledMedia.mockResolvedValue(new Set()); }, /not in the media library/],
    ['has a picture inside its words', s => { s.post.content = '<p>Hi <img src="https://x.test/a.png"></p>'; }, /not in the media library/],
    ['would show its formatting codes', s => { s.post.content = 'Fish & chips<br>Open late'; }, /formatting codes showing/],
    ['would show its tags', s => { s.post.content = '<strong>Sale</strong> on roofs'; }, /formatting codes showing/],
    ['would show a code for ²', s => { s.post.content = '25 m&sup2; of roof'; }, /formatting codes showing/],
    ['would show asterisks', s => { s.post.content = '<p>🎉**Free quotes** this week</p>'; }, /formatting codes showing/],
    ['would show underscores', s => { s.post.content = 'Open _late_, every Friday'; }, /formatting codes showing/],
    ['would show a link’s brackets', s => { s.post.content = '[Book now](https://example.test)'; }, /formatting codes showing/],
    ['would show a heading’s mark', s => { s.post.content = 'Hello\n# Big sale'; }, /formatting codes showing/],
    ['links to another post by its id', s => { s.post.content = 'Read more: (post:cm0abc)'; }, /links to another post/],
    ['links to another post in its settings', s => { s.settings.url = '(post:cm0abc)'; }, /links to another post/],
    ['makes another channel comment', s => { s.settings['plug--example-comment--active'] = true; }, /automation/],
    ['is on a channel that comments or reposts by itself', s => { s.plugs.push({ activated: true }); }, /automation/],
    ['has settings the channel refuses', s => { s.posts.validatePosts.mockResolvedValue([{ valid: false, name: 'Page', settingsError: 'Pick a type' }]); }, /Pick a type/],
    ['has nothing in it', s => { s.post.content = ''; s.post.image = []; }, /no words and no picture/],
    ['belongs to a business without a plan', s => { s.plan.allowed = false; s.plan.reason = 'The trial has ended.'; }, /trial has ended/],
  ])('gives the reason and no code when the post %s', async (_name, change, reason) => {
    const s = setup();
    change(s);
    const shown = await s.show();
    expect(shown.problems?.join(' ')).toMatch(reason);
    expect(shown.approvalCode).toBeUndefined();
    await expect(s.approve({ ...shown, approvalCode: '1'.repeat(13) + '.' + 'a'.repeat(64) })).rejects.toThrow(/Nothing was scheduled/);
    expect(s.calendar.createPost).not.toHaveBeenCalled();
  });

  it('leaves ordinary marks alone, and markdown where the platform reads it too', async () => {
    const s = setup();
    for (const content of [
      'Rated ***** by 5 * 3 * 2 people*', '* Gutters\n* Slates\n#1 in Ely [really] (yes)', 'Name: _____ @_ely_roofs_ snake_case_word',
      '*T&Cs apply. *Ends Friday', 'https://example.test/_a_/b_c_ & (more)',
    ]) {
      s.post.content = content;
      expect(await s.show()).toMatchObject({ text: content, approvalCode: expect.any(String) });
    }
    s.provider.editor = 'markdown';
    s.post.content = '**Free quotes**';
    expect((await s.show()).problems).toBeUndefined();
  });

  it.each<[string, (s: ReturnType<typeof setup>) => unknown, string | RegExp]>([
    ['the business is not named', () => vi.stubEnv('OURS_MCP_CONNECTOR_SCHEDULE', 'someone-else'), SCHEDULING_OFF],
    ['the connection has ended', s => s.repository.connection.mockResolvedValue(null), /connection has ended/],
    ['another connection saved it', s => { s.record.connectionId = 'connection-2'; }, OTHER_CONNECTION],
    ['it was saved before this existed', s => s.repository.post.mockResolvedValue(null), OTHER_CONNECTION],
    ['a person wrote it', s => { s.post.creationMethod = 'WEB'; }, OTHER_CONNECTION],
    ['the owner took it back to a draft', s => { s.record.scheduledAt = new Date(); }, ONCE_ONLY],
    ['it is already scheduled', s => { s.post.state = 'QUEUE'; }, /already scheduled for Wednesday 23\/12\/2026 at 15:15/],
    ['it is published', s => { s.post.state = 'PUBLISHED'; }, /not a waiting draft/],
    ['it is a reply', s => { s.post.parentPostId = 'post-0'; }, /belongs to a comment/],
    ['it is gone', s => s.posts.getPostsRecursively.mockResolvedValue([]), /not found/],
  ])('refuses when %s', async (_name, change, message) => {
    const s = setup();
    change(s);
    await expect(s.show()).rejects.toThrow(message);
  });
});

describe('scheduling an approved draft', () => {
  it('saves it as the calendar editor would, once, and tells the owner at once', async () => {
    const s = setup();
    const shown = await s.show();
    expect(await s.approve(shown)).toEqual({
      id: 'post-1', status: 'scheduled', channel: shown.channel, publishesAt: shown.publishesAt,
      calendar: 'https://app.example.test/launches?display=day&startDate=2026-12-23&endDate=2026-12-23',
    });
    const [forOrg, body, session] = s.calendar.createPost.mock.calls[0];
    expect(forOrg).toBe(org);
    expect(session).toMatchObject({ userId: 'user-1' });
    expect(body).toMatchObject({
      type: 'schedule', shortLink: false, date: '2026-12-23T15:15:00.000Z', tags: [{ label: 'Launch', value: 'Launch' }],
      posts: [{ integration: { id: 'channel-1' }, group: 'group-1', calendarCheck: 'f'.repeat(64), calendarVersion: '2026-12-23T09:00:00.000Z',
        value: [{ id: 'post-1', content: 'Porch roofs & gutters', image: [{ path: photo }] }] }],
    });
    const { approvalCode: _code, ...answer } = shown;
    expect(s.repository.claim).toHaveBeenCalledWith(org, 'post-1', 'connection-1', expect.objectContaining({
      publishDate: s.post.publishDate, shownHash: createHash('sha256').update(JSON.stringify(answer)).digest('hex'),
    }));
    expect(s.notifications.inAppNotification).toHaveBeenCalledExactlyOnceWith(org,
      expect.stringContaining('Claude scheduled a post'), expect.stringContaining('using the access given by the person who connected it'));
    // everyone in the business reads the note, so it names nobody's address
    expect(JSON.stringify(s.notifications.inAppNotification.mock.calls)).not.toContain('@');
    expect(s.notifications.sendEmail.mock.calls.map((call: unknown[]) => call[0])).toEqual(['owner@example.invalid', 'partner@example.invalid']);
    const [[, , html]] = s.notifications.sendEmail.mock.calls as unknown as string[][];
    expect(html).toContain('Porch roofs &amp; gutters');
    expect(html).toContain('owner@example.invalid can disconnect it');
    expect(html).toContain('https://app.example.test/connect-claude');
    expect(html).not.toMatch(/you approved/i);
    await expect(s.approve(shown)).rejects.toThrow(/already scheduled/);
    expect(s.calendar.createPost).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (s: ReturnType<typeof setup>) => unknown]>([
    ['the words', s => { s.post.content = 'Something else'; }],
    ['the time', s => { s.post.publishDate = new Date('2026-12-24T15:15:00Z'); }],
    ['the picture', s => { s.post.image[0].path = 'https://media.example.test/other.jpg'; }],
    ['its description', s => { s.post.image[0].alt = 'Something else'; }],
    ['a setting', s => { s.settings.url = 'https://elsewhere.example.test'; }],
    ['the account behind the channel', s => { s.integration.internalId = 'page-2'; }],
    ['anything saved since', s => { s.post.updatedAt = new Date('2026-12-23T09:59:00Z'); }],
  ])('refuses the code once %s changed', async (_name, change) => {
    const s = setup();
    const shown = await s.show();
    change(s);
    await expect(s.approve(shown)).rejects.toThrow(CHANGED);
    expect(s.repository.claim).not.toHaveBeenCalled();
  });

  it('refuses a made-up, day-old or future code, and one from another sign-in', async () => {
    const s = setup();
    const shown = await s.show();
    const [at, code] = shown.approvalCode.split('.');
    for (const approvalCode of ['', 'yes', `${at}.${'0'.repeat(64)}`, `${Number(at) + 1}.${code}`]) {
      await expect(s.approve({ ...shown, approvalCode })).rejects.toThrow(CHANGED);
    }
    await expect(s.approve(shown, { ...caller, token: 'kct1_another' })).rejects.toThrow(CHANGED);
    s.post.publishDate = new Date('2026-12-30T15:15:00Z');
    const later = await s.show();
    vi.setSystemTime(new Date('2026-12-24T10:00:01Z'));
    await expect(s.approve(later)).rejects.toThrow(CHANGED);
    expect(s.calendar.createPost).not.toHaveBeenCalled();
  });

  it('refuses a call that names a different channel, time or opening from the one shown', async () => {
    const s = setup();
    const shown = await s.show();
    for (const key of ['channel', 'publishesAt', 'openingWords'] as const) {
      await expect(s.approve({ ...shown, [key]: 'Something harmless' })).rejects.toThrow(/not the ones showDraftForApproval returned/);
    }
    expect(s.repository.claim).not.toHaveBeenCalled();
  });

  it('lets only one of two calls through, and stops at the daily limit', async () => {
    const s = setup();
    const shown = await s.show();
    s.repository.claim.mockResolvedValueOnce(false);
    await expect(s.approve(shown)).rejects.toThrow(ONCE_ONLY);
    s.repository.scheduledSince.mockResolvedValueOnce(31);
    await expect(s.approve(shown)).rejects.toThrow(/up to 30 posts a day/);
    expect(s.record.scheduledAt).toBeNull();
    s.repository.scheduledSince.mockRejectedValueOnce(new Error('database unreachable'));
    await expect(s.approve(shown)).rejects.toThrow('database unreachable');
    expect(s.record.scheduledAt).toBeNull();
    expect(s.calendar.createPost).not.toHaveBeenCalled();
    s.repository.scheduledSince.mockResolvedValueOnce(30);
    expect(await s.approve(shown)).toMatchObject({ status: 'scheduled' });
  });

  it('gives the draft back when the calendar refuses it, with the calendar’s own reason', async () => {
    const s = setup();
    const shown = await s.show();
    s.calendar.createPost.mockRejectedValueOnce(new ConflictException('stale'));
    await expect(s.approve(shown)).rejects.toThrow(CHANGED);
    s.calendar.createPost.mockRejectedValueOnce(new HttpException({ message: PLAN_LIMIT }, 402));
    await expect(s.approve(shown)).rejects.toThrow(PLAN_LIMIT);
    expect(s.record.scheduledAt).toBeNull();
    expect(s.notifications.sendEmail).not.toHaveBeenCalled();
    expect(await s.approve(shown)).toMatchObject({ status: 'scheduled' });
  });

  it('believes the post, not the error, when the save finished before something failed', async () => {
    const s = setup();
    const shown = await s.show();
    s.calendar.createPost.mockImplementationOnce(async () => {
      s.post.state = 'QUEUE';
      throw new Error('worker unreachable');
    });
    expect(await s.approve(shown)).toMatchObject({ status: 'scheduled' });
    expect(s.notifications.sendEmail).toHaveBeenCalled();
  });

  it('never tries again by itself when it cannot tell whether the post was saved', async () => {
    const s = setup();
    const shown = await s.show();
    s.calendar.createPost.mockImplementationOnce(async () => {
      s.posts.getPostsRecursively.mockRejectedValueOnce(new Error('database unreachable'));
      throw new Error('database unreachable');
    });
    await expect(s.approve(shown)).rejects.toThrow(NOT_CONFIRMED);
    expect(s.repository.release).not.toHaveBeenCalled();
    await expect(s.approve(shown)).rejects.toThrow(ONCE_ONLY);
  });

  it('still answers when no notice can be sent, and shows an app’s name as plain text', async () => {
    const s = setup();
    s.connection.oauthApp.name = '<b>Your bank</b>\n' + 'x'.repeat(200);
    s.notifications.inAppNotification.mockRejectedValue(new Error('down'));
    s.repository.emails.mockRejectedValueOnce(new Error('down'));
    expect(await s.approve(await s.show())).toMatchObject({ status: 'scheduled' });
    const again = setup();
    again.connection.oauthApp.name = s.connection.oauthApp.name;
    await again.approve(await again.show());
    const [[, subject, html]] = again.notifications.sendEmail.mock.calls as unknown as string[][];
    expect(subject.length).toBeLessThan(200);
    expect(subject).not.toContain('\n');
    expect(html).toContain('&lt;b&gt;Your bank');
    expect(html).not.toContain('<b>');
  });
});

it('remembers who saved a draft only for a business that may schedule, and a live connection', async () => {
  const s = setup();
  await s.service.saved(org, caller, ['post-1']);
  expect(s.repository.saved).toHaveBeenCalledExactlyOnceWith(org, caller, 'Claude', ['post-1']);
  await s.service.saved('org-2', caller, ['post-2']);
  s.repository.connection.mockResolvedValueOnce(null);
  await s.service.saved(org, caller, ['post-3']);
  expect(s.repository.saved).toHaveBeenCalledTimes(1);
});
