// OURS: a design that wasn't saved stays open, and says so.
import { beforeEach, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ fetch: vi.fn(), show: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => app.fetch }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: app.show }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

import { useDesignSave } from '@gitroom/frontend/ours/media/design.save';

beforeEach(() => vi.clearAllMocks());

it('hands on the answer of a design that was saved', async () => {
  const refused = vi.fn();
  app.fetch.mockResolvedValue(new Response('{"id":"1"}', { status: 201 }));
  await expect((await useDesignSave(refused)('/media/upload-simple', {})).json()).resolves.toEqual({ id: '1' });
  expect(refused).not.toHaveBeenCalled();
  expect(app.show).not.toHaveBeenCalled();
});

it.each([
  ['the server refuses it', () => Promise.resolve(new Response('{}', { status: 500 }))],
  ['the connection drops', () => Promise.reject(new TypeError('Failed to fetch'))],
])('stops and says so when %s', async (_why, answer) => {
  const refused = vi.fn();
  app.fetch.mockImplementation(answer);
  await expect(useDesignSave(refused)('/media/upload-simple', {})).rejects.toThrow();
  expect(refused).toHaveBeenCalledTimes(1);
  expect(app.show).toHaveBeenCalledWith('Your design wasn’t saved. Please try again.', 'warning');
});
