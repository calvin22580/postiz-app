// OURS: "Promote something". The owner tells us about one offer and gets
// dated posts to approve, a Google advert, a Facebook and Instagram advert,
// an email and words for the website and the window, each with the offer's
// last day and conditions. Only the approved posts are scheduled.
// Needs the stack running with OURS_CAMPAIGNS=true,
// SANDBOX_CHANNEL_ENABLED=true, OURS_CRAWLER_ALLOW_PRIVATE=true and no
// ANTHROPIC_API_KEY (demo writer, no AI cost). With OURS_CAMPAIGNS off only
// the "switched off" test runs. See ours/README.md.
import { randomUUID } from 'node:crypto';
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

const authOf = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
const isOn = async (page: Page) =>
  (await (await page.request.get(`${BACKEND}/ours/campaigns/status`, { headers: { auth: await authOf(page) } })).json()).on as boolean;
// a calendar date a number of days from now, as a date field takes it
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
};
const inWords = (date: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).formatToParts(new Date(`${date}T12:00:00Z`));
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('weekday')} ${get('day')} ${get('month')}`;
};

test('one offer becomes posts, adverts, an email and a sign, and only approved posts are scheduled', async ({ page, context }) => {
  const site = await startTestSite();
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signUp(page);
    test.skip(!(await isOn(page)), 'OURS_CAMPAIGNS is off');

    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Campaign Cafe');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);

    // without a profile there is nobody to write as
    await page.goto('/promote');
    await expect(page.getByTestId('campaigns-profile-first')).toBeVisible();
    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });

    await page.locator('a[href="/promote"]').first().click();
    await expect(page.getByTestId('campaign-form')).toBeVisible();
    await expect(page.getByTestId('campaigns-demo')).toContainText('fixed templates');
    await page.screenshot({ path: 'test-results/campaign-start.png', fullPage: true });

    // an offer without a last day is turned away in plain words, and nothing typed is lost
    const [starts, ends] = [inDays(3), inDays(20)];
    await page.getByTestId('campaign-kind-offer').check({ force: true });
    await page.getByTestId('campaign-headline').fill('Afternoon tea for two for £18');
    await page.getByTestId('campaign-details').fill('Two scones each, a pot of tea and a slice of cake.');
    await page.getByTestId('campaign-startsOn').fill(starts);
    await page.getByTestId('campaign-price').fill('18');
    await page.getByTestId('campaign-usualPrice').fill('24');
    await page.getByTestId('campaign-usual-real').check();
    await page.getByTestId('campaign-conditions').fill('Weekdays only');
    await page.getByTestId('campaign-link').fill('harbourlane.example.com/tea');
    await page.getByTestId('campaign-write').click();
    await expect(page.getByTestId('campaign-error')).toContainText('has to say when it ends');
    await expect(page.getByTestId('campaign-headline')).toHaveValue('Afternoon tea for two for £18');
    await page.getByTestId('campaign-endsOn').fill(ends);
    await page.screenshot({ path: 'test-results/campaign-form.png', fullPage: true });
    await page.getByTestId('campaign-write').click();

    await page.waitForURL(/\/promote\/[0-9a-f-]+$/);
    await expect(page.getByTestId('campaign-posts')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('campaign-heading')).toHaveText('Afternoon tea for two for £18');
    await expect(page.getByTestId('campaign-about')).toContainText('£18 (usually £24) · Weekdays only');

    // every post carries the last day and the conditions, whoever wrote the rest
    const print = `Offer ends ${inWords(ends)}. Weekdays only.`;
    const cards = page.getByTestId('caption-card');
    const total = await cards.count();
    expect(total).toBeGreaterThan(0);
    for (const text of await page.getByTestId('caption-text').allTextContents()) {
      expect(text).toContain(print);
    }
    // the picture shows the offer with its last day, never without
    await expect(page.getByTestId('caption-graphic').first().locator('img').first()).toBeVisible();
    await page.screenshot({ path: 'test-results/campaign-posts.png' });
    const open = async (tab: string) => {
      await page.getByTestId(`campaign-tab-${tab}`).click();
      const piece = page.getByTestId(`campaign-${tab}`);
      await piece.locator('details').evaluateAll((all) => all.forEach((d) => d.setAttribute('open', '')));
      await page.screenshot({ path: `test-results/campaign-${tab}.png`, fullPage: true });
      return piece;
    };
    await open('google');
    await expect(page.getByTestId('campaign-google')).toContainText('Pin this one to Description position 1');
    await expect(page.getByTestId('campaign-google')).toContainText(print);
    await expect(await open('meta')).toContainText('harbourlane.example.com/tea?utm_source=facebook');
    await expect(await open('website')).toContainText(print);
    await expect(await open('email')).toContainText(print);
    // with "What this brought you" on, the email's link counts its clicks
    if ((await (await page.request.get(`${BACKEND}/ours/brought/status`, { headers: { auth: await authOf(page) } })).json()).on) {
      await expect(page.getByTestId('campaign-email')).toContainText('/go/');
    }
    await page.getByTestId('campaign-copy-email-subject').click();
    await expect(page.getByTestId('campaign-copy-email-subject')).toContainText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Afternoon tea for two for £18');
    await page.getByTestId('campaign-tab-posts').click();

    // a campaign's post can be edited, not written again from the profile alone
    await expect(page.getByTestId('caption-rewrite')).toHaveCount(0);
    await cards.first().getByTestId('caption-edit').click();
    const editor = cards.first().getByTestId('caption-edit-text');
    await editor.fill(`${await editor.inputValue()}\n\nBook a table by the window.`);
    await cards.first().getByTestId('caption-edit-save').click();
    await expect(cards.first().getByTestId('caption-text')).toContainText('Book a table by the window.');

    // nothing is scheduled until the owner says yes
    const [{ organizationId }] = await query<{ organizationId: string }>(
      'select "organizationId" from ours_campaign where id = $1', [page.url().split('/').pop()]
    );
    const scheduled = async () =>
      Number((await query<{ n: string }>('select count(*) n from "Post" where "organizationId" = $1', [organizationId]))[0].n);
    expect(await scheduled()).toBe(0);
    await cards.first().getByTestId('caption-approve').click();
    await expect(cards.first()).toHaveAttribute('data-status', 'APPROVED');
    expect(await scheduled()).toBe(1);
    await page.getByTestId('captions-approve-all').click();
    await page.getByTestId('captions-approve-all-yes').click();
    await expect(page.getByTestId('captions-approve-all-result')).toContainText(`Approved and scheduled ${total - 1}`, { timeout: 90_000 });
    expect(await scheduled()).toBe(total);

    // the list, and how it looks on a phone
    await page.getByRole('link', { name: 'All campaigns' }).click();
    await expect(page.getByTestId('campaigns-list')).toContainText('Afternoon tea for two for £18');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/campaign-phone-list.png', fullPage: true });
    await page.getByTestId('campaigns-list').getByRole('link').first().click();
    await expect(page.getByTestId('campaign-posts')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/campaign-phone.png' });
    await page.getByTestId('campaign-tab-google').click();
    await page.screenshot({ path: 'test-results/campaign-phone-google.png', fullPage: true });
  } finally {
    await site.close();
  }
});

test('nobody else can open a campaign, and it is out of sight while switched off', async ({ page }) => {
  await signUp(page);
  const headers = { auth: await authOf(page), 'content-type': 'application/json' };
  const on = await isOn(page);
  expect((await page.request.get(`${BACKEND}/ours/campaigns/00000000-0000-4000-8000-000000000000`, { headers })).status()).toBe(404);
  // another business's, whether or not another test made one
  const other = randomUUID();
  await query(
    `insert into ours_campaign (id, "organizationId", brief, timezone, "updatedAt") values ($1, 'somebody-else', '{}', 'Europe/London', now())`, [other]
  );
  expect((await page.request.get(`${BACKEND}/ours/campaigns/${other}`, { headers })).status()).toBe(404);
  await query('delete from ours_campaign where id = $1', [other]);
  if (!on) {
    expect((await page.request.get(`${BACKEND}/ours/campaigns`, { headers })).status()).toBe(404);
    await expect(page.locator('a[href="/promote"]')).toHaveCount(0);
    await page.goto('/promote');
    await expect(page.getByTestId('campaigns-off')).toBeVisible();
  }
});
