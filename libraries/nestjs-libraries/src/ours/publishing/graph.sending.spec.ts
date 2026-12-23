// OURS (2026-12-22): which requests put something in front of the public, and
// which answers leave that open.
import { describe, expect, it, vi } from 'vitest';

const { activity, telegram, tumblr } = vi.hoisted(() => ({
  activity: { info: { workflowExecution: { workflowId: 'post_root', runId: 'run' }, workflowType: 'oursPostWorkflowV1' } },
  telegram: vi.fn(), tumblr: vi.fn(),
}));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(), Context: { current: () => activity },
}));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: async () => {} }));
vi.mock('node-telegram-bot-api', () => ({ default: class { sendMediaGroup = telegram; } }));

import { BlueskyProvider } from '@gitroom/nestjs-libraries/integrations/social/bluesky.provider';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { LinkedinPageProvider } from '@gitroom/nestjs-libraries/integrations/social/linkedin.page.provider';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { TiktokProvider } from '@gitroom/nestjs-libraries/integrations/social/tiktok.provider';
import { TumblrProvider } from '@gitroom/nestjs-libraries/integrations/social/tumblr.provider';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import { facebookSending, graphBusy, graphUnsure, instagramSending, threadsSending } from './graph.sending';
import { assertPostMedia, checkPostMedia } from './facebook.media';
import { dispatching, sendOnce } from './post.send';
import { sendStore } from './send.test.store';

const graph = 'https://graph.facebook.com/v20.0/';
const POST = { method: 'POST' };
const answer = (code: number, error_subcode?: number) => JSON.stringify({ error: { message: 'x', code, error_subcode } });

describe('Facebook', () => {
  it.each([
    ['123/feed?access_token=a&fields=id', true],
    ['123/videos?access_token=a', true],
    ['123_456/comments?access_token=a', true],
    ['123/photo_stories', true],
    ['123/video_stories?upload_phase=finish&video_id=9', true],
    ['123/video_stories?upload_phase=start', false],
    ['123/photos?access_token=a', false],
  ])('%s publishes: %s', (path, publishes) => {
    expect(facebookSending.publishes(graph + path, POST)).toBe(publishes);
  });

  it('never takes a read for a publish', () => {
    expect(facebookSending.publishes(graph + '123/feed', {})).toBe(false);
  });

  it('mentions the background only when the post had one', () => {
    expect(facebookSending.hint!({ body: '{"text_format_preset_id":"1"}' })).toContain('background');
    expect(facebookSending.hint!({ body: '{"message":"hello"}' })).toBe('');
  });
});

describe('Instagram', () => {
  it.each([
    ['17/media_publish?creation_id=1', true],
    ['17/comments?message=hi', true],
    ['17/media?image_url=x', false],
  ])('%s publishes: %s', (path, publishes) => {
    expect(instagramSending.publishes(graph + path, POST)).toBe(publishes);
  });

  it('leaves the two answers that can follow a published post to the recovery', () => {
    expect(instagramSending.busy!(answer(4, 2207051), 400)).toBe(false);
    expect(instagramSending.busy!(answer(4), 400)).toBe(true);
  });

  it('waits for media that is still being prepared', () => {
    expect(instagramSending.busy!(answer(9007, 2207027), 400)).toBe(true);
  });
});

it.each([
  ['Threads', threadsSending, 'https://graph.threads.net/v1.0/17/threads_publish?creation_id=1', 'https://graph.threads.net/v1.0/17/threads?text=hi'],
  ['X', new XProvider().sending, 'https://api.x.com/2/tweets', 'https://api.x.com/2/media/upload'],
  ['X articles', new XProvider().sending, 'https://api.x.com/2/articles/9/publish', 'https://api.x.com/2/articles/draft'],
  ['LinkedIn', new LinkedinPageProvider().sending, 'https://api.linkedin.com/rest/posts', 'https://api.linkedin.com/rest/images?action=initializeUpload'],
  ['LinkedIn comments', new LinkedinPageProvider().sending, 'https://api.linkedin.com/rest/socialActions/urn%3Ali%3Ashare%3A1/comments', 'https://api.linkedin.com/rest/videos?action=finalizeUpload'],
])('%s publishes with one request only', (_, { publishes }, live, other) => {
  expect(publishes(live, POST)).toBe(true);
  expect(publishes(live, {})).toBe(false);
  expect(publishes(other, POST)).toBe(false);
});

it('believes LinkedIn’s empty answer to a new post', () => {
  const { confirms } = new LinkedinPageProvider().sending;
  expect(confirms!(new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:1' } }))).toBe(true);
  expect(confirms!(new Response('<html>'))).toBe(false);
});

it('tells a rate limit from an unknown error', () => {
  for (const code of [4, 17, 32, 613, 80001, 80002]) expect(graphBusy(answer(code))).toBe(true);
  expect(graphBusy(answer(368, 1390008))).toBe(true);
  for (const code of [1, 2, 100, 190, 200, 368]) expect(graphBusy(answer(code))).toBe(false);
  for (const code of [1, 2]) expect(graphUnsure(answer(code))).toBe(true);
  for (const code of [4, 100, 190]) expect(graphUnsure(answer(code))).toBe(false);
  for (const body of ['<html>', '{}']) {
    expect(graphBusy(body)).toBe(false);
    expect(graphUnsure(body)).toBe(false);
  }
});

it('refuses a Facebook post that mixes a video with anything else', () => {
  const photo = { path: 'https://media.example/a.jpg' };
  const video = { path: 'https://media.example/a.mp4' };
  for (const media of [undefined, [], [photo], [photo, photo], [video]]) {
    expect(checkPostMedia(media)).toBe(true);
    expect(() => assertPostMedia(media)).not.toThrow();
  }
  for (const media of [[video, photo], [photo, video], [video, video]]) {
    expect(checkPostMedia(media)).toMatch(/one video, or photos/);
    expect(() => assertPostMedia(media)).toThrow(/one video, or photos/);
  }
});

describe('Telegram', () => {
  const tooMany = Object.assign(new Error('429'), { code: 'ETELEGRAM', response: { body: { error_code: 429, description: 'Too Many Requests' } } });
  // more than ten photos go out as two albums
  const albums = () => {
    const provider = new TelegramProvider();
    const post = { id: 'root', message: 'Hello', settings: {}, media: Array(12).fill({ type: 'image', path: 'https://media.example/a.jpg' }) };
    const row = { id: 'root', organizationId: 'org', deletedAt: null as null, state: 'QUEUE', group: 'g', publishDate: new Date(0), updatedAt: new Date(0) };
    return sendOnce(sendStore([row]) as any, provider, 'org', 'post', { id: 'root', group: 'g' }, async () => {
      await dispatching();
      return provider.post('chat', '-100', [post]);
    });
  };

  it('is asked again later when it had too many requests', async () => {
    telegram.mockReset().mockRejectedValue(tooMany);
    await expect(albums()).rejects.toMatchObject({ details: [{ outcome: 'busy' }] });
  });

  it('never calls a post unsent once its first album is live', async () => {
    telegram.mockReset().mockResolvedValueOnce([{ message_id: 1 }]).mockRejectedValue(tooMany);
    await expect(albums()).rejects.toMatchObject({
      message: expect.stringContaining('Some of this is already live on Telegram'), details: [{ outcome: 'unconfirmed' }],
    });
  });
});

it.each([
  ['can’t be asked', () => Response.json({ error: { code: 2, message: 'unavailable' } }, { status: 503 }), 'unconfirmed'],
  ['turns the question away', () => Response.json({ error: { code: 190, message: 'Expired' } }, { status: 400 }), 'unconfirmed'],
  ['knows it isn’t live', () => Response.json({ status_code: 'FINISHED' }), undefined],
  ['knows it failed', () => Response.json({ status_code: 'ERROR', status: 'Error: 2207026' }), undefined],
])('looks up an unclear Instagram post, and when Instagram %s says so', async (_, status, outcome) => {
  const provider = new InstagramProvider();
  const post = { id: 'root', organizationId: 'org', deletedAt: null as null, state: 'QUEUE', group: 'g', publishDate: new Date(0), updatedAt: new Date(0) };
  const web = vi.fn(async (url: string) => (url.includes('/media_publish')
    ? Response.json({ error: { code: -1, error_subcode: 2207032, message: 'x' } }, { status: 400 }) : status()));
  vi.stubGlobal('fetch', web);
  try {
    const failure = await sendOnce(sendStore([post]) as any, provider, 'org', 'finish', undefined, () =>
      provider.finalizePost('token', { type: 'graph.facebook.com', postType: 'single', containers: ['c'] } as any, { internalId: '17' } as any)
    ).catch((err) => err);
    expect(failure.details[0].outcome).toBe(outcome);
  } finally {
    vi.unstubAllGlobals();
  }
  expect(web.mock.calls.filter(([url]) => url.includes('/media_publish'))).toHaveLength(1);
});

it('says that the first Instagram story is live when its answer was lost and the next one is refused', async () => {
  const post = { id: 'root', organizationId: 'org', deletedAt: null as null, state: 'QUEUE', group: 'g', publishDate: new Date(0), updatedAt: new Date(0) };
  const db = sendStore([post]);
  let asked = false;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('creation_id=second')) return Response.json({ error: { code: 100, message: 'x' } }, { status: 400 });
    if (url.includes('/media_publish')) { asked = true; return new Response('', { status: 502 }); }
    return Response.json({ status_code: asked && url.includes('/first') ? 'PUBLISHED' : 'FINISHED' });
  });
  try {
    await expect(sendOnce(db as any, new InstagramProvider(), 'org', 'finish', undefined, () =>
      new InstagramProvider().finalizePost('token', { type: 'graph.facebook.com', postType: 'stories', containers: ['first', 'second'] } as any, { internalId: '17' } as any)
    )).rejects.toMatchObject({
      message: expect.stringContaining('Some of this is already live on Instagram'), details: [{ outcome: 'unconfirmed' }],
    });
  } finally {
    vi.unstubAllGlobals();
  }
  expect(db.sends[0].state).toBe('UNCONFIRMED');
});

it.each([[429, 'busy'], [400, undefined], [502, undefined]])('knows whether Bluesky created the post after a %s', async (status, outcome) => {
  const provider = new BlueskyProvider();
  const post = vi.fn().mockRejectedValue(Object.assign(new Error('no'), { status }));
  vi.spyOn(provider as any, 'getAgent').mockResolvedValue({ post });
  const failure = await provider.finalizePost('', { message: 'Hello', attempting: true, confirmed: true } as any, {} as any).catch((err) => err);
  expect(post).toHaveBeenCalledTimes(1);
  expect(failure.details?.[0]?.outcome).toBe(outcome);
  // only a clear refusal is one
  expect(failure.type === 'bad_body').toBe(status === 400);
});

it('treats an answer from Tumblr that can’t be read as a post that may be live', async () => {
  const provider = new TumblrProvider();
  vi.spyOn(provider as any, 'getSsrfSafeAxios').mockReturnValue({ post: tumblr.mockResolvedValue({ data: '<html>' }) });
  vi.stubGlobal('fetch', async () => new Response('photo', { headers: { 'content-length': '5' } }));
  try {
    await expect((provider as any).createMultipartPost('blog', 'token', { content: [] }, [{ path: 'https://media.example/a.jpg' }]))
      .rejects.toMatchObject({ type: 'bad_body', details: [{ outcome: 'unconfirmed' }] });
  } finally {
    vi.unstubAllGlobals();
  }
  expect(tumblr).toHaveBeenCalledTimes(1);
});

it('knows that TikTok only starts a post when it takes it', () => {
  expect(new TiktokProvider().sending).toMatchObject({ starts: true });
});
