// OURS (2026-12-27): a hands-off month on the £29 plan, onto the business's
// own Facebook Page, on a computer and a phone. A closure the owner adds under
// "What we've learned" takes the post it makes wrong off the calendar, and
// taking it back says so. In a free trial the screen says what a month is, or,
// with OURS_MONTH_IN_TRIAL=true, the whole month is approved and its later
// weeks go on the calendar by themselves once the trial has been paid for.
// The subscription and the Page are rows added to the local database, because
// Autumn and Facebook can't be reached from a test: nothing is published.
// Run against a stack started with OURS_MONTH=true, OURS_BILLING_MODE=autumn,
// OURS_REAL_CHANNEL_POSTS=true, OURS_BUSINESS_LEARNING=true,
// OURS_LEARNING_FIRST_READ=true, OURS_PHOTO_EDITS=true, ffmpeg installed and no ANTHROPIC_API_KEY:
//   E2E_MONTH_STANDARD=on pnpm exec playwright test month-standard
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, setUkDates, signUp } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const PHONE = { width: 390, height: 844 };
const PHOTO = join(__dirname, '../../site/public/photos/mugs.webp');

test.beforeEach(() => {
  test.skip(process.env.E2E_MONTH_STANDARD !== 'on', 'needs a stack started for the £29 plan (set E2E_MONTH_STANDARD=on)');
});

// Pictures of each step, only when a folder for them is given.
const shoot = async (page: Page, name: string) => {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${folder}/month-standard-${name}-${page.viewportSize()!.width < 700 ? 'phone' : 'desktop'}.png`, fullPage: true });
};

// A business on Standard, paying or in its free trial, with a Facebook Page.
const standardCustomer = async (page: Page, status: 'active' | 'trialing') => {
  const email = await signUp(page, /\/plan/);
  const [{ id: orgId }] = await query<{ id: string }>(
    `select o."organizationId" as id from "UserOrganization" o join "User" u on u.id = o."userId" where u.email = $1`, [email]
  );
  await query(
    `insert into ours_autumn_customer (id, "organizationId", state, status, "planId", "trialEndsAt", "periodEnd", "nextAttemptAt", "updatedAt")
     values ($1, $2, 'ready', $3, 'standard', $4, $5, $5, now() at time zone 'utc')
     on conflict ("organizationId") do update set state = 'ready', status = excluded.status, "planId" = 'standard',
       "trialEndsAt" = excluded."trialEndsAt", "periodEnd" = excluded."periodEnd", "nextAttemptAt" = excluded."nextAttemptAt"`,
    [randomUUID(), orgId, status, status === 'trialing' ? new Date(Date.now() + 5 * DAY) : null, new Date(Date.now() + 25 * DAY)]
  );
  await query(
    `insert into "Integration" (id, "internalId", "organizationId", name, "providerIdentifier", type, token, "refreshToken", profile, picture, "inBetweenSteps", "refreshNeeded", "postingTimes", "updatedAt")
     values ($1, $2, $3, 'Kiln Lane Mugs', 'facebook', 'social', 'none', 'none', 'none', '', false, false, '[{"time":560}]', now())`,
    [randomUUID(), String(Date.now()), orgId]
  );
  await setUkDates(page, { enabled: false });
  return orgId;
};

for (const size of ['computer', 'phone']) {
  test(`a paying customer gets a month onto their own Page, on a ${size}`, async ({ page }) => {
    if (size === 'phone') await page.setViewportSize(PHONE);
    const orgId = await standardCustomer(page, 'active');
    const headers = { auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value };
    const posts = async () => {
      const { month } = await (await page.request.get(`${BACKEND}/ours/month`, { headers })).json();
      return month.ideas.flatMap((i: any) => i.posts);
    };

    await page.goto('/business-profile');
    await page.getByLabel('Business name').fill('Kiln Lane Mugs');
    await page.getByLabel('One thing you do or sell').fill('Handmade mugs');
    await page.getByRole('button', { name: 'Save my details' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible();

    // nothing on the screen offers what the plan refuses
    await page.goto('/month');
    const write = page.getByRole('button', { name: 'Write my month' });
    await expect(write).toBeVisible();
    await expect(page.locator('main, body').first()).not.toContainText(/touch-ups? used|free trial/i, { useInnerText: true });
    await shoot(page, '1-start');
    await write.click();
    await expect(page.getByTestId('month-summary')).toBeVisible({ timeout: 90_000 });
    await shoot(page, '2-written');
    // The Help button in the corner, there when support is switched on, never lies over the button that approves.
    const approve = page.getByTestId('month-bar').getByRole('button', { name: /^Approve/ });
    await approve.click({ trial: true });
    const button = page.locator('#ours-support-button');
    const help = (await button.count()) ? await button.boundingBox() : null;
    const bar = await page.getByTestId('month-bar').boundingBox();
    if (help) expect(bar!.y + bar!.height <= help.y || bar!.x + bar!.width <= help.x).toBe(true);

    await approve.click();
    await page.getByTestId('captions-approve-all-yes').click();
    await expect(page.getByTestId('captions-approve-all-result')).toBeVisible({ timeout: 180_000 });
    const approved = (await posts()).filter((p: any) => p.status === 'APPROVED');
    expect(approved.length).toBeGreaterThan(1);
    const queued = await query<{ provider: string }>(
      `select i."providerIdentifier" as provider from "Post" p join "Integration" i on i.id = p."integrationId" where p."organizationId" = $1 and p.state = 'QUEUE'`, [orgId]
    );
    expect(queued.map((q) => q.provider)).toEqual(approved.map(() => 'facebook'));

    // closed on the day of one of them, told on another screen
    const out = new Date(approved[1].calendar.publishDate);
    const day = out.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Europe/London' });
    const date = out.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    await page.goto('/learned');
    await expect(page.getByTestId('learning-intro')).toContainText('1 website read left');
    const add = page.getByTestId('learning-add');
    await add.getByLabel('What it’s about').selectOption('closed');
    await add.getByLabel('Something about your business').fill(`Closed on ${day} for a kiln repair`);
    await add.getByLabel('First day').fill(date);
    await add.getByLabel('Last day').fill(date);
    await add.getByRole('button', { name: 'Add' }).click();
    const notice = page.getByTestId('learning-month');
    await expect(notice).toContainText('go out until you’ve had a look', { timeout: 60_000 });
    await shoot(page, '3-closed');
    const off = (await posts()).filter((p: any) => p.calendar?.state === 'DRAFT').length;
    expect(off).toBeGreaterThan(0);
    await notice.getByRole('link', { name: 'Look at your month' }).click();
    await expect(page.getByTestId('month-bar')).toContainText(new RegExp(`${off} ideas? off your calendar`));
    await shoot(page, '4-off-the-calendar');

    // not closed after all: the post stays off, and the screen says so
    await page.goto('/learned');
    await page.getByRole('button', { name: 'Show it' }).click();
    await page.getByRole('button', { name: 'Stop using it' }).click();
    await expect(notice).toContainText('If that has changed, you can put', { timeout: 60_000 });
    await shoot(page, '5-open-after-all');
    expect((await posts()).filter((p: any) => p.calendar?.state === 'DRAFT')).toHaveLength(off);
  });
}

// Whether a free trial gets a month is a setting of the stack.
const trialsGetOne = async (page: Page) => {
  const headers = { auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value };
  return !(await (await page.request.get(`${BACKEND}/ours/month`, { headers })).json()).afterTrial;
};

for (const size of ['computer', 'phone']) {
  test(`a month approved in a free trial goes on the calendar once it is paid for, on a ${size}`, async ({ page }) => {
    test.setTimeout(12 * 60_000);
    if (size === 'phone') await page.setViewportSize(PHONE);
    const orgId = await standardCustomer(page, 'trialing');
    test.skip(!(await trialsGetOne(page)), 'trials get no month (OURS_MONTH_IN_TRIAL)');
    const queued = async () => (await query<{ day: string }>(
      `select to_char("publishDate", 'YYYY-MM-DD') as day from "Post" where "organizationId" = $1 and state = 'QUEUE' order by 1`, [orgId]
    )).map((p) => p.day);

    await page.goto('/business-profile');
    await page.getByLabel('Business name').fill('Kiln Lane Mugs');
    await page.getByLabel('One thing you do or sell').fill('Handmade mugs');
    await page.getByRole('button', { name: 'Save my details' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible();
    await page.goto('/month');
    await page.getByRole('button', { name: 'Write my month' }).click();
    await expect(page.getByTestId('month-trial')).toBeVisible({ timeout: 90_000 });
    await shoot(page, '7-trial-written');
    const bar = page.getByTestId('month-bar');
    await bar.getByRole('button', { name: /^Approve/ }).click();
    await shoot(page, '8-trial-confirm');
    await page.getByTestId('captions-approve-all-yes').click();
    await expect(page.getByTestId('captions-approve-all-result')).toBeVisible({ timeout: 180_000 });
    await expect(bar).toContainText('That’s your month');
    await shoot(page, '9-trial-approved');
    const inTrial = await queued();
    const ahead = await page.getByTestId('month-idea-ahead').count();
    expect(inTrial.length).toBeGreaterThan(0);
    expect(ahead).toBeGreaterThan(1);

    // the first payment went through, long enough ago to be sure of it, and the plan was read since
    await query(
      `update ours_autumn_customer set status = 'active', "trialEndsAt" = now() at time zone 'utc' - interval '3 hours', "syncedAt" = now() at time zone 'utc' where "organizationId" = $1`, [orgId]
    );
    await expect.poll(async () => (await queued()).length, { timeout: 7 * 60_000, intervals: [5_000] }).toBe(inTrial.length + ahead);
    await expect.poll(async () => (await query<{ content: string }>(
      `select content from "Notifications" where "organizationId" = $1 order by "createdAt" desc`, [orgId]
    )).map((n) => n.content).join(' '), { timeout: 30_000 }).toContain(`the ${ahead} posts you’d already approved are on your calendar`);
    await page.reload();
    await expect(bar).toContainText('That’s your month');
    await expect(page.getByTestId('month-idea-ahead')).toHaveCount(0);
    await expect(page.getByTestId('month-trial')).toHaveCount(0);
    await shoot(page, '10-paid');
  });
}

// One of the owner's own photos, added on the post it is for.
for (const size of ['computer', 'phone']) {
  test(`an owner puts their own photo on a post in their month, on a ${size}`, async ({ page }) => {
    if (size === 'phone') await page.setViewportSize(PHONE);
    const orgId = await standardCustomer(page, 'active');
    const headers = { auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value };
    const api = async (path: string) => (await page.request.get(`${BACKEND}${path}`, { headers })).json();
    test.skip(!(await api('/ours/photos')).on, 'photos are off (OURS_PHOTO_EDITS)');
    await page.goto('/business-profile');
    await page.getByLabel('Business name').fill('Kiln Lane Mugs');
    await page.getByLabel('One thing you do or sell').fill('Handmade mugs');
    await page.getByRole('button', { name: 'Save my details' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible();
    await page.goto('/month');
    await page.getByRole('button', { name: 'Write my month' }).click();
    await expect(page.getByTestId('month-summary')).toBeVisible({ timeout: 90_000 });

    // instead of a video, which then has nothing to play
    const ideas = async () => (await api('/ours/month')).month.ideas.filter((i: any) => i.posts.length);
    const [film] = (await ideas()).filter((i: any) => i.format === 'video');
    const card = page.locator(`[data-idea="${film.id}"]`);
    const button = card.getByTestId('month-idea-photo');
    await expect(button).toHaveText('Use your own photo');
    await button.click();
    const picker = card.getByTestId('month-photo-picker');
    await picker.getByTestId('photo-own-checkbox').check();
    await shoot(page, '11-photo-picker');
    await picker.getByTestId('photo-input').setInputFiles(PHOTO);
    await expect(button).toHaveText('Close your photos');
    await expect(picker.getByTestId('month-photo-clear')).toHaveText('Go back to our video', { timeout: 30_000 });
    await expect(picker.locator('[data-testid=month-photo-option][aria-pressed=true]')).toHaveCount(1);
    await expect(card.getByRole('button', { name: /^Play/ })).toHaveCount(0);
    await button.click();
    await expect(button).toHaveText('Change the photo');
    await shoot(page, '12-own-photo');

    // off another one again, now that there is a photo to pick
    const other = (await ideas()).find((i: any) => i.format === 'picture');
    const second = page.locator(`[data-idea="${other.id}"]`);
    await second.getByTestId('month-idea-photo').click();
    await second.getByTestId('month-photo-option').click();
    await second.getByTestId('month-photo-clear').click();
    await expect(second.getByTestId('month-photo-clear')).toHaveCount(0);

    await page.getByTestId('month-bar').getByRole('button', { name: /^Approve/ }).click();
    await page.getByTestId('captions-approve-all-yes').click();
    await expect(page.getByTestId('captions-approve-all-result')).toBeVisible({ timeout: 180_000 });
    const after = await ideas();
    const pathOf = (id: string) => after.find((i: any) => i.id === id).posts[0].graphic;
    expect(pathOf(film.id)).toMatchObject({ choice: 'photo', path: expect.stringMatching(/\.jpe?g$/) });
    expect(pathOf(other.id)).toMatchObject({ photo: null, path: expect.stringMatching(/\.png$/) });
    const [sent] = await query<{ image: string }>(
      `select p.image from "Post" p join ours_caption_draft d on d."postId" = p.id where p."organizationId" = $1 and d."monthIdea" = $2`, [orgId, film.id]
    );
    expect(sent.image).toContain(pathOf(film.id).path);
    await shoot(page, '13-own-photo-approved');
  });
}

test('a free trial says what a month is, and doesn’t write one', async ({ page }) => {
  await standardCustomer(page, 'trialing');
  test.skip(await trialsGetOne(page), 'trials get a month too (OURS_MONTH_IN_TRIAL)');
  await page.goto('/month');
  await expect(page.getByTestId('month-after-trial')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Write my month' })).toHaveCount(0);
  await shoot(page, '6-trial');
});
