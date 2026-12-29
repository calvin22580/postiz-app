// OURS: "Replies". The owner pastes in a review, gets a reply to change and
// copy, and nothing is posted.
// Needs the stack running with OURS_REPLIES=true, SANDBOX_CHANNEL_ENABLED=true,
// OURS_CRAWLER_ALLOW_PRIVATE=true and no ANTHROPIC_API_KEY (demo writer, no
// AI cost). With OURS_REPLIES off only the "switched off" test runs. See
// ours/README.md.
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

const authOf = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
const isOn = async (page: Page) =>
  (await (await page.request.get(`${BACKEND}/ours/replies/status`, { headers: { auth: await authOf(page) } })).json()).on as boolean;

test('a pasted review gets a reply to change and copy, and nothing is posted', async ({ page, context }) => {
  const site = await startTestSite();
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signUp(page);
    test.skip(!(await isOn(page)), 'OURS_REPLIES is off');

    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Reply Cafe');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);

    // without a profile there is nobody to write as
    await page.goto('/replies');
    await expect(page.getByTestId('replies-profile-first')).toBeVisible();
    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });
    await page.locator('a[href="/replies"]').first().click();
    await expect(page.getByTestId('replies-demo')).toBeVisible();

    // an empty box is explained in plain words
    await page.getByTestId('reply-write').click();
    await expect(page.getByTestId('reply-error')).toContainText('Paste in what they wrote');
    await page.getByTestId('reply-comment').fill('We waited an hour and paid £65 for cold food. Jo');
    await page.getByTestId('reply-stars').selectOption('2');
    await page.getByTestId('reply-write').click();
    const reply = page.getByTestId('reply-text');
    await expect(reply).toHaveValue(/sorry/);
    await expect(page.getByTestId('reply-to')).toContainText('We waited an hour');
    await expect(page.getByTestId('reply-where')).toContainText('Read reviews');
    await page.screenshot({ path: 'test-results/reply.png', fullPage: true });

    // the owner's own change is what gets copied, and it isn't lost by trying another
    await reply.fill('Hi Jo, sorry about the wait. Please ask for Sam next time.');
    await page.getByTestId('reply-copy').click();
    await expect(page.getByTestId('reply-copy')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Hi Jo, sorry about the wait. Please ask for Sam next time.');
    await page.getByTestId('reply-another').click();
    await expect(page.getByTestId('reply-result')).toContainText('2 of 2');
    await page.getByTestId('reply-previous').click();
    await expect(reply).toHaveValue('Hi Jo, sorry about the wait. Please ask for Sam next time.');

    // a different one starts clean, and says what we could not answer
    await page.getByTestId('reply-clear').click();
    await expect(page.getByTestId('reply-result')).toHaveCount(0);
    await expect(page.getByTestId('reply-comment')).toHaveValue('');
    await page.getByTestId('reply-place-facebook').check({ force: true });
    await expect(page.getByTestId('reply-stars')).toHaveCount(0);
    await page.getByTestId('reply-comment').fill('Looks lovely. Are you open on Sundays?');
    await page.getByTestId('reply-write').click();
    await expect(page.getByTestId('reply-missing')).toContainText('Are you open on Sundays?');
    await expect(page.getByTestId('reply-where')).toContainText('as your Page');

    // called spam, and the owner's own words are still there to go back to
    await reply.fill('Thanks! We are open until four.');
    await page.route('**/ours/replies', async (route) =>
      route.request().method() === 'POST' ? route.fulfill({ json: { reply: '', missing: [], cares: ['spam'] } }) : route.continue()
    );
    await page.getByTestId('reply-another').click();
    await expect(page.getByTestId('reply-care-spam')).toBeVisible();
    await expect(reply).toHaveCount(0);
    await page.getByTestId('reply-previous').click();
    await expect(reply).toHaveValue('Thanks! We are open until four.');
    await page.unroute('**/ours/replies');
    await page.getByTestId('reply-next').click();
    await page.getByTestId('reply-not-spam').click();
    await expect(page.getByTestId('reply-result')).toContainText('3 of 3');
    await expect(reply).toBeVisible();

    // on a phone
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/reply-phone.png', fullPage: true });

    // nothing was scheduled or sent, and a reload starts empty
    const { organizationId } = await (await page.request.get(`${BACKEND}/ours/replies`, { headers: { auth: await authOf(page) } })).json();
    const [{ n }] = await query<{ n: string }>('select count(*) n from "Post" where "organizationId" = $1', [organizationId]);
    expect(Number(n)).toBe(0);
    await page.reload();
    await expect(page.getByTestId('reply-comment')).toHaveValue('');
  } finally {
    await site.close();
  }
});

test('it is out of sight while switched off', async ({ page }) => {
  await signUp(page);
  test.skip(await isOn(page), 'OURS_REPLIES is on');
  const headers = { auth: await authOf(page), 'content-type': 'application/json' };
  expect((await page.request.get(`${BACKEND}/ours/replies`, { headers })).status()).toBe(404);
  await expect(page.locator('a[href="/replies"]')).toHaveCount(0);
  await page.goto('/replies');
  await expect(page.getByTestId('campaigns-off')).toBeVisible();
});
