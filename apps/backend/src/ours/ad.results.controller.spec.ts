// OURS (2026-12-28): only the owner can have an advert click forgotten, and only their own.
import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { expect, it, vi } from 'vitest';
import { AdResultsController } from './ad.results.controller';

const org = (role: string) => ({ id: 'org-1', users: [{ role }] }) as never;

it('forgets the click of the signed-in owner’s organisation', async () => {
  const service = { forget: vi.fn().mockResolvedValue(undefined) };
  const controller = new AdResultsController(service as never);
  await expect(controller.forget(org('SUPERADMIN'))).resolves.toEqual({ forgotten: true });
  expect(service.forget.mock.calls).toEqual([['org-1']]);
  for (const role of ['ADMIN', 'USER']) {
    await expect(controller.forget(org(role))).rejects.toThrow(ForbiddenException);
  }
  expect(service.forget).toHaveBeenCalledTimes(1);
});
