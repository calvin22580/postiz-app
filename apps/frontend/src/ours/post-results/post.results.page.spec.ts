// @vitest-environment jsdom
// OURS: "How your posts did" on screen: unknown is said, not shown as 0, and
// every state leads somewhere.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PostResultsPage } from '@gitroom/frontend/ours/post-results/post.results.page';
import type { PostResults } from '@gitroom/frontend/ours/post-results/post.results.hooks';

const state = vi.hoisted(() => ({
  on: true,
  weeklyPosts: true,
  answer: {} as { data?: unknown; error?: Error; isLoading?: boolean },
  mutate: vi.fn(),
  asked: [] as Record<string, unknown>[],
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'o1' }) }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({ usePlanFeatures: () => ({ data: { weeklyPosts: state.weeklyPosts } }) }));
vi.mock('@gitroom/frontend/ours/post-results/post.results.hooks', () => ({
  usePostResultsStatus: () => ({ data: { on: state.on } }),
  useEveryPostResults: (choice: Record<string, unknown>) => {
    state.asked.push(choice);
    return { isLoading: false, mutate: state.mutate, ...state.answer };
  },
}));

const nothing = { views: null, likes: null, comments: null, shares: null, clicks: null } as const;
const unknown = { value: null, from: 0, before: null, beforeFrom: 0 } as const;
const totals = { views: null, likes: { value: 1274, from: 1, before: 900, beforeFrom: 1 }, comments: unknown, shares: unknown, clicks: unknown };
const channel = (id: string, more = {}) => ({
  id, name: `${id} page`, picture: null as string | null, identifier: id, platform: id, posts: 1, noNumbers: null as string | null, reconnect: false, totals, ...more,
});
const post = (id: string, channelId: string, more = {}) => ({
  id, group: id, channelId, at: '2026-12-20T09:00:00.000Z', text: `Post ${id}`, picture: null as string | null, url: null as string | null, repeats: false, ...nothing, ...more,
});
const page = (more: Partial<PostResults> = {}): PostResults => ({
  organizationId: 'o1', timezone: 'Europe/London', days: 30, from: '2026-11-28T00:00:00.000Z', to: '2026-12-27T13:00:00.000Z', sort: 'best', channel: null, simulated: false,
  channels: [channel('facebook'), channel('x', { noNumbers: 'X charges us.', totals: null })],
  posts: { value: 3, before: 1, repeated: false, counted: 2 }, totals,
  list: [post('a', 'facebook', { likes: 1274, comments: 0 }), post('b', 'facebook'), post('c', 'x')],
  more: 0, checking: { left: 0, again: null }, ...more,
});
const show = () => render(createElement(PostResultsPage));
const lastAsked = () => state.asked[state.asked.length - 1];

beforeEach(() => {
  Object.assign(state, { on: true, weeklyPosts: true, answer: { data: page() }, asked: [] });
  state.mutate.mockReset();
});
afterEach(cleanup);

it('says we don’t know, and keeps a real 0', () => {
  show();
  const [first, second, third] = screen.getAllByTestId('post-results-post');
  expect(within(first).getByTestId('number-likes').textContent).toBe('Likes1,274');
  expect(within(first).getByTestId('number-comments').textContent).toBe('Comments0');
  expect(within(first).getByTestId('number-clicks').textContent).toBe('ClicksWe don’t know');
  expect(within(second).getByTestId('numbers-none').textContent).toBe('We don’t know its numbers yet.');
  // its channel says why, so the post says nothing
  expect(within(third).queryByTestId('numbers-none')).toBeNull();
  expect(screen.getByTestId('post-results-likes').textContent).toBe('Likes1,274Up from 900From 1 of 2 posts');
  expect(screen.getByTestId('post-results-comments').textContent).toBe('CommentsWe don’t know');
  expect(screen.getByTestId('post-results-views').textContent).toContain('see them for each channel');
  expect(screen.getByTestId('post-results-compared').textContent).toContain('29/10/2026 to 27/11/2026');
});

it('says when there is nothing to compare with', () => {
  state.answer = { data: page({ posts: { value: 3, before: 0, repeated: false, counted: 2 } }) };
  show();
  expect(screen.getByTestId('post-results-compared').textContent).toContain('nothing to compare with yet');
  expect(screen.getByTestId('post-results-posts').textContent).toBe('Posts3');
});

it('compares nothing with a period a repeating post also went out in', () => {
  state.answer = { data: page({ posts: { value: 3, before: 1, repeated: true, counted: 2 } }) };
  show();
  expect(screen.getByTestId('post-results-compared').textContent).toBe('A repeating post counts once, with its latest numbers, so we can’t compare with the 30 days before.');
  expect(screen.getByTestId('post-results-posts').textContent).toBe('Posts3');
});

it('asks for another period, order, channel and more posts, from the top again', () => {
  state.answer = { data: page({ more: 30 }) };
  show();
  fireEvent.click(screen.getByTestId('post-results-more'));
  expect(lastAsked()).toEqual({ days: 30, sort: 'best', channel: null, limit: 40 });
  fireEvent.change(screen.getByTestId('post-results-sort'), { target: { value: 'clicks' } });
  expect(lastAsked()).toEqual({ days: 30, sort: 'clicks', channel: null, limit: 20 });
  fireEvent.click(screen.getByTestId('post-results-days-90'));
  fireEvent.click(screen.getByRole('button', { name: 'See posts on facebook page, facebook' }));
  expect(lastAsked()).toEqual({ days: 90, sort: 'clicks', channel: 'facebook', limit: 20 });
});

it.each([
  ['nothing connected', page({ channels: [], list: [], posts: { value: 0, before: 0, repeated: false, counted: 0 } }), 'Connect a channel first'],
  ['nothing sent', page({ list: [], posts: { value: 0, before: 0, repeated: false, counted: 0 } }), 'Nothing went out in the last 30 days'],
])('leads on with %s', (_name, data, words) => {
  state.answer = { data };
  show();
  expect(screen.getByTestId('post-results-empty').textContent).toContain(words);
  expect(within(screen.getByTestId('post-results-empty')).getByRole('link').getAttribute('href')).toBe('/launches');
});

it('says what is still coming, what is made up and what is signed out', () => {
  state.answer = { data: page({ simulated: true, checking: { left: 1, again: 5 }, channels: [channel('facebook', { reconnect: true })] }) };
  show();
  expect(screen.getByTestId('post-results-checking').textContent).toContain('still getting some of your numbers');
  expect(screen.getByTestId('post-results-simulated').textContent).toContain('made up');
  expect(screen.getByRole('link', { name: 'Reconnect it in Calendar' })).toBeTruthy();
});

it('offers another try when it can’t load, keeps old numbers when only the refresh failed', () => {
  state.answer = { error: new Error('load failed') };
  const view = show();
  fireEvent.click(within(screen.getByTestId('post-results-error')).getByRole('button'));
  expect(state.mutate).toHaveBeenCalledTimes(1);
  state.answer = { error: new Error('load failed'), data: page() };
  view.rerender(createElement(PostResultsPage));
  expect(screen.getByTestId('post-results-stale')).toBeTruthy();
  expect(screen.getAllByTestId('post-results-post')).toHaveLength(3);
  state.answer = { error: new BusinessSwitchedError() };
  view.rerender(createElement(PostResultsPage));
  expect(screen.getByTestId('post-results-switched')).toBeTruthy();
});

it('never leaves another period’s numbers under the one chosen', () => {
  const view = show();
  state.answer = { data: page(), isLoading: true };
  fireEvent.click(screen.getByTestId('post-results-days-7'));
  expect(screen.getByTestId('post-results-list').closest('[aria-busy="true"]')).toBeTruthy();
  state.answer = { data: page(), error: new Error('load failed') };
  view.rerender(createElement(PostResultsPage));
  expect(screen.getByTestId('post-results-stale').textContent).toContain('couldn’t load those posts');
  expect(screen.queryByTestId('post-results-list')).toBeNull();
});

it('has a tab for "What worked" only on a plan with weekly posts', () => {
  show();
  expect(within(screen.getByTestId('results-tabs')).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/post-results', '/results']);
  cleanup();
  state.weeklyPosts = false;
  show();
  expect(screen.queryByTestId('results-tabs')).toBeNull();
});

it('says it isn’t available while it is switched off', () => {
  Object.assign(state, { on: false, answer: { error: new Error('404') } });
  show();
  expect(screen.getByTestId('post-results-off')).toBeTruthy();
  expect(screen.queryByTestId('post-results-error')).toBeNull();
});
