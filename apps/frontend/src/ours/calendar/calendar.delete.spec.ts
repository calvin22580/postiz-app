// OURS (2026-12-17): a partial or uncertain delete must leave the editor open.
import { afterEach, expect, it, vi } from 'vitest';
import { deleteCalendarPosts } from './calendar.delete';

const root = { group: 'first', id: 'root' };
const t = (_key: string, fallback: string) => fallback;
const unconfirmed = 'We couldn’t confirm the deletion, so the post may still go out. Check it in Calendar before deleting it again.';
const changed = 'This post changed after you opened it, so it wasn’t deleted and may still be scheduled. Check it in Calendar before deleting it again.';
afterEach(() => vi.useRealTimers());

it.each([
  () => Response.json({ id: root.id, error: true }),
  () => Response.json({ id: root.id }, { status: 409 }),
  () => Response.json({ id: root.id }, { status: 202 }),
  () => new Response('<html>'),
  () => new Response(null, { status: 204 }),
])('refuses unconfirmed deletion %#', async reply => {
  const warn = vi.fn();
  const refresh = vi.fn();
  expect(await deleteCalendarPosts(async () => reply(), [root], warn, refresh, t)).toBe(false);
  expect(warn).toHaveBeenCalledWith(unconfirmed);
  expect(refresh).toHaveBeenCalledTimes(1);
});

// OURS (2026-12-22): a teammate's save moved the post to a new group, so the
// opened group holds nothing to delete. Say so, not "check the Page" (QA R12-006).
it.each([
  () => Response.json({ error: true }),
  () => Response.json({ id: 'other' }),
])('says a post that changed since it was opened was not deleted %#', async reply => {
  const warn = vi.fn();
  const refresh = vi.fn();
  expect(await deleteCalendarPosts(async () => reply(), [root], warn, refresh, t)).toBe(false);
  expect(warn).toHaveBeenCalledWith(changed);
  expect(warn.mock.calls.flat().join(' ')).not.toMatch(/Page|Cancellation/);
  expect(refresh).toHaveBeenCalledTimes(1);
});

// OURS (2026-12-22): it used to say "deleted" about a post that then appeared.
it('says a post that is going out right now was not deleted', async () => {
  const warn = vi.fn();
  const reply = () => Response.json({ statusCode: 400, message: 'busy', postSending: true }, { status: 400 });
  expect(await deleteCalendarPosts(async () => reply(), [root], warn, vi.fn(), t)).toBe(false);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('being sent right now, so it wasn’t deleted'));
});

it('says so too when the other channels were deleted', async () => {
  const warn = vi.fn();
  const request = vi.fn().mockResolvedValueOnce(Response.json({ id: root.id }))
    .mockResolvedValueOnce(Response.json({ postSending: true }, { status: 400 }));
  expect(await deleteCalendarPosts(request, [root, { group: 'second', id: 'other' }], warn, vi.fn(), t)).toBe(false);
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    'Some channels were deleted, but at least one is being sent right now, so it wasn’t deleted. Check it in Calendar in a few minutes.'
  );
});

it('times out a swallowed response without a retry or a second result', async () => {
  vi.useFakeTimers();
  const warn = vi.fn();
  const refresh = vi.fn();
  const request = vi.fn(() => new Promise<Response>(() => {}));
  const done = deleteCalendarPosts(request, [root], warn, refresh, t);
  await vi.advanceTimersByTimeAsync(15000);
  expect(await done).toBe(false);
  expect(warn).toHaveBeenCalledExactlyOnceWith(unconfirmed);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([true, false])('checks every selected sibling, final success %s', async success => {
  const warn = vi.fn();
  const refresh = vi.fn();
  const request = vi.fn().mockResolvedValueOnce(Response.json({ id: root.id }))
    .mockResolvedValueOnce(Response.json({ id: success ? 'other' : root.id }));
  const targets = [root, { group: 'second', id: 'other' }];
  expect(await deleteCalendarPosts(request, targets, warn, refresh, t)).toBe(success);
  expect(request.mock.calls).toEqual(targets.map(t => ['/posts/' + t.group, { method: 'DELETE' }]));
  expect(warn).toHaveBeenCalledTimes(success ? 0 : 1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

// OURS (2026-12-22): callers that pass no translation still get the owner's words.
it('words the warning without a translation and says when only some channels were deleted', async () => {
  const warn = vi.fn();
  const refresh = vi.fn();
  const request = vi.fn().mockResolvedValueOnce(Response.json({ id: root.id }))
    .mockResolvedValueOnce(Response.json({ error: true }));
  expect(await deleteCalendarPosts(request, [root, { group: 'second', id: 'other' }], warn, refresh)).toBe(false);
  expect(warn).toHaveBeenCalledWith('Some channels were deleted, but at least one changed after you opened it, so it wasn’t deleted and may still be scheduled. Check it in Calendar before deleting it again.');
  expect(await deleteCalendarPosts(async () => Response.json({ error: true }), [root], warn, refresh)).toBe(false);
  expect(warn).toHaveBeenLastCalledWith(changed);
});
