// OURS (2026-12-27): the free posts page, from a visitor's photos or a
// website's address to the posts waiting in a new account
// (ours/docs/three-posts.md). The website is made up and served from this
// machine, and the stand-in writes the posts: no AI is called and nothing is
// paid for. Run against a stack started with OURS_THREE_POSTS=demo,
// OURS_PHOTO_POSTS=true, OURS_PUBLIC_TRIALS=true, DISABLE_REGISTRATION=true,
// OURS_BILLING_MODE=autumn, OURS_SIGNUP_SOURCE=true,
// OURS_FIRST_WEEK_FROM=2026-12-01 and OURS_CRAWLER_ALLOW_PRIVATE=true:
//   E2E_THREE_POSTS=on pnpm exec playwright test three-posts
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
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

const photo = (name: string) => path.join(__dirname, '../../site/public/photos', `${name}.webp`);

const rows = async () =>
  (await query<{ row: string }>('select row_to_json(p)::text as row from ours_three_posts p', [])).map(({ row }) => row).join();

const walkPhotos = async (page: Page) => {
  let photos: string | undefined;
  page.on('request', (request) => {
    if (request.url().endsWith('/ours/three-posts/photos') && request.method() === 'POST') photos = request.headers()['content-type'];
  });
  await page.goto('/three-posts?from=home');
  await expect(page.getByTestId('three-posts-heading')).toContainText('Your photos as posts, free');
  // the way in is on the first screen, also on a small phone
  await expect(page.getByTestId('three-posts-choose')).toBeInViewport({ ratio: 1 });
  await fitsAcross(page);
  await shoot(page, 'photos-1-start');

  // it says what is missing, one thing at a time, and nothing has been sent
  const write = page.getByRole('button', { name: 'Write my posts' });
  const problem = page.getByTestId('three-posts-problem');
  await write.click();
  await expect(problem).toContainText('Add at least one photo');
  await page.getByTestId('three-posts-choose-input').setInputFiles(['sink', 'tools'].map(photo));
  await expect(page.getByTestId('three-posts-photo')).toHaveCount(2);
  await page.getByTestId('three-posts-choose-input').setInputFiles(['kitchen-and-bathroom-showrooms-3', 'sink'].map(photo));
  await expect(page.getByTestId('three-posts-photo')).toHaveCount(3);
  await expect(page.getByText('3 photos at most here')).toBeVisible();
  await page.getByRole('button', { name: 'Remove photo 3' }).click();
  await expect(page.getByTestId('three-posts-photo')).toHaveCount(2);
  await write.click();
  await expect(problem).toContainText('Tell us what your business does');
  await page.getByLabel('What does your business do, and where?').fill('Plumber in Exampletown');
  await write.click();
  await expect(problem).toContainText('Tick the box to say the photos are yours');
  expect(photos).toBeUndefined();
  await fitsAcross(page);
  await shoot(page, 'photos-2-missing');

  await page.getByRole('checkbox').check();
  await write.click();
  await expect(page.getByTestId('three-posts-heading')).toContainText('Two posts from your photos', { timeout: 60_000 });
  expect(photos).toContain('multipart/form-data');
  await expect(page.getByTestId('three-posts-demo')).toBeVisible();
  const posts = page.getByTestId('three-posts-post');
  await expect(posts).toHaveCount(2);
  const shown = () => posts.locator('img').evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth > 0));
  await expect.poll(shown).toEqual([true, true]);
  await fitsAcross(page);
  await shoot(page, 'photos-3-ready');

  // the link in the address brings back the words, and this browser the photos
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy the link' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  const [, token] = page.url().split('#');
  await page.reload();
  await expect.poll(shown).toEqual([true, true]);
  expect(await rows()).toContain('Plumber in Exampletown');
  expect(await rows()).not.toContain(token);

  // in another browser there are only the words, and it says why
  const other = await page.context().browser()!.newContext();
  const elsewhere = await other.newPage();
  await elsewhere.goto(page.url());
  await expect(elsewhere.getByTestId('three-posts-no-photos')).toBeVisible();
  await expect(elsewhere.getByTestId('three-posts-post')).toHaveCount(2);
  await other.close();

  await page.getByTestId('three-posts-trial').click();
  await expect(page.getByTestId('trial-three-posts')).toBeVisible();
  await shoot(page, 'photos-4-sign-up');

  // choosing other photos starts again and forgets these
  await page.goto(`/three-posts#${token}`);
  await page.getByRole('button', { name: 'Try other photos' }).click();
  await expect(page.getByTestId('three-posts-heading')).toContainText('Your photos as posts, free');
  await page.goto(`/three-posts?again#${token}`);
  await expect(page.getByTestId('three-posts-no-photos')).toBeVisible();
};

test('a visitor sees posts from their own photos, on a computer', async ({ page }) => {
  await walkPhotos(page);
});

test('and from their own photos on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await walkPhotos(page);
});

const useWebsite = (page: Page) => page.getByRole('button', { name: 'Use your website instead' }).click();

const walk = async (page: Page) => {
  const site = await startTestSite();
  try {
    await page.goto('/three-posts?from=ad-facebook-c');
    await useWebsite(page);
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
    expect(await rows()).not.toContain(token);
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
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/three-posts');
  await useWebsite(page);
  await page.getByLabel('Your website').fill('http://127.0.0.1:9/');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Write my three posts' }).click();
  await expect(page.getByTestId('three-posts-problem')).toContainText('couldn’t open that address', { timeout: 60_000 });
  await expect(page.getByTestId('three-posts-problem')).toContainText('You can use photos of your work instead');
  // on a phone too: in sight, and read out
  const problem = page.getByTestId('three-posts-problem');
  await expect(problem).toBeInViewport({ ratio: 1 });
  await expect(problem).toBeFocused();
  await expect(page.getByLabel('Your website')).toBeVisible();
  await page.goto('/three-posts#' + 'a'.repeat(43));
  await page.reload();
  await expect(problem).toContainText('aren’t here any more');
  await expect(problem).toBeInViewport({ ratio: 1 });
});

test('when the free posts have run out, the way on is the free trial', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.route('**/ours/three-posts/photos', (route) => route.fulfill({ status: 409, json: { problem: 'full' } }));
  await page.goto('/three-posts?from=ad-chatgpt-b');
  await page.getByTestId('three-posts-choose-input').setInputFiles(photo('sink'));
  await page.getByLabel('What does your business do, and where?').fill('Plumber in Exampletown');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Write my posts' }).click();
  await expect(page.getByTestId('three-posts-problem')).toContainText('given away all the free posts');
  await expect(page.getByTestId('three-posts-problem')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('three-posts-onward')).toContainText('then from £29 a month');
  await fitsAcross(page);
  await shoot(page, 'full');
  // the advert's label goes along, and no posts do
  await expect(page.getByTestId('three-posts-trial')).toHaveAttribute('href', '/auth/trial?from=ad-chatgpt-b');
  await page.getByTestId('three-posts-trial').click();
  await expect(page.getByLabel('Email address')).toBeVisible();
});
