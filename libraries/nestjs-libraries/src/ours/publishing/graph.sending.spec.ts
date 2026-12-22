// OURS (2026-12-22): which Meta requests put something in front of the public.
import { describe, expect, it } from 'vitest';
import { facebookSending, graphBusy, instagramSending } from './graph.sending';
import { assertPostMedia, checkPostMedia } from './facebook.media';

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
});

it('tells a rate limit from an unknown error', () => {
  for (const code of [4, 17, 32, 613, 80001, 80002]) expect(graphBusy(answer(code))).toBe(true);
  expect(graphBusy(answer(368, 1390008))).toBe(true);
  for (const code of [1, 2, 100, 190, 200, 368]) expect(graphBusy(answer(code))).toBe(false);
  expect(graphBusy('<html>')).toBe(false);
  expect(graphBusy('{}')).toBe(false);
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
