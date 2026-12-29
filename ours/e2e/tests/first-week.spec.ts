// OURS (2026-12-22): the guided first week, from a new account to a full week
// of posts (ours/docs/guided-first-week.md). The free trial, the channel and
// the sign-up record are rows added to the local database, because Autumn and
// the real platforms can't be reached from a test. The channel is a Sandbox
// one, so the post really goes through the scheduler and is never published
// anywhere. Run against a stack started with OURS_BILLING_MODE=autumn,
// OURS_FIRST_WEEK_FROM=2026-12-01, OURS_FIRST_WEEK_QUESTIONS=true,
// OURS_FIRST_WEEK_REMINDERS=ses and SANDBOX_CHANNEL_ENABLED=true:
//   E2E_FIRST_WEEK=on pnpm exec playwright test first-week
import { expect, Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { query, signUp } from './helpers';

const DAY = 24 * 60 * 60 * 1000;

test.beforeEach(async ({ page }) => {
  test.skip(
    process.env.E2E_FIRST_WEEK !== 'on',
    'needs a stack started with OURS_FIRST_WEEK_FROM and OURS_BILLING_MODE=autumn (set E2E_FIRST_WEEK=on)'
  );
  // the developer badges of a local stack sit on top of the buttons they cover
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
  await page.screenshot({ path: `${folder}/${name}-${width < 700 ? 'phone' : 'desktop'}.png` });
};

const organisationOf = async (email: string) => {
  const [row] = await query<{ id: string }>(
    `select o."organizationId" as id from "UserOrganization" o join "User" u on u.id = o."userId" where u.email = $1`, [email]
  );
  return row.id;
};

// What the public sign-up writes for a new workspace, before any trial.
const publicSignUp = async (orgId: string) => {
  await query(
    `insert into ours_usage_counter (id, "organizationId", period, metric, used, "createdAt", "updatedAt")
     values ($1, $2, 'lifetime', 'publicTrialSignups', 1, now() at time zone 'utc', now() at time zone 'utc')`,
    [randomUUID(), orgId]
  );
  await query(
    `insert into ours_autumn_customer (id, "organizationId", state, status, "nextAttemptAt", "updatedAt")
     values ($1, $2, 'ready', 'none', $3, now() at time zone 'utc')
     on conflict ("organizationId") do update set state = 'ready', status = 'none', "nextAttemptAt" = excluded."nextAttemptAt"`,
    [randomUUID(), orgId, new Date(Date.now() + 365 * DAY)]
  );
};

// The trial as Autumn reports it, `days` into its 7.
const startTrial = (orgId: string, days = 0) => {
  const ends = new Date(Date.now() + (7 - days) * DAY);
  return query(
    `update ours_autumn_customer set "planId" = 'standard', status = 'trialing', "trialEndsAt" = $2, "periodEnd" = $2
     where "organizationId" = $1`, [orgId, ends]
  );
};

const connectSandbox = async (orgId: string, fields: { name?: string; inBetweenSteps?: boolean; refreshNeeded?: boolean } = {}) => {
  const id = randomUUID();
  await query(
    `insert into "Integration" (id, "internalId", "organizationId", name, "providerIdentifier", type, token, "refreshToken", profile, picture, "inBetweenSteps", "refreshNeeded", "postingTimes", "updatedAt")
     values ($1, $1, $2, $5, 'sandbox', 'social', 'sandbox', 'sandbox', 'sandbox', '', $3, $4, '[{"time":560},{"time":850},{"time":1140}]', now())`,
    [id, orgId, !!fields.inBetweenSteps, !!fields.refreshNeeded, fields.name || 'Test Page (sandbox)']
  );
  return id;
};

const step = (page: Page, number: number) => page.getByTestId(`first-week-step-${number}`);
const isDone = (page: Page, number: number) => expect(step(page, number)).toHaveAttribute('data-done', 'true');

const walk = async (page: Page) => {
  const orgId = await organisationOf(await signUp(page, /\/plan/));

  // an ordinary workspace has no first week
  await page.goto('/first-week');
  await page.waitForURL(/\/launches/);
  await expect(page.getByTestId('first-week-prompt')).toHaveCount(0);

  await publicSignUp(orgId);
  await page.goto('/first-week');
  await expect(page.getByTestId('first-week-count')).toHaveText('0 of 5 done');
  await expect(step(page, 1).getByRole('link', { name: 'Open Plan and usage' })).toHaveAttribute('href', '/plan');
  await shoot(page, '1-trial');

  // back from checkout: here, not the welcome pop-up
  await startTrial(orgId);
  await page.goto('/launches?onboarding=true');
  await page.waitForURL(/\/first-week/);
  await isDone(page, 1);
  await expect(step(page, 2).getByRole('button', { name: 'Facebook Page' })).toBeVisible();
  await step(page, 2).getByRole('button', { name: 'Instagram', exact: true }).click();
  await expect(page.getByTestId('first-week-needs')).toContainText('A photo or video for every post');
  await expect(step(page, 2).getByRole('button', { name: 'Connect Instagram' })).toBeVisible();
  await shoot(page, '2-channel');

  await page.getByRole('button', { name: 'Yes, remind me' }).click();
  await expect(page.getByTestId('first-week-reminders-on')).toBeVisible();
  const [consent] = await query(
    `select reminders, "remindersWording" from ours_first_week where "organizationId" = $1`, [orgId]
  );
  expect(consent.reminders).toBe(true);
  expect(consent.remindersWording).toContain('Three at most');

  // a sign-in without choosing a Page is not a connected channel
  const channelId = await connectSandbox(orgId, { inBetweenSteps: true });
  await page.goto('/first-week');
  await expect(page.getByTestId('first-week-unfinished')).toBeVisible();
  await expect(step(page, 2)).toHaveAttribute('data-done', 'false');
  await query(`update "Integration" set "inBetweenSteps" = false where id = $1`, [channelId]);

  await connectSandbox(orgId, { name: 'Second Page (sandbox)' });
  await page.goto('/first-week?added=sandbox');
  await expect(page.getByTestId('first-week-connected')).toBeVisible();
  await expect(page).toHaveURL(/\/first-week$/);
  await isDone(page, 2);
  await expect(page.getByTestId('first-week-goes-to')).toContainText('Test Page (sandbox), Second Page (sandbox)');

  // a post for their line of work: its gaps are filled in where they stand
  await page.getByTestId('first-week-trade').selectOption({ label: 'Pubs' });
  await step(page, 3).getByRole('group', { name: 'Choose a starter post' }).getByRole('button').first().click();
  await expect(page.locator('#starter')).toBeFocused();
  await page.getByRole('button', { name: 'Open in the editor' }).click();
  await expect(page.getByTestId('starter-fill-in').getByRole('textbox').first()).toBeFocused();
  await expect(page.getByRole('alert').filter({ hasText: 'your words' })).toBeVisible();
  await shoot(page, '3-trade');
  await page.getByTestId('first-week-trade').selectOption('');

  // OURS (2026-12-27): someone who came from the free "three posts" page finds
  // them here, and the editor opens with the words (ours/docs/three-posts.md)
  const text = 'Fresh sourdough every morning.\n\nCome and say hello to Jo & <b>Sam</b>.';
  await query(
    `insert into ours_three_posts (id, "tokenHash", "organizationId", website, state, "businessName", posts)
     values ($1, $1, $2, 'https://cafe.example/', 'READY', 'E2E Test Cafe', $3)`,
    [randomUUID(), orgId, JSON.stringify([{ date: '2027-01-04', text, from: [] }])]
  );
  await page.goto('/first-week');
  await expect(page.getByTestId('first-week-three-posts-waiting')).toBeVisible();
  await expect(page.getByTestId('first-week-three-posts')).toContainText('Written for Monday 04/01/2027');
  await shoot(page, '2b-free-posts');
  await page.getByRole('button', { name: /Open in the editor.*post 1/ }).click();
  await expect(page.locator('.ProseMirror').first()).toContainText('Come and say hello to Jo & <b>Sam</b>.');
  await query('delete from ours_three_posts where "organizationId" = $1', [orgId]);

  // and someone who came with photos finds them too, from their own browser
  const preview = randomUUID();
  await query(
    `insert into ours_three_posts (id, "tokenHash", "organizationId", about, state, posts)
     values ($1, $1, $2, 'Plumber in Exampletown', 'READY', $3)`,
    [preview, orgId, JSON.stringify([
      { date: '2027-01-04', text: 'New tap in, and no drips.', from: [], photos: [2] },
      { date: '2027-01-05', text: 'All hands on deck.', from: [], photos: [1], ask: 'A face can be seen. Only post this if they’re happy with it.' },
    ])]
  );
  await page.goto('/first-week');
  await expect(page.getByTestId('first-week-no-photos')).toBeVisible();
  await page.evaluate(async (id) => {
    const photos = await Promise.all(['teal', 'navy'].map((colour) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 400 });
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 600, 400);
      return new Promise((done) => canvas.toBlob(done, 'image/jpeg'));
    }));
    await new Promise<void>((done, failed) => {
      const asked = indexedDB.open('ours-three-posts', 1);
      asked.onerror = () => failed(asked.error);
      asked.onsuccess = () => {
        const change = asked.result.transaction('photos', 'readwrite');
        change.objectStore('photos').put({ id, photos, at: Date.now() });
        change.oncomplete = () => { asked.result.close(); done(); };
      };
    });
  }, preview);
  await page.reload();
  const free = page.getByTestId('first-week-three-posts');
  await expect(free.getByRole('img')).toHaveCount(2);
  await expect(free).toContainText('A face can be seen');
  await shoot(page, '2c-free-posts-photos');
  await page.getByRole('button', { name: /Open in the editor.*post 1/ }).click();
  await expect(page.locator('.ProseMirror').first()).toContainText('New tap in, and no drips.');
  await shoot(page, '2d-free-post-editor');
  const media = await query<{ path: string }>('select path from "Media" where "organizationId" = $1', [orgId]);
  expect(media).toHaveLength(1);
  await expect(page.locator(`img[src*="${media[0].path.split('/').pop()}"]`).first()).toBeVisible();
  await query('delete from ours_three_posts where "organizationId" = $1', [orgId]);
  await page.goto('/first-week');

  // the starter: gaps first, then the owner's own words in the usual editor
  await step(page, 3).getByRole('button', { name: /Say hello/ }).click();
  // the page moves to the form just after the press
  await expect(page.locator('#starter')).toBeFocused();
  await expect(page.getByLabel('Your business name')).toHaveValue('E2E Test Cafe');
  await page.getByRole('button', { name: 'Open in the editor' }).click();
  await expect(page.getByLabel(/Finish the sentence/)).toBeFocused();
  await page.getByLabel(/Finish the sentence/).fill('serve coffee & cake');
  await page.getByLabel('Where you are').fill('Ely.');
  await expect(page.getByTestId('starter-preview')).toContainText('We serve coffee & cake in Ely.');
  await shoot(page, '3-starter');
  await page.getByRole('button', { name: 'Open in the editor' }).click();
  await expect(page.locator('.ProseMirror').first()).toContainText('We serve coffee & cake in Ely.');
  await shoot(page, '4-editor');
  // a phone keeps Schedule under Post
  const post = page.getByRole('button', { name: 'Post', exact: true });
  if (page.viewportSize()!.width < 700) await post.click();
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await isDone(page, 3);
  await expect(page.getByTestId('first-week-post-waiting')).toContainText('goes to Test Page (sandbox) and Second Page (sandbox) on');
  // the page has moved on with them
  await expect(step(page, 4).getByRole('heading')).toBeFocused();
  await expect(step(page, 4)).toBeInViewport();
  await expect(step(page, 5)).toContainText('1 of 3 days have a post');
  await shoot(page, '5-waiting');
  return orgId;
};

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`a new owner gets from sign-up to a scheduled post on a ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const orgId = await walk(page);

    // the footer line leads back here from any other screen
    await page.goto('/launches');
    await expect(page.getByTestId('first-week-prompt')).toContainText('3 of 5 done');
    await shoot(page, '6-calendar');
    await page.getByTestId('first-week-prompt').click();
    await page.waitForURL(/\/first-week/);

    // a post that failed says so, with somewhere to look
    await query(
      `update "Post" set state = 'ERROR', "publishDate" = now() at time zone 'utc' where "organizationId" = $1`, [orgId]
    );
    await page.goto('/first-week');
    await expect(page.getByTestId('first-week-post-failed')).toContainText('didn’t go out');
    await shoot(page, '7-failed');
    // the reason is inside the post, as the help page says
    await page.getByRole('link', { name: 'open it in your calendar' }).click();
    await page.getByRole('button', { name: /Failed:/ }).first().click();
    await expect(page.getByTestId('failed-post-notice')).toContainText('Failed:');
    await shoot(page, '7a-reason');

    // out, and three days planned: done
    await query(
      `update "Post" set state = 'PUBLISHED', "publishedAt" = now(), "releaseURL" = 'https://example.test/post' where "organizationId" = $1`, [orgId]
    );
    await page.goto('/first-week');
    await expect(page.getByTestId('first-week-post-out')).toContainText('Your first post is on Test Page (sandbox)');
    await expect(page.getByRole('link', { name: 'See it there' })).toHaveAttribute('href', 'https://example.test/post');
    await isDone(page, 4);
    await shoot(page, '8-published');

    // "What nearly stopped you?" three days in, once
    await startTrial(orgId, 4);
    await query(`update ours_first_week set "startedAt" = $2 where "organizationId" = $1`, [orgId, new Date(Date.now() - 4 * DAY)]);
    await page.goto('/launches');
    const question = page.getByTestId('first-week-question');
    await expect(question).toContainText('What nearly stopped you?');
    await question.getByRole('button', { name: 'Knowing what to post' }).click();
    await question.getByLabel(/Anything to add/).fill('More ideas please');
    await shoot(page, '9-question');
    await question.getByRole('button', { name: 'Send' }).click();
    await expect(question).toHaveCount(0);
    const answers = await query(`select question, choice, note from ours_first_week_answer where "organizationId" = $1`, [orgId]);
    expect(answers).toEqual([{ question: 'start', choice: 'ideas', note: 'More ideas please' }]);

    // put away: gone from every screen, still there to open
    await page.goto('/first-week');
    await page.getByRole('button', { name: 'I don’t need this guide' }).click();
    await page.waitForURL(/\/launches/);
    await expect(page.getByTestId('first-week-prompt')).toHaveCount(0);
  });
}

test('the first post goes out through the scheduler and the page says so by itself', async ({ page }) => {
  const orgId = await organisationOf(await signUp(page, /\/plan/));
  await publicSignUp(orgId);
  await startTrial(orgId);
  await connectSandbox(orgId);
  await page.goto('/first-week');
  await step(page, 3).getByRole('button', { name: 'Start with an empty post' }).click();
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('Our first post.');
  const schedule = page.getByRole('button', { name: 'Schedule', exact: true });
  await expect(schedule).toBeEnabled();
  // the arrow on Schedule opens it
  await schedule.locator('.arrow-change').click();
  await page.getByRole('button', { name: /^post now$/i }).click();
  await isDone(page, 3);
  // the worker takes it from here
  await expect(page.getByTestId('first-week-post-out')).toContainText('Your first post is on Test Page (sandbox)', { timeout: 120_000 });
  await isDone(page, 4);
});

test('a free post opens on its own day, and isn’t offered as new once it is in the calendar', async ({ page }) => {
  const orgId = await organisationOf(await signUp(page, /\/plan/));
  await publicSignUp(orgId);
  await startTrial(orgId);
  await connectSandbox(orgId);
  const day = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
  await query(
    `insert into ours_three_posts (id, "tokenHash", "organizationId", website, state, "businessName", posts)
     values ($1, $1, $2, 'https://cafe.example/', 'READY', 'E2E Test Cafe', $3)`,
    [randomUUID(), orgId, JSON.stringify([
      { date: day(3), text: 'Fresh sourdough every morning.', from: [] }, { date: day(4), text: 'Cakes to order.', from: [] },
    ])]
  );
  // when the days before it are full, the next free time is a later day
  await page.route('**/posts/find-slot', (route) => route.fulfill({ json: { date: `${day(6)}T09:00:00` } }));
  await page.goto('/first-week');
  const open = page.getByRole('button', { name: /Open in the editor.*post 2/ });
  await open.click();
  await expect(page.locator('.ProseMirror').first()).toContainText('Cakes to order.');
  // no answer to the save, so nobody can say it is in the calendar
  await page.route(/\/posts$/, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Unconfirmed' })).toBeVisible();
  await page.unroute(/\/posts$/);
  await page.reload();
  await expect(open).toBeVisible();
  await expect(page.getByText('already saved this one')).toHaveCount(0);

  await open.click();
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await isDone(page, 3);
  const [post] = await query<{ day: string }>(
    `select to_char("publishDate", 'YYYY-MM-DD') as day from "Post" where "organizationId" = $1`, [orgId]
  );
  expect(post.day).toBe(day(4));

  await page.goto('/first-week');
  const free = step(page, 5).getByTestId('first-week-three-posts').getByRole('listitem');
  await expect(free.nth(1)).toContainText('You’ve already saved this one to your calendar.');
  await expect(free.nth(1).getByRole('button')).toContainText('Use it again');
  await expect(free.nth(0)).not.toContainText('already saved');
  await shoot(page, '2e-free-post-saved');
});

test('says what to do when something is in the way', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const orgId = await organisationOf(await signUp(page, /\/plan/));
  await publicSignUp(orgId);
  await startTrial(orgId);

  // a sign-in page that can't be opened: say so, and let them try again
  await page.route('**/integrations/social/tumblr*', (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto('/first-week');
  await step(page, 2).getByRole('button', { name: 'Tumblr' }).click();
  await expect(page.getByTestId('first-week-needs')).toBeFocused();
  await page.getByRole('button', { name: 'Connect Tumblr' }).click();
  await expect(page.getByText('We couldn’t open the Tumblr sign-in')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Tumblr' })).toBeEnabled();
  // and the calendar doesn't take that for a connection that came back empty
  await page.goto('/launches');
  await expect(page.getByTestId('first-week-prompt')).toBeVisible();
  await expect(page).toHaveURL(/\/launches/);

  // a sign-in page that is still loading when they go on to another channel is
  // given up, so its late answer can't take them there or open a message
  await page.route('**/integrations/social/tumblr*', () => {});
  const givenUp = page.waitForEvent('requestfailed', {
    predicate: (request) => request.url().includes('/integrations/social/tumblr'), timeout: 60_000,
  });
  await page.goto('/first-week');
  await step(page, 2).getByRole('button', { name: 'Tumblr' }).click();
  await page.getByRole('button', { name: 'Connect Tumblr' }).click();
  await expect(page.getByRole('button', { name: 'Connect Tumblr' })).toBeEnabled({ timeout: 15_000 });

  // a channel that opens a form instead of a sign-in page
  await step(page, 2).getByRole('button', { name: 'Bluesky' }).click();
  await expect(page.getByTestId('first-week-needs')).toContainText('An app password, not the one you sign in with');
  await expect(page.getByTestId('first-week-needs')).toContainText('A short form opens.');
  await page.getByRole('button', { name: 'Connect Bluesky' }).click();
  await expect(page.getByLabel('App password')).toBeVisible();
  await givenUp;
  await expect(page.getByText('We couldn’t open the Tumblr sign-in')).toHaveCount(0);
  await shoot(page, '10a-form');

  // a second channel, once there is one
  const channelId = await connectSandbox(orgId);
  await page.goto('/first-week');
  await step(page, 2).getByRole('button', { name: 'Connect another channel' }).click();
  await expect(step(page, 2).getByRole('button', { name: 'Facebook Page' })).toBeVisible();
  // and one that was refused: the page says so and opens the choices again
  await page.goto('/first-week?problem=1');
  await expect(page.getByTestId('first-week-problem')).toContainText('Your channel wasn’t connected');
  await expect(step(page, 2).getByRole('button', { name: 'Facebook Page' })).toBeVisible();
  await expect(step(page, 2).getByRole('button', { name: 'Connect another channel' })).toHaveCount(0);
  // or still needs a Page to be chosen
  const second = await connectSandbox(orgId, { inBetweenSteps: true });
  await page.goto('/first-week');
  await expect(page.getByTestId('first-week-unfinished')).toBeVisible();
  await query(`delete from "Integration" where id = $1`, [second]);
  await page.goto('/first-week');

  // a waiting post whose channel was signed out
  await step(page, 3).getByRole('button', { name: 'Start with an empty post' }).click();
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('Our first post.');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByTestId('first-week-post-waiting')).toBeVisible();
  await query(`update "Integration" set "refreshNeeded" = true where id = $1`, [channelId]);
  await page.goto('/first-week');
  await expect(page.getByTestId('first-week-post-stuck')).toContainText('can’t take posts at the moment');
  await shoot(page, '10-signed-out');

  // a payment that was declined
  await query(`update ours_autumn_customer set status = 'past_due' where "organizationId" = $1`, [orgId]);
  await page.goto('/first-week');
  await expect(step(page, 1)).toContainText('Your last payment didn’t go through');
  await shoot(page, '11-unpaid');
});

test('help pages and the stop link work signed out', async ({ page }) => {
  for (const [path, title] of [
    ['/help.html', 'Help'],
    ['/help-facebook.html', 'Connect a Facebook Page'],
    ['/help-instagram.html', 'Connect Instagram'],
    ['/help-tumblr-discord.html', 'Connect Tumblr or Discord'],
    ['/help-bluesky-wordpress.html', 'Connect Bluesky or WordPress'],
    ['/help-first-post.html', 'Write and schedule your first post'],
    ['/help-post-problem.html', 'If a post didn’t go out'],
    ['/help-trial-payment.html', 'Your free trial and first payment'],
    ['/help-cancel-refund.html', 'Cancel your plan or get a refund'],
    ['/help-delete-account.html', 'Delete your account'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.locator('body')).not.toContainText('Postiz');
  }
  await page.goto('/help.html');
  await shoot(page, 'help');
  await page.goto('/help-facebook.html');
  await shoot(page, 'help-facebook');

  await page.goto('/stop-reminders.html?t=made-up.token');
  await page.getByRole('button', { name: 'Stop reminders' }).click();
  await expect(page.getByTestId('reminders-not-stopped')).toBeVisible();

  // a link from an email, opened signed out, comes back after signing in
  await page.goto('/first-week');
  // (the sign-in page soon keeps the address itself and shows ?resume= instead)
  await page.waitForURL(/\/auth\/login\?(returnUrl=%2Ffirst-week|resume=)/);
});
