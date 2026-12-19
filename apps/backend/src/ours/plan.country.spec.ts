// OURS (2026-12-19): the visitor's country (Cloudflare's CF-IPCountry, set
// by our Worker) reaches the plan service, and only as two capital letters.
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { PlanController } from './plan.controller';

const org = { id: 'org-1', users: [{ role: 'ADMIN' }] } as never;
const user = { id: 'user-1', email: 'owner@example.invalid' } as never;
const request = (country?: string) => ({ headers: country === undefined ? {} : { 'cf-ipcountry': country }, cookies: {} }) as Request;

describe('the visitor’s country', () => {
  const service = { overview: vi.fn(async () => ({})), changePlan: vi.fn(async () => ({})) };
  const controller = new PlanController(service as never);

  it.each([['GB', 'GB'], ['FR', 'FR'], ['XX', 'XX'], ['gb', undefined], ['T1', undefined], ['GBR', undefined], [undefined, undefined]])(
    'passes %s on as %s', async (header, country) => {
      service.overview.mockClear();
      service.changePlan.mockClear();
      await controller.getOverview(org, user, request(header));
      expect(service.overview).toHaveBeenCalledWith('org-1', true, undefined, country);
      await controller.changePlan(org, user, { plan: 'scheduler_standard', currency: 'gbp', monthlyPence: 2900 }, request(header));
      expect(service.changePlan).toHaveBeenCalledWith('org-1', 'scheduler_standard', true, 'owner@example.invalid', undefined,
        { country, currency: 'gbp', monthlyPence: 2900 });
    });
});
