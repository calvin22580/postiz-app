// OURS (2026-12-27): the free "three posts" page, from a website's address to
// the posts waiting in a new account (ours/docs/three-posts.md). The website
// is made up and served from this machine, and the stand-in writes the posts:
// no AI is called and nothing is paid for. Run against a stack started with
// OURS_THREE_POSTS=demo, OURS_PUBLIC_TRIALS=true, DISABLE_REGISTRATION=true,
// OURS_BILLING_MODE=autumn, OURS_SIGNUP_SOURCE=true,
// OURS_FIRST_WEEK_FROM=2026-12-01 and OURS_CRAWLER_ALLOW_PRIVATE=true:
//   E2E_THREE_POSTS=on pnpm exec playwright test three-posts
import { expect, Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { query } from './helpers';
import { startTestSite } from './fixtures/test.site';

test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_THREE_POSTS !== 'on', 'needs a stack started with OURS_THREE_POSTS=demo (set E2E_THREE_POSTS=on)');
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal, cpk-web-inspector { display: none !important; }';
      document.head.append(style);
    });
  });
});

// Pictures of each step, only when a folder for them is given.
const shoot = async (page: Page, name: string) => {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  const { width } = page.viewportSize()!;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${folder}/${name}-${width < 700 ? 'phone' : 'desktop'}.png`, fullPage: true });
};

const fitsAcross = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

const walk = async (page: Page) => {
  const site = await startTestSite();
  try {
    await page.goto('/three-posts?from=ad-facebook-c');
    await expect(page.getByTestId('three-posts-heading')).toContainText('Three posts for your business, free');
    await fitsAcross(page);
    await shoot(page, '1-start');

    // it says what is missing, and nothing has been sent
    await page.getByRole('button', { name: 'Write my three posts' }).click();
    await expect(page.getByTestId('three-posts-problem')).toContainText('Check it’s spelt right');
    await page.getByLabel('Your website').fill(site.url);
    await page.getByRole('button', { name: 'Write my three posts' }).click();
    await expect(page.getByTestId('three-posts-problem')).toContainText('Tick the box');
    await shoot(page, '2-missing');

    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Write my three posts' }).click();
    await expect(page.getByTestId('three-posts-heading')).toContainText('for Harbour Lane Bakery', { timeout: 60_000 });
    await expect(page.getByTestId('three-posts-demo')).toBeVisible();
    const posts = page.getByTestId('three-posts-post');
    await expect(posts).toHaveCount(3);
    await expect(page.locator('main')).not.toContainText('Best Bakery 2024');
    await posts.first().getByText('Where this came from').click();
    await fitsAcross(page);
    await shoot(page, '3-ready');

    // the link in the address brings them back
    const [, token] = page.url().split('#');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await page.reload();
    await expect(posts).toHaveCount(3);

    // on to the free trial, with the advert's own label and the posts
    await page.getByTestId('three-posts-trial').click();
    await expect(page.getByTestId('trial-three-posts')).toBeVisible();
    await shoot(page, '4-sign-up');
    let sent: Record<string, string> = {};
    await page.route('**/auth/trial', (route) =>
      route.request().method() === 'POST' ? route.fulfill({ status: 200, json: { sent: true } }) : route.continue());
    await page.route('**/auth/trial/complete', (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 200, json: { created: true } });
    });
    await page.getByLabel('Email address').fill('owner@example.test');
    await page.getByRole('button', { name: 'Send my code' }).click();
    await page.getByRole('textbox', { name: 'Verification code' }).fill('12345678');
    await page.getByLabel('Business name, or your own').fill('Harbour Lane Bakery');
    await page.locator('#trial-password').fill('a long enough password');
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByTestId('trial-created')).toBeVisible();
    expect(sent).toMatchObject({ from: 'ad-facebook-c', posts: token });

    // nothing of it is left in the browser
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
    expect(kept).not.toContain(token);
    const rows = await query<{ row: string }>('select row_to_json(p)::text as row from ours_three_posts p', []);
    expect(rows.map(({ row }) => row).join()).not.toContain(token);
  } finally {
    await site.close();
  }
};

test('a visitor gets three posts and takes them into a trial, on a computer', async ({ page }) => {
  await walk(page);
});

test('and on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await walk(page);
});

test('a website that can’t be read is explained, and the form is still there', async ({ page }) => {
  await page.goto('/three-posts');
  await page.getByLabel('Your website').fill('http://127.0.0.1:9/');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Write my three posts' }).click();
  await expect(page.getByTestId('three-posts-problem')).toContainText('couldn’t open that address', { timeout: 60_000 });
  await expect(page.getByLabel('Your website')).toBeVisible();
  await page.goto('/three-posts#' + 'a'.repeat(43));
  await page.reload();
  await expect(page.getByTestId('three-posts-problem')).toContainText('aren’t here any more');
});
