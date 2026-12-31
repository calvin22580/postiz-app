// OURS: a Page post's views, comments and shares, beside upstream's own numbers.
import 'reflect-metadata';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { OursFacebookProvider } from '@gitroom/nestjs-libraries/ours/facebook/facebook.provider';
import { readNumbers } from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';

const series = (label: string, total: number, more = {}) => ({ label, data: [{ total: String(total), date: '2026-12-27' }], percentageChange: 0, ...more });
const upstream = [series('Impressions', 210), series('Reactions', 12)];
const answers = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => body })));
const actions = (value: unknown, views = 340) => ({
  data: [{ name: 'post_media_view', values: [{ value: views }] }, { name: 'post_activity_by_action_type', values: [{ value }] }],
});
const read = (id = '1_2') => new OursFacebookProvider().postAnalytics('i1', 'token', id, 30);

let reported = vi.spyOn(FacebookProvider.prototype, 'postAnalytics');
beforeEach(() => {
  vi.stubEnv('OURS_POST_RESULTS', 'true');
  reported = vi.spyOn(FacebookProvider.prototype, 'postAnalytics').mockResolvedValue(upstream);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('is the Facebook provider the app uses, once', () => {
  const all = socialIntegrationList.filter((p) => p.identifier === 'facebook');
  expect(all).toHaveLength(1);
  expect(all[0]).toBeInstanceOf(OursFacebookProvider);
});

it('changes nothing while the page is off', async () => {
  vi.stubEnv('OURS_POST_RESULTS', '');
  answers(actions({ comment: 3 }));
  expect(await read()).toBe(upstream);
  expect(fetch).not.toHaveBeenCalled();
});

it('adds views, comments and shares; an action nobody took is a 0', async () => {
  answers(actions({ comment: 3, like: 12 }));
  expect(readNumbers(await read())).toMatchObject({ views: 340, likes: 12, comments: 3, shares: 0 });
  // upstream's own number stays, named as the people it counts
  expect((await read()).slice(0, 2)).toEqual([{ ...upstream[0], label: 'Unique Impressions' }, upstream[1]]);
});

// people reached is never read as views
it.each([
  ['a refusal', { error: { message: 'no' } }],
  ['an empty answer', { data: [] }],
  ['a broken answer', null],
])('leaves them unknown after %s, and keeps the rest', async (_name, body) => {
  answers(body);
  expect(readNumbers(await read())).toMatchObject({ views: null, likes: 12, comments: null, shares: null });
});

it('asks nothing when Facebook reported nothing', async () => {
  reported.mockResolvedValue([]);
  answers(actions({ comment: 3 }));
  expect(await read()).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});

it('reads a reel’s from what upstream already has', async () => {
  answers({});
  reported.mockResolvedValue([series('Engagement', 9, { breakdowns: [{ label: 'By type', values: [{ label: 'Comment', total: 4 }, { label: 'Share', total: 2 }] }] })] as never);
  expect(readNumbers(await read('99'))).toMatchObject({ comments: 4, shares: 2 });
  expect(fetch).not.toHaveBeenCalled();
});
