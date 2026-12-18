import type Stripe from 'stripe';
import { afterEach, expect, it, vi } from 'vitest';
import { OWNER_LOOPBACK, OWNER_SCOPE, ownerAccess, withOwnerAccess, type LocalStripe } from './owner.access';
import { hostedLink } from './owner.sandbox';

afterEach(() => vi.unstubAllEnvs());

it('requires an explicit matching private installation and both exact Plan returns', async () => {
  for (const [name, value] of Object.entries({
    OURS_OWNER_STANDARD_FIXTURE: OWNER_SCOPE, OURS_ADMISSION_FIXTURE: 'private', OURS_MANAGED_BOOT: 'test',
    FRONTEND_URL: OWNER_LOOPBACK, OURS_HOSTED_TRIAL_GUARD: 'true', OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true',
  })) vi.stubEnv(name, value);
  const unused = vi.fn(async (): Promise<never> => { throw Error('Unexpected call'); });
  const install = (planOrigin: string | undefined, run: () => Promise<void>) => withOwnerAccess({
    db: { $transaction: unused }, autumn: unused, stripe: {
      organizationId: 'org', ownerId: 'owner', account: 'acct_Test', priceId: 'price_Test',
      signingSecret: 'whsec_' + 'x'.repeat(32), exchange: unused, planOrigin,
    } as LocalStripe,
  }, run);
  const page = {
    id: 'cs_test_Test', url: 'https://checkout.stripe.com/c/pay/cs_test_Test', status: 'open', payment_status: 'unpaid',
    subscription: null, invoice: null, payment_method_types: ['card'], adaptive_pricing: { enabled: false },
    expires_at: Math.floor(Date.now() / 1000) + 60, success_url: OWNER_LOOPBACK + '/plan?checkout=success',
    cancel_url: OWNER_LOOPBACK + '/plan?checkout=cancelled',
  } as Stripe.Checkout.Session;
  await install(undefined, async () => expect(ownerAccess()).toBeUndefined());
  await install(OWNER_LOOPBACK, async () => {
    expect(hostedLink(page)).toBe(page.url);
    for (const key of ['success_url', 'cancel_url'] as const) {
      for (const url of [page[key] + '#', page[key]!.replace(OWNER_LOOPBACK, 'https://app.example.invalid')]) {
        expect(hostedLink({ ...page, [key]: url })).toBeNull();
      }
    }
    vi.stubEnv('NODE_ENV', 'production');
    expect(hostedLink(page)).toBeNull();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('FRONTEND_URL', 'https://app.example.invalid');
    expect(hostedLink(page)).toBeNull();
  });
  for (const other of ['https://example.invalid', OWNER_LOOPBACK + '/', 'https://127.0.0.1:57444', 'http://127.0.0.1:57443']) {
    vi.stubEnv('FRONTEND_URL', other);
    await install(other, async () => expect(ownerAccess()).toBeUndefined());
  }
  expect(unused).not.toHaveBeenCalled();
});
