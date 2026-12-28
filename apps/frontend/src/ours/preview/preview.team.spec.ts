// @vitest-environment jsdom
// OURS (2026-12-27): what a visitor and the team are told about the comments
// on a post's preview page, where each reads them, and how one is deleted.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ user: undefined as any, fetch: vi.fn(), ask: vi.fn(), toast: vi.fn(), mutate: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => app.fetch }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: app.ask }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: app.toast }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, text: string) => text }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => app.user }));
vi.mock('@gitroom/frontend/components/preview/preview.comments.context', () => ({
  usePreviewComments: () => ({ organizationId: 'org', mutate: app.mutate }),
}));

import { PreviewTeamTools, PreviewVisitorNote, notSent, sentToTeam, usePreviewCommentsAddress } from './preview.team';

const member = { id: 'user', orgId: 'org' };
const outsiders = [undefined, { id: 'user', orgId: 'another' }];
const comment = (change: object = {}) => ({ id: 'one', parentId: null, content: 'Hello', name: 'Sam', visitor: true, ...change }) as any;
const tools = (change?: object) => { cleanup(); return render(h(PreviewTeamTools, { comment: comment(change) })).container.textContent; };
const remove = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete: Sam, Hello' })); });

beforeEach(() => { vi.resetAllMocks(); app.user = member; });
afterEach(cleanup);

it('tells everyone outside the team who will read a comment, and offers them nothing else', () => {
  for (const user of outsiders) {
    app.user = user;
    cleanup();
    expect(render(h(PreviewVisitorNote)).container.textContent).toContain('only to the business’s own team');
    expect(tools()).toBe('');
    expect(renderHook(() => usePreviewCommentsAddress('post', 'org')).result.current).toBe('/public/posts/post/comments');
  }
});

it('goes on saying where a visitor’s comment went', () => {
  app.user = undefined;
  render(h(PreviewVisitorNote));
  const t = ((_key: string, text: string) => text) as any;
  act(() => sentToTeam(app.toast, t));
  expect(app.toast).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Sent to the business'));
  expect(screen.getByRole('status').textContent).toContain('Sent to the business');
  // the next one is refused, or over the limit
  let words: (string | undefined)[] = [];
  act(() => { words = [notSent(400, 'Name is required', t), notSent(429, 'ThrottlerException', t)]; });
  expect(words).toEqual(['Name is required', expect.stringContaining('Please try again later')]);
  expect(screen.getByRole('status').textContent).toContain('only to the business’s own team');
});

it('shows the team which comments only they can see', () => {
  expect(render(h(PreviewVisitorNote)).container.textContent).toBe('');
  expect(renderHook(() => usePreviewCommentsAddress('post', 'org')).result.current).toBe('/ours/preview-comments/post');
  expect(tools()).toContain('Only your team can see this and any replies');
  expect(tools({ parentId: 'root' })).toBe('Only your team can see thisDelete');
  expect(tools({ visitor: false })).toBe('Delete');
});

it('asks before it deletes, and fetches the comments again', async () => {
  tools();
  await remove();
  expect(app.fetch).not.toHaveBeenCalled();
  app.ask.mockResolvedValue(true);
  // 404: a teammate was first
  for (const response of [{ ok: true, status: 200 }, { ok: false, status: 404 }]) {
    app.fetch.mockResolvedValueOnce(response);
    await remove();
    expect(app.fetch).toHaveBeenLastCalledWith('/ours/preview-comments/one', { method: 'DELETE' });
  }
  expect(app.mutate).toHaveBeenCalledTimes(2);
  expect(app.toast).not.toHaveBeenCalled();
});

it('says when it could not delete one', async () => {
  app.ask.mockResolvedValue(true);
  tools();
  app.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  await remove();
  app.fetch.mockRejectedValueOnce(new Error('offline'));
  await remove();
  expect(app.toast).toHaveBeenCalledTimes(2);
  expect(app.toast).toHaveBeenLastCalledWith(expect.stringContaining('couldn’t delete it'), 'warning');
  expect(app.mutate).not.toHaveBeenCalled();
});
