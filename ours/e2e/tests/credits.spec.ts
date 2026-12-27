// OURS (2026-12-27): buying credits on "Plan and usage" (ours/docs/credits.md),
// against a stand-in for Autumn (fixtures/autumn.stand-in.cjs), so no money and
// no real service is involved. Run against a stack started with
// OURS_BILLING_MODE=autumn, AUTUMN_SECRET_KEY=am_sk_test_standin,
// OURS_AI_CREDITS=true, OURS_CREDIT_SALES=true, something to spend them on
// (OURS_PHOTO_EDITS, OURS_PHOTO_WORDS and OURS_PHOTO_ADVERTS=true) and the backend's
// NODE_OPTIONS="--require $PWD/ours/e2e/tests/fixtures/autumn.stand-in.cjs":
//   E2E_CREDITS=on pnpm exec playwright test credits
import { expect, Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { query, signUp } from './helpers';

test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_CREDITS !== 'on', 'needs a stack with the stand-in for Autumn (set E2E_CREDITS=on)');
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal, cpk-web-inspector { display: none !important; }';
      document.head.append(style);
    });
  });
});

// Pictures of each step, only when a folder for them is given.
test.use({ deviceScaleFactor: process.env.E2E_SHOTS ? 2 : 1 });
const shoot = async (page: Page, name: string) => {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.waitForTimeout(400);
  for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]] as const) {
    await page.setViewportSize(viewport);
    await page.getByTestId('plan-credits').screenshot({ path: `${folder}/${name}-${size}.png` });
  }
};

test('an owner buys credits, changes the monthly limit and keeps what they paid for', async ({ page }) => {
  const email = await signUp(page, /\/(plan|launches|start)/);
  const [{ id: orgId }] = await query<{ id: string }>(
    `select o."organizationId" as id from "UserOrganization" o join "User" u on u.id = o."userId" where u.email = $1`, [email]
  );
  // set up in billing, as the sweep does within a minute of signing up
  await expect(async () => {
    const [row] = await query<{ state: string }>(`select state from ours_autumn_customer where "organizationId" = $1`, [orgId]);
    expect(row?.state).toBe('ready');
  }).toPass({ timeout: 150_000, intervals: [3000] });

  await page.goto('/plan');
  const card = page.getByTestId('plan-credits');
  await expect(card.getByTestId('credits-left')).toHaveText('600 left');
  await expect(card.getByTestId('credits-about')).toContainText('0 of 600 used this month');
  await shoot(page, '1-balance');

  // charged at once to the saved card
  await card.getByTestId('credits-buy-open').click();
  await expect(card.getByTestId('credits-buy-confirm')).toHaveText('Pay £10 for 1,000 credits with your Visa ending 4242');
  await shoot(page, '2-buying');
  await card.getByTestId('credits-buy-confirm').click();
  await expect(card.getByTestId('credits-paid')).toHaveText('Thank you. Your credits are ready to use.');
  await expect(card.getByTestId('credits-left')).toHaveText('1,600 left');
  await expect(page.getByTestId('plan-invoices')).toContainText('1,000 credits');
  await shoot(page, '3-bought');
  // still there after a reload, and counted once
  await page.reload();
  await expect(card.getByTestId('credits-left')).toHaveText('1,600 left');
  expect(await query(`select credits, minor from ours_credit_purchase where "organizationId" = $1`, [orgId])).toEqual([{ credits: 1000, minor: 1000 }]);

  // a declined card buys nothing: Stripe's page opens to pay another way
  await page.route('https://invoice.stripe.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stand-in for Stripe</h1>' }));
  await card.getByTestId('credits-buy-open').click();
  await card.getByTestId('credits-pack-500').click();
  await card.getByTestId('credits-buy-confirm').click();
  await page.waitForURL('https://invoice.stripe.com/**');
  await page.goto('/plan');
  await expect(card.getByTestId('credits-left')).toHaveText('1,600 left');
  await shoot(page, '4-declined');

  // the monthly limit holds, and can be changed
  await card.getByTestId('credits-limit-change').click();
  await card.getByTestId('credits-limit-input').fill('30');
  await card.getByTestId('credits-limit-save').click();
  await expect(card.getByTestId('credits-limit')).toContainText('Your monthly limit for buying credits is £30. You’ve spent £10 this month.');
  await card.getByTestId('credits-buy-open').click();
  await expect(card.getByTestId('credits-pack-2500')).toContainText('Over your monthly limit');
  await shoot(page, '5-limit');
  await card.getByTestId('credits-limit-change').click();
  await card.getByTestId('credits-limit-input').fill('60');
  await card.getByTestId('credits-limit-save').click();
  await expect(card.getByTestId('credits-limit')).toContainText('£60');

  // paid on Stripe's page, and found a few seconds after coming back
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Stand-in for Stripe</h1>' }));
  await card.getByTestId('credits-pack-2500').click();
  await card.getByTestId('credits-buy-confirm').click();
  await page.waitForURL('https://checkout.stripe.com/**');
  await page.goto('/plan?credits=success');
  await expect(card.getByTestId('credits-paid')).toContainText('We’re confirming your payment');
  await expect(card.getByTestId('credits-buy-open')).toHaveCount(0);
  await expect(card.getByTestId('credits-paid')).toHaveText('Thank you. Your credits are ready to use.');
  await expect(card.getByTestId('credits-left')).toHaveText('4,100 left');
  expect(new URL(page.url()).search).toBe('');
});
