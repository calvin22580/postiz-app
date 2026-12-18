// OURS (2026-12-17): a partial or uncertain delete must leave the editor open.
import { afterEach, expect, it, vi } from 'vitest';
import { deleteCalendarPosts } from './calendar.delete';

const root = { group: 'first', id: 'root' };
afterEach(() => vi.useRealTimers());

it.each([
  () => Response.json({ id: 'other' }),
  () => Response.json({ error: true }),
  () => Response.json({ id: root.id, error: true }),
  () => Response.json({ id: root.id }, { status: 409 }),
  () => Response.json({ id: root.id }, { status: 202 }),
  () => new Response('<html>'),
  () => new Response(null, { status: 204 }),
])('refuses unconfirmed deletion %#', async reply => {
  const warn = vi.fn();
  const refresh = vi.fn();
  expect(await deleteCalendarPosts(async () => reply(), [root], warn, refresh)).toBe(false);
  expect(warn).toHaveBeenCalledWith('Cancellation was not confirmed. Check the Page before posting again.');
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('times out a swallowed response without a retry or a second result', async () => {
  vi.useFakeTimers();
  const warn = vi.fn();
  const refresh = vi.fn();
  const request = vi.fn(() => new Promise<Response>(() => {}));
  const done = deleteCalendarPosts(request, [root], warn, refresh);
  await vi.advanceTimersByTimeAsync(15000);
  expect(await done).toBe(false);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([true, false])('checks every selected sibling, final success %s', async success => {
  const warn = vi.fn();
  const refresh = vi.fn();
  const request = vi.fn().mockResolvedValueOnce(Response.json({ id: root.id }))
    .mockResolvedValueOnce(Response.json({ id: success ? 'other' : root.id }));
  const targets = [root, { group: 'second', id: 'other' }];
  expect(await deleteCalendarPosts(request, targets, warn, refresh)).toBe(success);
  expect(request.mock.calls).toEqual(targets.map(t => ['/posts/' + t.group, { method: 'DELETE' }]));
  expect(warn).toHaveBeenCalledTimes(success ? 0 : 1);
  expect(refresh).toHaveBeenCalledTimes(1);
});
