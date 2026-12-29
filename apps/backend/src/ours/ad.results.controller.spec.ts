// OURS (2026-12-28): changing your mind forgets the advert click of every
// business you own, and of nobody else's.
import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { AdResultsController } from './ad.results.controller';

it('forgets the click of each business the signed-in person owns', async () => {
  const org = (id: string, role: string, disabled = false) => ({ id, users: [{ role, disabled }] });
  const service = { forget: vi.fn().mockResolvedValue(undefined) };
  const organisations = {
    getOrgsByUserId: vi.fn().mockResolvedValue([
      org('mine', 'SUPERADMIN'), org('admin-of', 'ADMIN'), org('member-of', 'USER'), org('left', 'SUPERADMIN', true), org('second', 'SUPERADMIN'),
    ]),
  };
  const controller = new AdResultsController(service as never, organisations as never);
  await expect(controller.forget({ id: 'user-1' } as never)).resolves.toEqual({ forgotten: true });
  expect(organisations.getOrgsByUserId.mock.calls).toEqual([['user-1']]);
  expect(service.forget.mock.calls).toEqual([[['mine', 'second']]]);
  // so the app knows to try again
  service.forget.mockRejectedValueOnce(new Error('down'));
  await expect(controller.forget({ id: 'user-1' } as never)).rejects.toThrow('down');
});
