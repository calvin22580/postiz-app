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
type Stored = { id: string; organizationId: string; name: string; disabled: boolean; deletedAt: Date | null };
const channels: Stored[] = [
  { id: 'live', organizationId: ORG, name: 'Bakery Page', disabled: false, deletedAt: null },
  { id: 'off', organizationId: ORG, name: 'Fog Blue', disabled: true, deletedAt: null },
  { id: 'gone', organizationId: ORG, name: 'Old Page', disabled: false, deletedAt: new Date() },
  { id: 'theirs', organizationId: 'org-2', name: 'Not ours', disabled: false, deletedAt: null },
];

const setup = () => {
  const getIntegrationById = vi.fn(async (org: string, id: string) =>
    channels.find((c) => c.id === id && c.organizationId === org) ?? null
  );
  const createOrUpdatePost = vi.fn(async (_type: string, _org: string, _date: string, post: any) => ({
    posts: [{ id: 'saved-' + post.integration.id, state: 'QUEUE' }],
  }));
  const repository = { createOrUpdatePost, countPostsOfOtherOrganizations: vi.fn(async () => 0) };
  const posts = new PostsService(
    repository as never, { getSocialIntegration: () => ({}) } as never, { getIntegrationById } as never,
    null as never, null as never, null as never, null as never, null as never, null as never
  );
  const workflow = vi.spyOn(posts, 'startWorkflow').mockResolvedValue(undefined as never);
  vi.spyOn(posts, 'detachStaleAnchors' as never).mockResolvedValue(undefined as never);
  const send = (method: 'WEB' | 'API' | 'MCP', type: string, ...ids: string[]) => posts.createPost(ORG, {
    type, date: '2099-01-01T10:00:00', shortLink: false, tags: [],
    posts: ids.map((id) => ({
      integration: { id }, group: 'g-' + id, settings: { __type: 'sandbox' },
      value: [{ id: 'p-' + id, content: '<p>Moss channel disabled in another tab</p>', delay: 0, image: [] }],
    })),
  } as never, method);
  const save = (type: string, ...ids: string[]) => send('WEB', type, ...ids);
  return { save, send, getIntegrationById, createOrUpdatePost, workflow };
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
    expect(app.createOrUpdatePost).toHaveBeenCalledTimes(2);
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
    await assertChannelsAvailable({ type: 'schedule', posts: [{ integration: { id: 'live' } }, { integration: { id: 'live' } }] }, find);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('lets the open composer keep the text and show why, even for several channels', async () => {
    // the refusal as Nest sends it to the editor
    const refused = await assertChannelsAvailable(
      { type: 'schedule', posts: [{ integration: { id: 'off' } }] },
      async (id) => channels.find((c) => c.id === id)
    ).catch((error) => error);
    const fetch = vi.fn(async () => new Response(JSON.stringify(refused.getResponse()), { status: refused.getStatus() }));
    const post = (id: string) => ({ integration: { id }, group: 'g', value: [{ content: 'Kite stale route' }] });
    const data: Save = { type: 'schedule', posts: [post('live'), post('off')], date: '2099-01-01T10:00:00', tags: [], shortLink: false };
    const channel = (id: string) => ({ id, type: 'schedule' as const, post: post(id), fingerprint: id });
    const result = await sendChannels(fetch, data, [channel('live'), channel('off')], [], new Map());
    // "refused", not "uncertain": nothing was saved, the edits stay and the save can be tried again
    expect(result).toMatchObject({ status: 'refused', message: channelDisabledMessage('Fog Blue') });
  });
});
