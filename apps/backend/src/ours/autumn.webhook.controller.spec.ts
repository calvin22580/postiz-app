// OURS (2026-12-21): the Autumn webhook route (step 6a).
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { AutumnWebhookController } from './autumn.webhook.controller';
import { TrialOnlyCheckoutGuard } from './trial.only.checkout.guard';

afterEach(() => vi.unstubAllEnvs());

describe('AutumnWebhookController', () => {
  it('passes the raw body and headers on, and answers with the status', async () => {
    const webhooks = { receive: vi.fn().mockResolvedValueOnce(200).mockResolvedValueOnce(500) };
    const controller = new AutumnWebhookController(webhooks as never);
    const res = { status: vi.fn() };
    const body = Buffer.from('{}');
    const headers = { 'svix-id': 'msg_1' };
    expect(await controller.webhook({ rawBody: body } as never, headers, res as never)).toEqual({ received: true });
    expect(webhooks.receive).toHaveBeenCalledWith(body, headers);
    expect(res.status).toHaveBeenLastCalledWith(200);
    // anything but 2xx: Autumn sends it again
    expect(await controller.webhook({ rawBody: body } as never, headers, res as never)).toEqual({ received: false });
    expect(res.status).toHaveBeenLastCalledWith(500);
  });

  it('stays open while new plans are switched off, since it changes no money', () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    const guard = new TrialOnlyCheckoutGuard(new Reflector());
    const context = new ExecutionContextHost([{ method: 'POST' }], AutumnWebhookController, AutumnWebhookController.prototype.webhook);
    expect(guard.canActivate(context)).toBe(true);
  });
});
