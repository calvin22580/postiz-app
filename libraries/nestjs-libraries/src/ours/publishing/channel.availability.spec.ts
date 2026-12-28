// OURS (2026-12-22): QA R12-003. A composer left open while the channel was
// disabled in another tab said "Added successfully", and the post failed when
// it was due. Upstream's own createPost now refuses it, for every caller.
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  assertChannelsAvailable,
  channelDisabledMessage,
  CHANNEL_REMOVED_MESSAGE,
} from './channel.availability';
import { PAUSED_POST_NOW_MESSAGE, settlePausedSave } from './paused.save';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { sendChannels, type Save } from '@gitroom/frontend/ours/calendar/calendar.save';

vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({ ShortLinkService: class {} }));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({ EncryptionService: class {}, integrationEncryptedFields: [] }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
vi.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({ OpenaiService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/automations/automation.service', () => ({ AutomationService: class {} }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('sharp', () => ({ default: vi.fn() }));

const ORG = 'org-1';
type Stored = { id: string; organizationId: string; name: string; customName?: string; disabled: boolean; deletedAt: Date | null };
const channels: Stored[] = [
  { id: 'live', organizationId: ORG, name: 'Bakery Page', disabled: false, deletedAt: null },
  { id: 'off', organizationId: ORG, name: 'Fog Blue', disabled: true, deletedAt: null },
  { id: 'renamed', organizationId: ORG, name: 'Sandbox · Display', customName: ' Spindle ', disabled: true, deletedAt: null },
  { id: 'gone', organizationId: ORG, name: 'Old Page', disabled: false, deletedAt: new Date() },
  { id: 'theirs', organizationId: 'org-2', name: 'Not ours', disabled: false, deletedAt: null },
];

// posts already stored, as upstream's getPostById finds them (scoped to the organisation)
type Row = { id: string; organizationId: string; integrationId: string; state: string; parentPostId: string | null; deletedAt: Date | null };
const row = (id: string, integrationId: string, state: string, over: Partial<Row> = {}): Row =>
  ({ id, organizationId: ORG, integrationId, state, parentPostId: null, deletedAt: null, ...over });
const stored: Row[] = [
  row('p-off', 'off', 'QUEUE'), // queued before the channel was disabled
  row('draft-off', 'off', 'DRAFT'),
  row('failed-off', 'off', 'ERROR'),
  row('queued-live', 'live', 'QUEUE'), // queued on another channel
  row('deleted-off', 'off', 'QUEUE', { deletedAt: new Date() }),
  row('reply-off', 'off', 'QUEUE', { parentPostId: 'p-off' }),
  { ...row('theirs-off', 'off', 'QUEUE'), organizationId: 'org-2' },
];

const setup = () => {
  const getIntegrationById = vi.fn(async (org: string, id: string) =>
    channels.find((c) => c.id === id && c.organizationId === org) ?? null
  );
  const createOrUpdatePost = vi.fn(async (_type: string, _org: string, _date: string, post: any) => ({
    posts: [{ id: 'saved-' + post.integration.id, state: 'QUEUE' }],
  }));
  const getPostById = vi.fn(async (id: string, org: string) => {
    const post = stored.find((p) => p.id === id && p.organizationId === org);
    return post ? { ...post, integration: channels.find((c) => c.id === post.integrationId) } : null;
  });
  const changeState = vi.fn(async () => undefined);
  // a pause of one channel, as the database would find it
  const paused = vi.fn((_channelId: string) => false);
  const db = {
    oursPostPause: { findFirst: async ({ where }: any) => (where.organizationId === ORG && paused(where.OR[1].channelId) ? { id: 'pause' } : null), findMany: async (): Promise<object[]> => [] },
    post: { findFirst: async (): Promise<null> => null },
  };
  const settlePaused = (org: string, body: any) => settlePausedSave(db as never, org, body);
  const repository = { createOrUpdatePost, getPostById, changeState, settlePausedSave: settlePaused, countPostsOfOtherOrganizations: vi.fn(async () => 0) };
  const posts = new PostsService(
    repository as never, { getSocialIntegration: () => ({}) } as never, { getIntegrationById } as never,
    null as never, null as never, null as never, null as never, null as never, null as never
  );
  const workflow = vi.spyOn(posts, 'startWorkflow').mockResolvedValue(undefined as never);
  vi.spyOn(posts as any, 'detachStaleAnchors').mockResolvedValue(undefined);
  // a channel id, or "channel:root post id" for a post already stored
  const send = (method: 'WEB' | 'API' | 'MCP', type: string, ...ids: string[]) => posts.createPost(ORG, {
    type, date: '2099-01-01T10:00:00', shortLink: false, tags: [],
    posts: ids.map((key) => {
      const [id, root = 'new-' + key] = key.split(':');
      return {
        integration: { id }, group: 'g-' + id, settings: { __type: 'sandbox' },
        value: [{ id: root, content: '<p>Moss channel disabled in another tab</p>', delay: 0, image: [] }],
      };
    }),
  } as never, method);
  const save = (type: string, ...ids: string[]) => send('WEB', type, ...ids);
  return { posts, save, send, getIntegrationById, getPostById, createOrUpdatePost, changeState, paused, workflow };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('saving a post on a channel disabled or removed since it was chosen (R12-003)', () => {
  it('refuses a schedule or "post now" on a disabled channel before anything is written', async () => {
    const app = setup();
    for (const type of ['schedule', 'now']) {
      await expect(app.save(type, 'off')).rejects.toMatchObject({
        status: 400,
        response: { message: channelDisabledMessage('Fog Blue'), calendarRefused: true },
      });
      // with another, enabled channel in the same save: nothing is written for either
      await expect(app.save(type, 'live', 'off')).rejects.toMatchObject({ status: 400 });
    }
    expect(app.createOrUpdatePost).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.getIntegrationById).toHaveBeenCalledWith(ORG, 'off');
  });

  it('refuses Post now while posts are paused, and still saves a schedule or a draft', async () => {
    const app = setup();
    app.paused.mockImplementation((id) => id === 'live');
    for (const method of ['WEB', 'API', 'MCP'] as const) {
      vi.stubEnv('OURS_ALLOW_DIRECT_POSTING', 'true');
      await expect(app.send(method, 'now', 'live')).rejects.toMatchObject({
        status: 400, response: { message: PAUSED_POST_NOW_MESSAGE, calendarRefused: true },
      });
    }
    expect(app.createOrUpdatePost).not.toHaveBeenCalled();
    await app.save('schedule', 'live');
    await app.save('draft', 'live');
    expect(app.createOrUpdatePost).toHaveBeenCalledTimes(2);
  });

  it('says plainly what to do', () => {
    expect(channelDisabledMessage('Fog Blue')).toBe(
      '“Fog Blue” is disabled, so this post wasn’t saved. Enable the channel in Calendar, or remove it from this post, then try again.'
    );
  });

  it('refuses a removed channel, or another organisation’s, whatever the save', async () => {
    const app = setup();
    for (const type of ['schedule', 'now', 'draft', 'update']) {
      for (const id of ['gone', 'theirs', 'missing']) {
        await expect(app.save(type, id)).rejects.toMatchObject({ status: 400, response: { message: CHANNEL_REMOVED_MESSAGE } });
      }
    }
    expect(app.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('still saves drafts and updates on a disabled channel, which send nothing on their own', async () => {
    const app = setup();
    await app.save('draft', 'off');
    await app.save('update', 'off');
    await app.save('update', 'off:p-off');
    await app.save('draft', 'off:p-off');
    expect(app.createOrUpdatePost).toHaveBeenCalledTimes(4);
  });

  it('still saves an edit of a post queued before its channel was disabled', async () => {
    const app = setup();
    // the composer's "Update" sends a queued post as a schedule
    await expect(app.save('schedule', 'off:p-off')).resolves.toHaveLength(1);
    expect(app.getPostById).toHaveBeenCalledWith('p-off', ORG);
    expect(app.createOrUpdatePost).toHaveBeenCalledTimes(1);
  });

  it('saves the enabled channels of a post with a queued sibling on a disabled channel', async () => {
    const app = setup();
    // "Update" for both, and the batch the editor sends for an unticked queued sibling
    await expect(app.save('schedule', 'live:queued-live', 'off:p-off')).resolves.toHaveLength(2);
    await expect(app.save('schedule', 'off:p-off')).resolves.toHaveLength(1);
    await expect(app.save('draft', 'live:queued-live')).resolves.toHaveLength(1);
    await expect(app.save('schedule', 'live', 'off:p-off')).resolves.toHaveLength(2);
    expect(app.createOrUpdatePost).toHaveBeenCalledTimes(6);
  });

  it('refuses whatever would be sent anew on a disabled channel, judged channel by channel', async () => {
    const app = setup();
    const refused = { status: 400, response: { message: channelDisabledMessage('Fog Blue'), calendarRefused: true } };
    // a draft or a failed post put in the queue, a deleted or another channel's
    // root, a reply's id, another organisation's post, and Post now even when queued
    for (const root of ['draft-off', 'failed-off', 'queued-live', 'deleted-off', 'reply-off', 'theirs-off']) {
      await expect(app.save('schedule', `off:${root}`)).rejects.toMatchObject(refused);
      await expect(app.save('schedule', 'live:queued-live', `off:${root}`)).rejects.toMatchObject(refused);
    }
    await expect(app.save('now', 'off:p-off')).rejects.toMatchObject(refused);
    await expect(app.save('now', 'live:queued-live', 'off:p-off')).rejects.toMatchObject(refused);
    // with no type, as before: a schedule
    await expect(app.posts.createPost(ORG, { posts: [{ integration: { id: 'off' }, value: [{ id: 'draft-off' }] }] } as never, 'WEB'))
      .rejects.toMatchObject(refused);
    expect(app.createOrUpdatePost).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('names a renamed channel as the app shows it', async () => {
    const app = setup();
    await expect(app.save('schedule', 'renamed')).rejects.toMatchObject({
      response: { message: channelDisabledMessage('Spindle') },
    });
  });

  it('puts no draft in the queue of a disabled or removed channel through the public API', async () => {
    const app = setup();
    await expect(app.posts.changePostStatus(ORG, 'draft-off', 'schedule')).rejects.toMatchObject({
      status: 400, response: { message: channelDisabledMessage('Fog Blue') },
    });
    expect(app.changeState).not.toHaveBeenCalled();
    // back to a draft, or a post already queued: as before
    await app.posts.changePostStatus(ORG, 'p-off', 'draft');
    await app.posts.changePostStatus(ORG, 'p-off', 'schedule');
    expect(app.changeState).toHaveBeenCalledTimes(2);
  });

  it('gives the calendar its own message for a removed channel before any save (validation runs first)', async () => {
    const app = setup();
    const removed = { status: 400, response: { message: CHANNEL_REMOVED_MESSAGE, calendarRefused: true } };
    await expect(app.posts.validatePosts(ORG, [{ integration: { id: 'gone' }, value: [] }] as never))
      .rejects.toMatchObject(removed);
    await expect(app.posts.mapTypeToPost({ type: 'schedule', posts: [{ integration: { id: 'gone' } }] } as never, ORG))
      .rejects.toMatchObject(removed);
  });

  // QA R13-003: Week and Month moved a post on a disabled channel to the new time without a word
  it('refuses a drag that would queue a post again on a disabled channel, before any place is used or write', async () => {
    const drag = async (state: string, action: 'schedule' | 'update', channel = channels[1]) => {
      const posts = { changeDate: (_o: string, id: string, _d: string, _a: string, calendar: any) =>
        calendar({ id, state, parentPostId: null, deletedAt: null, creationMethod: 'WEB', integrationId: 'off', integration: channel }, vi.fn()) };
      const plans = { retry: vi.fn(), claim: vi.fn(async () => undefined), giveBack: vi.fn(), confirm: vi.fn() };
      const store = { pages: async () => new Map(), save: vi.fn(async () => 'saved') };
      const service = new CalendarService(posts as never, store as never, plans as never);
      const result = await service.changeDate(ORG, 'post', '2099-01-01T10:00:00', action).catch((error) => error);
      return { result, plans, store };
    };
    for (const [state, action] of [['QUEUE', 'schedule'], ['QUEUE', 'update'], ['ERROR', 'schedule'], ['PUBLISHED', 'schedule']] as const) {
      const { result, plans, store } = await drag(state, action);
      expect(result).toMatchObject({ status: 400, response: { message: channelDisabledMessage('Fog Blue'), calendarRefused: true } });
      expect(plans.retry).not.toHaveBeenCalled();
      expect(plans.claim).not.toHaveBeenCalled();
      expect(store.save).not.toHaveBeenCalled();
    }
    // named as the app shows it, and a removed channel refused too
    expect((await drag('QUEUE', 'schedule', channels[2])).result).toMatchObject({ response: { message: channelDisabledMessage('Spindle') } });
    expect((await drag('QUEUE', 'schedule', null as never)).result).toMatchObject({ response: { message: CHANNEL_REMOVED_MESSAGE } });
    // a draft sends nothing, and a date-only change of a sent or failed post neither
    for (const [state, action] of [['DRAFT', 'schedule'], ['PUBLISHED', 'update'], ['ERROR', 'update']] as const) {
      expect((await drag(state, action)).result).toBe('saved');
    }
    // an enabled channel moves as before
    expect((await drag('QUEUE', 'schedule', channels[0])).result).toBe('saved');
  });

  it('leaves enabled channels alone', async () => {
    const app = setup();
    await expect(app.save('schedule', 'live')).resolves.toEqual([{ postId: 'saved-live', integration: 'live' }]);
    expect(app.workflow).toHaveBeenCalledTimes(1);
  });

  it('gives the public API and assistants the same refusal when they may schedule', async () => {
    const app = setup();
    for (const method of ['API', 'MCP'] as const) {
      // direct posting off (the default): only drafts, as before
      await expect(app.send(method, 'schedule', 'off')).rejects.toMatchObject({ status: 403 });
      vi.stubEnv('OURS_ALLOW_DIRECT_POSTING', 'true');
      await expect(app.send(method, 'schedule', 'off')).rejects.toMatchObject({
        status: 400, response: { message: channelDisabledMessage('Fog Blue') },
      });
      await expect(app.send(method, 'schedule', 'live')).resolves.toHaveLength(1);
      vi.unstubAllEnvs();
    }
    expect(app.createOrUpdatePost).toHaveBeenCalledTimes(2);
  });

  it('checks each channel once, however many posts name it', async () => {
    const find = vi.fn(async () => channels[0]);
    await assertChannelsAvailable({ type: 'schedule', posts: [{ integration: { id: 'live' } }, { integration: { id: 'live' } }] }, find, async () => null);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('lets the open composer keep the text and show why, even for several channels', async () => {
    // the refusal as Nest sends it to the editor
    const refused = await assertChannelsAvailable(
      { type: 'schedule', posts: [{ integration: { id: 'off' } }] },
      async (id) => channels.find((c) => c.id === id),
      async () => null
    ).catch((error) => error);
    const fetch = vi.fn(async () => new Response(JSON.stringify(refused.getResponse()), { status: refused.getStatus() }));
    const post = (id: string): Save['posts'][number] => ({ integration: { id }, group: 'g', value: [{ content: 'Kite stale route' } as { id?: string }] });
    const data: Save = { type: 'schedule', posts: [post('live'), post('off')], date: '2099-01-01T10:00:00', tags: [], shortLink: false };
    const channel = (id: string) => ({ id, type: 'schedule' as const, post: post(id), fingerprint: id });
    const result = await sendChannels(fetch, data, [channel('live'), channel('off')], [], new Map());
    // "refused", not "uncertain": nothing was saved, the edits stay and the save can be tried again
    expect(result).toMatchObject({ status: 'refused', message: channelDisabledMessage('Fog Blue') });
  });
});
