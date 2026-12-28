// @vitest-environment jsdom
// OURS (2026-12-28): "Your posts so far" on Plan and usage, with offline
// replies and the real SWR cache.
import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { PostsSoFar } from './posts.so.far';

const request = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const mount = () =>
  render(createElement(SWRConfig, { value: { provider: () => new Map() } }, createElement(PostsSoFar, { orgId: 'a' })));

beforeEach(() => void request.mockReset());
afterEach(cleanup);

it.each([
  [{ sent: 12, channels: 2, scheduled: 3 }, '12 posts have gone out on 2 channels. 3 more are scheduled. A post to two channels counts as two. See your posts'],
  [{ sent: 1, channels: 1, scheduled: 1 }, '1 post has gone out on 1 channel. 1 more is scheduled. See your posts'],
  [{ sent: 2, channels: 1, scheduled: 0 }, '2 posts have gone out on 1 channel. See your posts'],
  [{ sent: 2, channels: 1, scheduled: 3, repeats: true }, '2 posts have gone out on 1 channel. 3 more are scheduled. Repeating posts aren’t counted. See your posts'],
])('says %j', async (counts, words) => {
  request.mockResolvedValueOnce(reply({ organizationId: 'a', ...counts }));
  mount();
  expect((await screen.findByTestId('plan-posts-so-far')).textContent).toBe(`Your posts so far${words}`);
  expect(screen.getByRole('link').getAttribute('href')).toBe('/launches?display=list&list=published');
  expect(request).toHaveBeenCalledWith('/ours/posts-so-far');
});

it.each([
  ['nothing has gone out yet', () => Promise.resolve(reply({ organizationId: 'a', sent: 0, channels: 0, scheduled: 4 }))],
  ['only repeating posts have gone out', () => Promise.resolve(reply({ organizationId: 'a', sent: 0, channels: 0, scheduled: 0, repeats: true }))],
  ['it is loading', () => new Promise(() => undefined)],
  ['it couldn’t be read', () => Promise.resolve(reply({}, 500))],
  ['the session has moved to another business', () => Promise.resolve(reply({ organizationId: 'b', sent: 9, channels: 1, scheduled: 0 }))],
])('shows nothing when %s', async (_name, answer) => {
  request.mockImplementationOnce(answer);
  const { container } = mount();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(container.innerHTML).toBe('');
});
