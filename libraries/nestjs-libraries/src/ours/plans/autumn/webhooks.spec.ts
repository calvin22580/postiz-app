// OURS (2026-12-21): Autumn's webhooks (step 6).
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutumnWebhooks, verifyAutumnWebhook } from './webhooks';

const secret = 'whsec_' + Buffer.from('a test signing secret, 32 bytes!').toString('base64');
const now = Date.UTC(2026, 11, 21, 9);
const org = 'org-1';

const sign = (body: string, id = 'msg_1', at = Math.floor(now / 1000), key = secret) => ({
  'svix-id': id,
  'svix-timestamp': String(at),
  'svix-signature': 'v1,' + createHmac('sha256', Buffer.from(key.slice(6), 'base64')).update(`${id}.${at}.${body}`).digest('base64'),
});

describe('verifyAutumnWebhook', () => {
  it('matches Svix’s published example', () => {
    // docs.svix.com, "Verifying Webhooks Manually", example signatures
    const body = Buffer.from('{"event_type":"ping","data":{"success":true}}');
    const headers = {
      'svix-id': 'msg_loFOjxBNrRLzqYUf', 'svix-timestamp': '1731705121',
      'svix-signature': 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
    };
    expect(verifyAutumnWebhook(body, headers, 'whsec_plJ3nmyCDGBKInavdOK15jsl', 1731705121_000)).toBe(true);
    // the same delivery an hour later could be a recording played back
    expect(verifyAutumnWebhook(body, headers, 'whsec_plJ3nmyCDGBKInavdOK15jsl', 1731708721_000)).toBe(false);
  });

  it('accepts any one of several signatures, and the webhook- headers', () => {
    const body = '{"type":"billing.updated"}';
    const signed = sign(body);
    expect(verifyAutumnWebhook(Buffer.from(body), {
      ...signed, 'svix-signature': 'v1,bm9wZQ== v2,abc ' + signed['svix-signature'],
    }, secret, now)).toBe(true);
    expect(verifyAutumnWebhook(Buffer.from(body), {
      'webhook-id': signed['svix-id'], 'webhook-timestamp': signed['svix-timestamp'], 'webhook-signature': signed['svix-signature'],
    }, secret, now)).toBe(true);
  });

  it('refuses a changed body, another secret, a missing header or no secret', () => {
    const body = '{"type":"billing.updated"}';
    const signed = sign(body);
    expect(verifyAutumnWebhook(Buffer.from(body + ' '), signed, secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), sign(body, 'msg_1', Math.floor(now / 1000), 'whsec_b3RoZXI='), secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), { ...signed, 'svix-id': 'msg_2' }, secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), { ...signed, 'svix-timestamp': undefined }, secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), signed, undefined, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), signed, 'not-a-whsec', now)).toBe(false);
    expect(verifyAutumnWebhook(undefined, signed, secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), sign(body, 'msg_1', Math.floor(now / 1000) - 301), secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), sign(body, 'msg_1', Math.floor(now / 1000) + 301), secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), { ...signed, 'svix-timestamp': '1e9' }, secret, now)).toBe(false);
    expect(verifyAutumnWebhook(body as never, signed, secret, now)).toBe(false);
    // only v1, exactly "v1,<signature>"
    const value = signed['svix-signature'].slice(3);
    expect(verifyAutumnWebhook(Buffer.from(body), { ...signed, 'svix-signature': 'v2,' + value }, secret, now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), { ...signed, 'svix-signature': `v1,${value},x` }, secret, now)).toBe(false);
    // a secret that isn't base64 after whsec_
    expect(verifyAutumnWebhook(Buffer.from(body), signed, 'whsec_!!', now)).toBe(false);
    expect(verifyAutumnWebhook(Buffer.from(body), signed, 'whsec_', now)).toBe(false);
  });
});

describe('AutumnWebhooks', () => {
  const setup = () => {
    const repository = { find: vi.fn().mockResolvedValue({ state: 'ready' }) };
    const customers = { sync: vi.fn().mockResolvedValue({}) };
    return { repository, customers, webhooks: new AutumnWebhooks(repository as never, customers as never) };
  };
  const deliver = (webhooks: AutumnWebhooks, event: unknown) => {
    const body = JSON.stringify(event);
    return webhooks.receive(Buffer.from(body), sign(body));
  };

  beforeEach(() => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    vi.stubEnv('OURS_AUTUMN_WEBHOOK_SECRET', secret);
    vi.useFakeTimers({ now, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('reads the plan from Autumn when a workspace’s plan or allowances change', async () => {
    const { webhooks, customers, repository } = setup();
    for (const type of ['billing.updated', 'balances.limit_reached', 'balances.limit_restored']) {
      expect(await deliver(webhooks, { type, data: { customer_id: org, plan_changes: [] } })).toBe(200);
    }
    expect(repository.find).toHaveBeenCalledWith(org);
    expect(customers.sync).toHaveBeenCalledTimes(3);
    expect(customers.sync).toHaveBeenCalledWith(org);
  });

  it('asks Autumn to send it again when the plan can’t be read or saved', async () => {
    const { webhooks, customers, repository } = setup();
    customers.sync.mockRejectedValueOnce(new Error('Autumn away'));
    expect(await deliver(webhooks, { type: 'billing.updated', data: { customer_id: org } })).toBe(500);
    repository.find.mockRejectedValueOnce(new Error('db down'));
    expect(await deliver(webhooks, { type: 'billing.updated', data: { customer_id: org } })).toBe(500);
  });

  it('leaves alone workspaces not set up yet, customers that aren’t ours and other events', async () => {
    const { webhooks, customers, repository } = setup();
    repository.find.mockResolvedValueOnce({ state: 'pending' }).mockResolvedValueOnce(null);
    expect(await deliver(webhooks, { type: 'billing.updated', data: { customer_id: org } })).toBe(200);
    expect(await deliver(webhooks, { type: 'billing.updated', data: { customer_id: 'someone-else' } })).toBe(200);
    expect(await deliver(webhooks, { type: 'billing.auto_topup_succeeded', data: { customer_id: org } })).toBe(200);
    expect(await deliver(webhooks, { type: 'billing.updated', data: {} })).toBe(200);
    const body = 'not json';
    expect(await webhooks.receive(Buffer.from(body), sign(body))).toBe(200);
    expect(customers.sync).not.toHaveBeenCalled();
  });

  it('does nothing for an unsigned delivery, without a secret, or outside Autumn billing', async () => {
    const { webhooks, customers, repository } = setup();
    const body = JSON.stringify({ type: 'billing.updated', data: { customer_id: org } });
    expect(await webhooks.receive(Buffer.from(body), { 'svix-id': 'msg_1' })).toBe(400);
    vi.stubEnv('OURS_AUTUMN_WEBHOOK_SECRET', '');
    expect(await webhooks.receive(Buffer.from(body), sign(body))).toBe(500);
    vi.stubEnv('OURS_AUTUMN_WEBHOOK_SECRET', 'a-signing-secret');
    expect(await webhooks.receive(Buffer.from(body), sign(body))).toBe(500);
    vi.stubEnv('OURS_AUTUMN_WEBHOOK_SECRET', secret);
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    expect(await webhooks.receive(Buffer.from(body), sign(body))).toBe(404);
    expect(repository.find).not.toHaveBeenCalled();
    expect(customers.sync).not.toHaveBeenCalled();
  });
});
