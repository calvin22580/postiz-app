// OURS: a pile of photos into scheduled posts (OURS_PHOTO_POSTS). An owner
// picks photos above the calendar, presses one button and gets posts scheduled
// on their own channels from the next day; anything doubtful waits for them,
// and "Undo all" takes everything back. Nothing is published: the channels are
// rows added to the local database and every post is for tomorrow or later.
// No AI is called: start the stand-in and point the backend at it.
//   node ours/e2e/stand-in-ai.mjs
//   (the usual browser-test settings, plus) OURS_PHOTO_POSTS=true
//   ANTHROPIC_BASE_URL=http://localhost:4801 ANTHROPIC_API_KEY=stand-in
//   E2E_PHOTO_POSTS=on pnpm exec playwright test photo-posts
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { addChannel, BACKEND, query, signUp } from './helpers';

const photo = (name: string) => path.join(__dirname, '../../site/public/photos', `${name}.webp`);
const PHOTOS = ['kitchen-and-bathroom-showrooms-3', 'sink', 'tools'].map(photo);

test.skip(process.env.E2E_PHOTO_POSTS !== 'on', 'needs the stand-in AI and OURS_PHOTO_POSTS=true (set E2E_PHOTO_POSTS=on)');
test.use({ viewport: { width: 390, height: 844 } });

const claim = (value: string) => ({ claims: [{ value, origin: 'owner', sources: [] as string[] }] });

// a new owner with a Facebook Page and an Instagram account, and a profile
const ownerWithChannels = async (page: Page, name = 'E2E Plumbing') => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page);
  await page.getByText('Sandbox (test only, never publishes)').first().click();
  await page.fill('input[name="name"]', 'Test');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForURL(/added=sandbox/);
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
  const headers = { auth, 'content-type': 'application/json' };
  const overview = await (await page.request.get(`${BACKEND}/ours/photo-posts`, { headers })).json();
  const orgId: string = overview.organizationId;
  const sandboxId: string = overview.channels[0].id;
  await addChannel(sandboxId, 'facebook', name);
  await addChannel(sandboxId, 'instagram', name.toLowerCase().replace(/ /g, ''));
  await query(
    `insert into ours_business_profile (id, "organizationId", "websiteUrl", status, fields, "updatedAt")
     values (gen_random_uuid(), $1, 'https://example.test', 'READY', $2, now())`,
    [orgId, JSON.stringify({ businessName: claim(name), whatTheyDo: claim('Plumbing, kitchens and bathrooms') })]
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/launches');
  const queued = () =>
    query<{ publishDate: Date; content: string; image: string; integrationId: string; providerIdentifier: string }>(
      `select p."publishDate", p.content, p.image, p."integrationId", i."providerIdentifier" from "Post" p join "Integration" i on i.id = p."integrationId"
       where p."organizationId" = $1 and p.state = 'QUEUE' and p."deletedAt" is null order by p."publishDate"`,
      [orgId]
    );
  return { orgId, headers, queued };
};

const create = async (page: Page, photos: string[], note?: string) => {
  await page.getByTestId('photo-posts-choose-input').setInputFiles(photos);
  await expect(page.getByTestId('photo-posts-tile')).toHaveCount(photos.length);
  if (note) await page.getByTestId('photo-posts-note').fill(note);
  await page.getByTestId('photo-posts-create').click();
};

test('a plumber’s photos are scheduled in one press, from tomorrow, and undone in one', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  // the calendar is where the app opens
  await expect(page.getByTestId('photo-posts-bar')).toBeVisible();
  await create(page, PHOTOS);
  await expect(page.getByRole('heading', { name: 'Writing your posts' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '3 posts are scheduled' })).toBeVisible();
  await expect(page.getByText('On Facebook and Instagram', { exact: true })).toBeVisible();
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(3);

  const queued = await owner.queued();
  expect(queued).toHaveLength(6);
  const day = (d: Date) => new Date(`${d}`).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  expect(queued.every((p) => day(p.publishDate) > today)).toBe(true);
  expect(new Set(queued.map((p) => day(p.publishDate))).size).toBe(3);
  expect(queued.every((p) => JSON.parse(p.image).length === 1)).toBe(true);

  // still there after a reload, from the address alone
  await page.reload();
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(3);
  await page.getByTestId('photo-posts-undo').click();
  await page.getByTestId('photo-posts-undo-yes').click();
  await expect(page.getByTestId('photo-posts-undone')).toHaveText('Nothing from these photos will go out.');
  expect(await owner.queued()).toHaveLength(0);
});

test('a child in a photo waits for the owner, and the rest go ahead', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await create(page, PHOTOS, 'There is a child in the first one');
  await expect(page.getByRole('heading', { name: '2 posts are scheduled' })).toBeVisible();
  const held = page.getByTestId('photo-posts-held');
  await expect(held).toContainText('Only post this if their parent has said yes');
  expect(await owner.queued()).toHaveLength(4);
  await held.getByTestId('photo-posts-schedule').click();
  await expect(page.getByRole('heading', { name: '3 posts are scheduled' })).toBeVisible();
  await expect(page.getByTestId('photo-posts-needs-you')).toBeHidden();
  expect(await owner.queued()).toHaveLength(6);
});

test('a photo we can’t make out is asked about, and waits, written, once the owner has said', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await create(page, PHOTOS.slice(0, 2), 'unsure about one');
  const held = page.getByTestId('photo-posts-held');
  await expect(held).toContainText('What does this photo show?');
  await expect(held.getByTestId('photo-posts-schedule')).toBeDisabled();
  await held.getByTestId('photo-posts-words').fill('Still waiting to hear from her');
  await expect(held.getByTestId('photo-posts-schedule')).toHaveText('Write my post');
  await held.getByTestId('photo-posts-schedule').click();
  // whatever they typed, it is theirs to read and schedule
  await expect(held).toContainText('Here’s your post. Press Schedule if you’re happy with it.');
  expect(await owner.queued()).toHaveLength(2);
  await expect(held.getByTestId('photo-posts-schedule')).toHaveText('Schedule');
  await held.getByTestId('photo-posts-schedule').click();
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(2);
  await expect(page.getByTestId('photo-posts-needs-you')).toBeHidden();
  expect(await owner.queued()).toHaveLength(4);
  // both are counted, and undone together, also after a reload
  await expect(page.getByRole('heading', { name: '2 posts are scheduled' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '2 posts are scheduled' })).toBeVisible();
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(2);
  await page.getByTestId('photo-posts-undo').click();
  await page.getByTestId('photo-posts-undo-yes').click();
  await expect(page.getByTestId('photo-posts-undone')).toBeVisible();
  expect(await owner.queued()).toHaveLength(0);
});

test('an owner who wants to see every post first says yes to each', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await page.getByTestId('photo-posts-choose-input').setInputFiles(PHOTOS.slice(0, 2));
  await page.getByTestId('photo-posts-change').click();
  await page.getByTestId('photo-posts-ask-all').check();
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByRole('heading', { name: '2 posts need a quick look' })).toBeVisible();
  await expect(page.getByText('Nothing is scheduled yet.')).toBeVisible();
  const held = page.getByTestId('photo-posts-held');
  await expect(held).toHaveCount(2);
  expect(await owner.queued()).toHaveLength(0);
  await held.first().getByTestId('photo-posts-schedule').click();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await expect(held).toHaveCount(1);
  expect(await owner.queued()).toHaveLength(2);
  // and next time it is still ticked
  await page.goto('/photo-posts');
  await page.getByTestId('photo-posts-choose-input').setInputFiles([PHOTOS[2]]);
  await expect(page.getByTestId('photo-posts-create')).toHaveText('Create my posts');
});

test('the calendar opens on them, and the same photo isn’t posted twice', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await create(page, [PHOTOS[1]]);
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(1);
  await expect(page.getByTestId('photo-posts-post')).toContainText(/\d\d:\d\d on Facebook/);
  await page.getByText('Change one in your calendar').click();
  await expect(page.getByText('One of our jobs, start to finish.')).toHaveCount(2);
  // the copies of one post belong together, as those of a post made here do
  const copies = await query<{ batchId: string }>(`select "batchId" from "Post" where "organizationId" = $1 and state = 'QUEUE'`, [owner.orgId]);
  expect(copies).toHaveLength(2);
  expect(copies[0].batchId).toBeTruthy();
  expect(copies[1].batchId).toBe(copies[0].batchId);
  await create(page, [PHOTOS[1], PHOTOS[2]]);
  await expect(page.getByTestId('photo-posts-unused')).toContainText('This photo is already in another of your posts.');
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(1);
  expect(await owner.queued()).toHaveLength(4);
  // unless the owner wants it to, with nothing more to say about it
  await page.getByText('Use it anyway').click();
  await page.getByTestId('photo-posts-schedule').click();
  await expect(page.getByTestId('photo-posts-held')).toContainText('Here’s your post.');
  await page.getByTestId('photo-posts-schedule').click();
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(2);
  expect(await owner.queued()).toHaveLength(6);
});

test('a day in the owner’s note that no post mentions is said on the screen', async ({ page }) => {
  await ownerWithChannels(page);
  await create(page, [PHOTOS[1]], 'Open every Saturday from 9am');
  await expect(page.getByTestId('photo-posts-unsaid')).toContainText('None of these posts mentions “Saturday” or “9am”');
});

test('a made-up price never reaches the calendar', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await create(page, PHOTOS.slice(0, 2), 'price');
  await expect(page.getByTestId('photo-posts-held')).toContainText('without guessing');
  const queued = await owner.queued();
  expect(queued).toHaveLength(2);
  expect(queued.some((p) => p.content.includes('£'))).toBe(false);
  await page.getByTestId('photo-posts-leave').click();
  await expect(page.getByTestId('photo-posts-needs-you')).toBeHidden();
});

test('stopping while they are written schedules nothing', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await create(page, PHOTOS.slice(0, 1), 'slow');
  await page.getByTestId('photo-posts-stop').click();
  await expect(page.getByTestId('photo-posts-undone')).toBeVisible();
  await page.waitForTimeout(23_000);
  expect(await owner.queued()).toHaveLength(0);
});

test('a lost connection and a failed try both keep the photos', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await page.goto('/photo-posts');
  // the button’s own request goes missing once
  let lost = 0;
  await page.route(`${BACKEND}/ours/photo-posts/`, (route) => (lost++ ? route.continue() : route.abort()));
  await create(page, PHOTOS.slice(0, 1), 'broken');
  await expect(page.getByTestId('photo-posts-problem')).toContainText('Check your connection');
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByTestId('photo-posts-problem')).toContainText('nothing was scheduled');
  await page.getByTestId('photo-posts-again').click();
  await expect(page.getByTestId('photo-posts-note')).toHaveValue('broken');
  // other photos don't get the note of the ones taken out
  await page.getByRole('button', { name: 'Take out photo 1' }).click();
  await page.getByTestId('photo-posts-choose-input').setInputFiles(PHOTOS.slice(1, 2));
  await expect(page.getByTestId('photo-posts-note')).toHaveValue('');
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  expect(await owner.queued()).toHaveLength(2);
});

test('photos and the note wait while the owner looks at earlier posts', async ({ page }) => {
  await ownerWithChannels(page);
  await create(page, PHOTOS.slice(0, 1));
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await page.goto('/photo-posts');
  await page.getByRole('button', { name: /^1 photo/ }).click();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await page.goBack();
  await page.getByTestId('photo-posts-choose-input').setInputFiles(PHOTOS.slice(1));
  await page.getByTestId('photo-posts-note').fill('Mrs Lee’s bathroom');
  await page.getByTestId('photo-posts-change').click();
  await page.getByLabel('A post a week').check();
  await page.goForward();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('photo-posts-tile')).toHaveCount(2);
  await expect(page.getByTestId('photo-posts-note')).toHaveValue('Mrs Lee’s bathroom');
  await expect(page.getByTestId('photo-posts-summary')).toContainText('A post a week');
  // other photos start with an empty note
  for (const n of [2, 1]) await page.getByRole('button', { name: `Take out photo ${n}` }).click();
  await page.getByTestId('photo-posts-choose-input').setInputFiles(PHOTOS.slice(1));
  await expect(page.getByTestId('photo-posts-note')).toHaveValue('');
});

test('a photo chosen while others are being sent waits for its own press', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await create(page, PHOTOS.slice(0, 1));
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await page.goto('/photo-posts');
  await page.getByRole('button', { name: /^1 photo/ }).click();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await page.goBack();
  await page.route('**/media/upload-simple', async (route) => {
    await page.waitForTimeout(4000);
    await route.continue();
  });
  await create(page, PHOTOS.slice(1, 2));
  await page.goForward();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await page.getByTestId('photo-posts-new-input').setInputFiles(PHOTOS.slice(2));
  await expect(page.getByTestId('photo-posts-rest')).toContainText('1 photo hasn’t been sent yet', { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  // two piles of one photo, on two channels
  expect(await owner.queued()).toHaveLength(4);
  await page.getByTestId('photo-posts-rest').getByRole('button').click();
  await expect(page.getByTestId('photo-posts-tile')).toHaveCount(1);
});

test('photos carry on when the owner opens another page while they are being sent', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await page.route('**/media/upload-simple', async (route) => {
    await page.waitForTimeout(3000);
    await route.continue();
  });
  // from the calendar, so that going back stays inside the app
  await create(page, PHOTOS);
  await expect(page.getByTestId('photo-posts-create')).toContainText('Sending your photos');
  await page.goBack();
  await expect(page.getByTestId('photo-posts-bar')).toBeVisible();
  await expect(page.getByText('Your photos are in. The bell tells you when your posts are ready.')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await owner.queued()).length, { timeout: 20_000 }).toBe(6);
});

test('a pile that only waits for the owner can be left out at once', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.getByTestId('photo-posts-choose-input').setInputFiles(PHOTOS);
  await expect(page.getByTestId('photo-posts-where')).toHaveText('On Facebook and Instagram');
  await page.getByTestId('photo-posts-change').click();
  await page.getByTestId('photo-posts-ask-all').check();
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByRole('heading', { name: '3 posts need a quick look' })).toBeVisible();
  await page.getByRole('button', { name: 'Leave them all out' }).click();
  const [yes, help] = await Promise.all(['[data-testid=photo-posts-undo-yes]', '#ours-support-button'].map((it) => page.locator(it).boundingBox()));
  expect(yes!.y + yes!.height).toBeLessThan(help!.y);
  await page.getByRole('button', { name: 'Yes, leave them out' }).click();
  await expect(page.getByTestId('photo-posts-undone')).toHaveText('Nothing from these photos will go out.');
  await page.reload();
  await expect(page.getByTestId('photo-posts-undone')).toBeVisible();
  expect(await owner.queued()).toHaveLength(0);
});

test('posts never go to a Page the owner left out, and it is named', async ({ page }) => {
  const owner = await ownerWithChannels(page, 'Bloom Hove');
  const [hove] = await query<{ id: string }>(
    `select id from "Integration" where "organizationId" = $1 and "providerIdentifier" = 'facebook'`, [owner.orgId]
  );
  await addChannel(hove.id, 'facebook', 'Bloom Lewes');
  await page.goto('/photo-posts');
  await page.getByTestId('photo-posts-choose-input').setInputFiles([PHOTOS[0]]);
  await page.getByTestId('photo-posts-change').click();
  const choices = page.getByTestId('photo-posts-choices');
  await choices.getByLabel('Bloom Lewes').uncheck();
  await choices.getByLabel('bloomhove').uncheck();
  await expect(page.getByTestId('photo-posts-where')).toHaveText('On Bloom Hove');
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  await expect(page.getByText('On Bloom Hove', { exact: true })).toBeVisible();
  expect((await owner.queued()).map((p) => p.integrationId)).toEqual([hove.id]);
  await query(`update "Integration" set "refreshNeeded" = true where id = $1`, [hove.id]);
  await page.goto('/photo-posts');
  await page.getByTestId('photo-posts-choose-input').setInputFiles([PHOTOS[1]]);
  await expect(page.getByTestId('photo-posts-missing')).toContainText('These posts won’t go to Bloom Hove on Facebook. Needs connecting again.');
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByTestId('photo-posts-problem')).toContainText('Choose at least one channel.');
  expect(await owner.queued()).toHaveLength(1);
});

test('on a small phone “Yes, undo all” is never under the Help button', async ({ page }) => {
  const owner = await ownerWithChannels(page);
  await page.setViewportSize({ width: 390, height: 664 });
  await create(page, PHOTOS);
  await expect(page.getByRole('heading', { name: '3 posts are scheduled' })).toBeVisible();
  await page.getByTestId('photo-posts-undo').click();
  const [yes, help] = await Promise.all(['[data-testid=photo-posts-undo-yes]', '#ours-support-button'].map((it) => page.locator(it).boundingBox()));
  expect(yes!.y + yes!.height).toBeLessThan(help!.y);
  await page.mouse.click(yes!.x + yes!.width / 2, yes!.y + yes!.height / 2);
  await expect(page.getByTestId('photo-posts-undone')).toBeVisible();
  expect(await owner.queued()).toHaveLength(0);
});

test('a Page that needs connecting again is said, and gets the posts afterwards', async ({ page }) => {
  const owner = await ownerWithChannels(page, 'Bloom Hove');
  await create(page, [PHOTOS[0]]);
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  const reconnect = (needed: boolean) =>
    query(`update "Integration" set "refreshNeeded" = $2 where "organizationId" = $1 and "providerIdentifier" = 'instagram'`, [owner.orgId, needed]);
  await reconnect(true);
  await page.goto('/photo-posts');
  await page.getByTestId('photo-posts-choose-input').setInputFiles([PHOTOS[1]]);
  await expect(page.getByTestId('photo-posts-missing')).toContainText('These posts won’t go to bloomhove on Instagram. Needs connecting again.');
  await expect(page.getByTestId('photo-posts-summary')).toHaveText(/^A post a day, from \w{3} \d+ \w{3}$/);
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByRole('heading', { name: '1 post is scheduled' })).toBeVisible();
  expect(await owner.queued()).toHaveLength(3);
  await reconnect(false);
  await page.getByRole('button', { name: 'Try Instagram again' }).click();
  await expect.poll(async () => (await owner.queued()).length).toBe(4);
  const days = (await owner.queued()).map((p) => p.publishDate.toISOString().slice(0, 10));
  expect(new Set(days.slice(2)).size).toBe(1);
});
