// @vitest-environment jsdom
// OURS (2026-12-23): what the plan covers, as the menu and our screens read it.
import { createElement as h } from 'react';
import { SWRConfig } from 'swr';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));

import { usePlanFeatures } from './plans.hooks';

const Show = ({ org }: { org?: string }) => {
  const { data, error } = usePlanFeatures(org);
  return h('p', { role: 'status' }, data ? `weekly posts: ${data.weeklyPosts}` : error ? error.message : 'waiting');
};
const show = (org?: string) =>
  render(h(SWRConfig, { value: { provider: () => new Map() } }, h(Show, { org })));
const reads = (text: string) => waitFor(() => expect(screen.getByRole('status').textContent).toBe(text));
const answer = (organizationId: string, ok = true) =>
  ({ ok, json: async () => ({ organizationId, weeklyPosts: false, websiteReads: false }) });

beforeEach(() => request.mockReset());
afterEach(cleanup);

it('reads the plan of the business on screen', async () => {
  request.mockResolvedValue(answer('org-a'));
  show('org-a');
  await reads('weekly posts: false');
  expect(request).toHaveBeenCalledWith('/ours/plan/features');
});

it('does not use the answer for another business, or a failed one', async () => {
  request.mockResolvedValue(answer('org-b'));
  show('org-a');
  await reads('switched business');
  cleanup();
  request.mockResolvedValue(answer('org-a', false));
  show('org-a');
  await reads('load failed');
});

it('asks nothing until the business is known', async () => {
  show();
  await reads('waiting');
  expect(request).not.toHaveBeenCalled();
});
