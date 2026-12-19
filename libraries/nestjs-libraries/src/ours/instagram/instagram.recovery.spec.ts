// OURS (2026-12-16): exercise the real error classifier and pending provider.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Integration } from '@prisma/client';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { InstagramStandaloneProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider';
import { BadBody, SocialAbstract } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { publishedWithoutMediaIdNote } from './instagram.recovery';

vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn() }));

const account = { internalId: 'account', profile: 'owner' } as Integration;
const single = { type: 'graph.facebook.com', postType: 'single' as const, containers: ['container'] };
const carousel = { ...single, postType: 'carousel' as const, carouselId: 'parent' };
const stories = { ...single, postType: 'stories' as const, containers: ['first', 'last'] };
const unknown = { status: 'completed', postId: '', releaseURL: '', note: publishedWithoutMediaIdNote };
const published = { status_code: 'PUBLISHED', id: 'container' };
const ready = { status_code: 'FINISHED' };
const live = { id: 'media' };
const link = { permalink: 'https://www.instagram.com/p/example/' };

function graph(...responses: (object | number)[]) {
  const request = vi.fn(async (_url: string, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error('Unexpected request');
    if (next instanceof Response) return next;
    return typeof next === 'number'
      ? Response.json({ error: { error_subcode: next } }, { status: 400 })
      : Response.json(next);
  });
  vi.stubGlobal('fetch', request);
  return request;
}

afterEach(() => vi.unstubAllGlobals());

describe('Instagram published without a media ID', () => {
  it.each([single, carousel])('confirms $postType once and never guesses a post', async (data) => {
    const request = graph(2207032, published);
    const ig = new InstagramProvider();
    expect(await ig.finalizePost('test', data, account)).toEqual(unknown);
    const container = data.postType === 'carousel' ? 'parent' : 'container';
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][0]).toContain('/media_publish?creation_id=' + container);
    expect(request.mock.calls[1][0]).toContain('/' + container + '?');
    expect(request.mock.calls[1][1]?.method).toBeUndefined();
  });

  it.each([single, carousel])('resumes an already published $postType without publishing', async (data) => {
    const request = graph(published);
    expect(await new InstagramProvider().checkPostStatus('test', data, account)).toEqual(unknown);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not infer identity from the newest post after a blocked response either', async () => {
    const request = graph(2207051, published, { data: [{ id: 'unrelated' }] });
    expect(await new InstagramProvider().finalizePost('test', single, account)).toEqual(unknown);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not retry 2207032 when Instagram also sends its generic error text', () => {
    const error = { error_subcode: 2207032, message: 'An unknown error occurred' };
    expect(new InstagramProvider().handleErrors(JSON.stringify({ error }), 500)?.type).toBe('bad-body');
  });

  it('recovers a single standalone story through the blocking workflow adapter', async () => {
    const request = graph({ id: 'container' }, ready, 2207032, published);
    const results = await new InstagramStandaloneProvider().post('account', 'test', [{
      id: 'local',
      settings: { post_type: 'story', collaborators: [] },
      message: '',
      media: [{ type: 'image', path: 'https://example.invalid/test.jpg' }],
    }], account);
    expect(results).toEqual([{ id: 'local', status: 'success', postId: '', releaseURL: '' }]);
    expect(request.mock.calls[0][0]).toContain('media_type=STORIES');
    expect(request.mock.calls.filter(([url]) => url.includes('/media_publish?'))).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('keeps unconfirmed failures as failures', async () => {
    const request = graph(2207032, ready);
    await expect(new InstagramProvider().finalizePost('test', single, account)).rejects.toBeInstanceOf(BadBody);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not reuse an earlier story ID if the last story recovered', async () => {
    const request = graph(ready, live, ready, 2207032, published);
    expect(await new InstagramProvider().finalizePost('test', stories, account)).toEqual(unknown);
    expect(request).toHaveBeenCalledTimes(5);
  });

  it('resumes past published stories without assuming their container IDs are media', async () => {
    const request = graph(published, published);
    expect(await new InstagramProvider().finalizePost('test', stories, account)).toEqual(unknown);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('uses the actual final story response and permalink after recovering the first', async () => {
    const request = graph(ready, 2207032, published, ready, live, link);
    expect(await new InstagramProvider().finalizePost('test', stories, account))
      .toEqual({ status: 'completed', postId: live.id, releaseURL: link.permalink });
    expect(request.mock.calls[5][0]).toContain('/media?fields=permalink');
  });

  it('keeps authoritative IDs and links for normal publication', async () => {
    const request = graph(live, link);
    expect(await new InstagramProvider().finalizePost('test', single, account))
      .toEqual({ status: 'completed', postId: live.id, releaseURL: link.permalink });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('never sends comments or requests insights without an ID', async () => {
    const request = graph();
    const ig = new InstagramProvider();
    expect(await ig.comment('account', '', undefined, 'test', [], account)).toEqual([]);
    expect(await ig.postAnalytics('account', 'test', '', 7)).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });
});

const rejected = (status: number, error_subcode: number, message: string) =>
  Response.json({ error: { error_subcode, message } }, { status });

describe('Instagram media_publish transport', () => {
  it.each([
    [429, 2207032, 'Rate limit'],
    [429, 2207051, 'rate_limit_exceeded'],
    [500, 2207051, 'An unknown error occurred'],
    [400, 2207032, 'Rate limit'],
  ] as const)('probes before retry for HTTP %i with %i', async (status, code, message) => {
    const request = graph(rejected(status, code, message), published);
    const result = await new InstagramProvider().finalizePost('test', single, account);
    expect(result).toEqual(unknown);
    expect(request.mock.calls.map(([url, init]) => [new URL(url).pathname.split('/').at(-1), init?.method]))
      .toEqual([['media_publish', 'POST'], ['container', undefined]]);
  });

  it('probes when Graph includes the code only in its error message', async () => {
    const request = graph(
      Response.json({ error: { message: 'An unknown error occurred (2207051)' } }, { status: 500 }),
      published
    );
    expect(await new InstagramProvider().finalizePost('test', single, account)).toEqual(unknown);
    expect(request.mock.calls).toHaveLength(2);
    expect(request.mock.calls[1][0]).toContain('/container?');
  });

  it('probes a blocked final story without adopting the first story ID', async () => {
    const request = graph(ready, live, ready, 2207051, published);
    expect(await new InstagramStandaloneProvider().finalizePost(
      'test', { ...stories, type: 'graph.instagram.com' }, account
    )).toEqual(unknown);
    expect(request.mock.calls).toHaveLength(5);
    expect(request.mock.calls[4][0]).toContain('/last?');
    expect(request.mock.calls[4][1]?.method).toBeUndefined();
  });

  it('does not re-send an unconfirmed blocked story or continue to the next one', async () => {
    const request = graph(ready, rejected(429, 2207051, 'An unknown error occurred'), ready);
    await expect(new InstagramProvider().finalizePost('test', stories, account)).rejects.toBeInstanceOf(BadBody);
    expect(request.mock.calls).toHaveLength(3);
    expect(request.mock.calls[2][0]).toContain('/first?');
    expect(request.mock.calls[2][1]?.method).toBeUndefined();
  });

  it('retains the default transport for a different provider', async () => {
    class OtherProvider extends SocialAbstract {
      identifier = 'other';
    }
    const request = graph(rejected(429, 2207032, 'Rate limit'), live);
    const response = await new OtherProvider().fetch('https://example.invalid/media_publish');
    expect(await response.json()).toEqual(live);
    expect(request.mock.calls).toHaveLength(2);
  });

  it('leaves an inconclusive carousel probe failed without a second publish', async () => {
    const request = graph(
      Response.json({ error: { code: 2207032 } }, { status: 429 }),
      { status_code: 'IN_PROGRESS' }
    );
    await expect(new InstagramProvider().finalizePost('test', carousel, account)).rejects.toBeInstanceOf(BadBody);
    expect(request.mock.calls).toHaveLength(2);
    expect(request.mock.calls[1][0]).toContain('/parent?');
    expect(request.mock.calls[1][1]?.method).toBeUndefined();
  });

  it('retains normal retries on read-only status requests', async () => {
    const request = graph(rejected(429, 2207032, 'Rate limit'), published);
    expect(await new InstagramProvider().checkPostStatus('test', single, account)).toEqual(unknown);
    expect(request.mock.calls).toHaveLength(2);
    expect(request.mock.calls[1][0]).toBe(request.mock.calls[0][0]);
  });
});
