// OURS (2026-12-21): Autumn's webhooks (step 6, OURS_BILLING_MODE=autumn).
// Autumn sends them through Svix, signed with the endpoint's secret
// (OURS_AUTUMN_WEBHOOK_SECRET, "whsec_…"). An event only tells us which
// workspace changed: its plan is then read from Autumn itself, so a replayed,
// late or out-of-order event can never put an old plan in the local copy.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { autumnMode } from '../plans.config';
import { AutumnRepository } from './autumn.repository';
import { AutumnCustomers } from './customers';

// Svix's own default: an older delivery could be a recorded one played back.
const TOLERANCE_SECONDS = 5 * 60;

// The events that change a workspace's plan or its allowances.
export const AUTUMN_EVENTS = ['billing.updated', 'balances.limit_reached', 'balances.limit_restored'] as const;

const event = z.object({
  type: z.string(),
  data: z.object({ customer_id: z.string().min(1).max(100) }).passthrough(),
});

type Headers = Record<string, string | string[] | undefined>;

// "whsec_" and the key in base64, as Autumn's dashboard shows it.
const signingKey = (secret: string | undefined) => {
  const value = secret?.trim() ?? '';
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const key = Buffer.from(value.slice(6), 'base64');
  return key.length ? key : null;
};
export const validWebhookSecret = (secret: string | undefined) => signingKey(secret) !== null;
const header = (headers: Headers, name: string) => {
  const value = headers[`svix-${name}`] ?? headers[`webhook-${name}`];
  return Array.isArray(value) ? value[0] : value;
};

// Svix's documented check (docs.svix.com, "Verifying Webhooks Manually"):
// an HMAC-SHA256 of "id.timestamp.body", keyed with the secret after
// "whsec_", matching any of the signatures sent, within the tolerance.
export function verifyAutumnWebhook(
  body: Buffer | undefined, headers: Headers, secret: string | undefined, now = Date.now()
) {
  const id = header(headers, 'id');
  const timestamp = header(headers, 'timestamp');
  const signatures = header(headers, 'signature');
  const key = signingKey(secret);
  if (!Buffer.isBuffer(body) || !id || !timestamp || !signatures || !key || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(
    createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest('base64'));
  return signatures.split(' ').some((entry) => {
    const parts = entry.split(',');
    if (parts.length !== 2 || parts[0] !== 'v1') return false;
    const given = Buffer.from(parts[1]);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

// 200: done or nothing to do. 400: not from Autumn (not retried by us, but
// Svix retries it). 500: try again later. 404: Autumn billing is off.
export type WebhookResult = 200 | 400 | 404 | 500;

@Injectable()
export class AutumnWebhooks {
  private readonly logger = new Logger('AutumnWebhooks');

  constructor(private repository: AutumnRepository, private customers: AutumnCustomers) {}

  // Never throws: a failure asks Autumn to send the event again.
  async receive(body: Buffer | undefined, headers: Headers): Promise<WebhookResult> {
    if (!autumnMode()) return 404;
    const secret = process.env.OURS_AUTUMN_WEBHOOK_SECRET;
    if (!validWebhookSecret(secret)) {
      this.logger.error('An Autumn webhook arrived, but OURS_AUTUMN_WEBHOOK_SECRET is not set or not a whsec_ secret.');
      return 500;
    }
    if (!verifyAutumnWebhook(body, headers, secret)) return 400;
    let parsed: z.infer<typeof event>;
    try {
      parsed = event.parse(JSON.parse(body!.toString('utf8')));
    } catch {
      // Signed by Autumn but not an event we understand: nothing to do.
      return 200;
    }
    if (!(AUTUMN_EVENTS as readonly string[]).includes(parsed.type)) return 200;
    const organizationId = parsed.data.customer_id;
    try {
      // Only workspaces whose Autumn customer we created and saved. A new
      // one is still being set up by the sweep, which reads Autumn itself.
      const row = await this.repository.find(organizationId);
      if (row?.state !== 'ready') return 200;
      await this.customers.sync(organizationId);
      return 200;
    } catch {
      this.logger.warn(`Autumn webhook (${parsed.type}): the plan could not be read; Autumn will send it again.`);
      return 500;
    }
  }
}
