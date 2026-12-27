// OURS (2026-12-27): the owner's sign-off with two made-up people. The owner
// chooses to check a team member's posts; the member sends one; it stays off
// the queue by every route, past its own time; notes go back and forth; and it
// goes out (to the Sandbox) once the owner says yes.
// Needs the stack started with OURS_BILLING_MODE=autumn OURS_TEAM_INVITES=true
// OURS_SIGN_OFF=true SANDBOX_CHANNEL_ENABLED=true. See ours/docs/owner-sign-off.md.
import { Browser, expect, Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { BACKEND, query, signUp } from './helpers';

test.skip(process.env.E2E_SIGN_OFF !== 'on', 'needs a stack started with OURS_SIGN_OFF=true and OURS_BILLING_MODE=autumn (set E2E_SIGN_OFF=on)');

const DAY = 86_400_000;

// Pictures of each step, only when a folder for them is given.
const shoot = async (page: Page, name: string) => {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${folder}/${name}.png` });
};

const person = async (browser: Browser) => {
  const context = await browser.newContext({ deviceScaleFactor: process.env.E2E_SHOTS ? 2 : 1 });
  const page = await context.newPage();
  return { page, email: await signUp(page, /\/plan/) };
};

const organisationOf = async (email: string) => {
  const [row] = await query<{ id: string }>(
    `select o."organizationId" as id from "UserOrganization" o join "User" u on u.id = o."userId" where u.email = $1`, [email]
  );
  return row.id;
};

// The Team plan as Autumn reports it.
const onTeam = (orgId: string) => query(
  `insert into ours_autumn_customer (id, "organizationId", state, status, "planId", "periodEnd", "nextAttemptAt", "updatedAt")
   values ($1, $2, 'ready', 'active', 'team_month', $3, $3, now() at time zone 'utc')
   on conflict ("organizationId") do update set state = 'ready', status = 'active', "planId" = 'team_month', "periodEnd" = excluded."periodEnd", "nextAttemptAt" = excluded."nextAttemptAt"`,
  [randomUUID(), orgId, new Date(Date.now() + 30 * DAY)]
);

const connectSandbox = (orgId: string, name: string) => query(
  `insert into "Integration" (id, "internalId", "organizationId", name, "providerIdentifier", type, token, "refreshToken", profile, picture, "postingTimes", "updatedAt")
   values ($1, $1, $2, $3, 'sandbox', 'social', 'sandbox', 'sandbox', 'sandbox', '', '[{"time":560},{"time":850},{"time":1140}]', now())`,
  [randomUUID(), orgId, name]
);

const authOf = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
const rootPosts = (orgId: string) => query<{ id: string; state: string; content: string }>(
  `select id, state, content from "Post" where "organizationId" = $1 and "parentPostId" is null and "deletedAt" is null order by "createdAt"`, [orgId]
);

// A new post for every channel, with the button that sends it.
const write = async (page: Page, channels: number, words: string) => {
  await page.goto('/launches');
  await page.getByText('Create Post').first().click();
  const avatars = page.locator('#add-edit-modal img[src*="/icons/platforms/sandbox.png"], img[src*="/icons/platforms/sandbox.png"]').filter({ visible: true });
  await expect(avatars.first()).toBeAttached();
  await page.waitForTimeout(1500);
  for (let i = 0; i < channels; i++) await avatars.nth(i).click({ force: true });
  await page.locator('[contenteditable=true]').first().click();
  await page.keyboard.type(words);
};

test('a team member’s post waits for the owner’s yes, whatever anyone tries, and goes out once they give it', async ({ browser }) => {
  const olive = await person(browser);
  const milo = await person(browser);
  const orgId = await organisationOf(olive.email);
  await onTeam(orgId);
  await connectSandbox(orgId, 'Sandbox · Fictional Bakery');
  await query(`update "Organization" set name = 'Fictional Bakery' where id = $1`, [orgId]);
  await query(`update "User" set name = 'Olive' where email = $1`, [olive.email]);
  await query(`update "User" set name = 'Milo' where email = $1`, [milo.email]);
  await query(
    `update "UserOrganization" set "organizationId" = $1, role = 'USER' where "userId" = (select id from "User" where email = $2)`, [orgId, milo.email]
  );

  // nobody is checked yet, so there is nothing about approvals in the menu
  await olive.page.goto('/launches');
  await expect(olive.page.getByText('Fictional Bakery').first()).toBeAttached();
  await expect(olive.page.locator('a[href="/approvals"]')).toHaveCount(0);

  // the owner chooses to check Milo's posts
  await olive.page.goto('/settings?tab=teams');
  const chosen = olive.page.getByTestId('sign-off-person').filter({ hasText: milo.email });
  await expect(chosen).toContainText('Schedules on their own');
  await chosen.getByRole('switch').click();
  await expect(chosen).toContainText('Waits for your yes');
  await chosen.scrollIntoViewIfNeeded();
  await shoot(olive.page, '1-owner-teams');

  // Milo writes a post: one button, and it says what it does
  await write(milo.page, 1, 'Fresh sourdough from 8 on Saturday. First come, first served.');
  await expect(milo.page.getByTestId('sign-off-notice')).toContainText('The owner checks your posts before they go out');
  const send = milo.page.locator('button.btnSub').filter({ hasText: 'Send for approval' });
  await expect(send).toBeEnabled();
  await expect(milo.page.getByText('Post now', { exact: true })).toHaveCount(0);
  await shoot(milo.page, '2-member-editor');
  await send.click();
  await expect(milo.page.getByText('Sent to the owner. It goes out once they say yes.')).toBeVisible();
  await expect(milo.page.getByTestId('sign-off-marker').first()).toHaveText('Needs a yes');
  await milo.page.getByTestId('sign-off-marker').first().scrollIntoViewIfNeeded();
  await shoot(milo.page, '3-member-calendar');
  const [post] = await rootPosts(orgId);
  expect(post.state).toBe('DRAFT');

  // the ways round it: its date, the public API, and the owner's own list
  const [{ apiKey }] = await query<{ apiKey: string }>(`select "apiKey" from "Organization" where id = $1`, [orgId]);
  const auth = await authOf(milo.page);
  const status = await milo.page.request.put(`${BACKEND}/public/v1/posts/${post.id}/status`, { headers: { authorization: apiKey }, data: { status: 'schedule' } });
  expect(status.status()).toBe(403);
  const [{ updatedAt }] = await query<{ updatedAt: Date }>(`select "updatedAt" from "Post" where id = $1`, [post.id]);
  const approve = await milo.page.request.post(`${BACKEND}/ours/sign-off/posts/${post.id}/approve`, { headers: { auth }, data: { version: updatedAt } });
  expect(approve.status()).toBe(403);
  const choose = await milo.page.request.put(`${BACKEND}/ours/sign-off/people/${post.id}`, { headers: { auth }, data: { waits: false, organizationId: orgId } });
  expect(choose.status()).toBe(403);
  expect((await rootPosts(orgId))[0].state).toBe('DRAFT');

  // the owner reads it, and asks for a change
  await olive.page.goto('/launches');
  await expect(olive.page.getByTestId('approvals-count').filter({ visible: true }).first()).toHaveText(/^1/);
  await olive.page.goto('/approvals');
  const card = olive.page.getByTestId('approval-post');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Fresh sourdough from 8 on Saturday');
  await expect(card).toContainText('Sent by Milo');
  await shoot(olive.page, '4-owner-approvals');
  await card.getByTestId('approval-note').click();
  await expect(card.getByRole('button', { name: 'Send back' })).toBeDisabled();
  await card.getByLabel('What should change?').fill('Please say which shop.');
  await card.getByRole('button', { name: 'Send back' }).click();
  await expect(card.getByTestId('approval-status')).toHaveText('You asked for a change');
  await expect(card.getByTestId('approval-notes')).toContainText('Please say which shop.');
  await shoot(olive.page, '5-owner-asked');

  // Milo sees the note, answers it, and sends the post again from the editor
  await milo.page.goto('/approvals');
  const mine = milo.page.getByTestId('approval-post');
  await expect(mine.getByTestId('approval-status')).toHaveText('The owner asked for a change');
  await expect(mine.getByTestId('approve-post')).toHaveCount(0);
  await mine.getByTestId('approval-note').click();
  await mine.getByLabel('Your note to the owner').fill('The one on Mill Lane.');
  await mine.getByRole('button', { name: 'Add note' }).click();
  await expect(mine.getByTestId('approval-notes')).toContainText('The one on Mill Lane.');
  await shoot(milo.page, '6-member-approvals');
  await mine.getByRole('link', { name: /Open in calendar/ }).click();
  await milo.page.waitForURL(/\/launches\?/);
  const marker = milo.page.getByTestId('sign-off-marker').first();
  await expect(marker).toHaveText('Change asked for');
  await marker.click();
  await expect(milo.page.getByTestId('sign-off-notice')).toContainText('Please say which shop.');
  await shoot(milo.page, '7-member-note-in-editor');
  await milo.page.locator('[contenteditable=true]').first().click();
  await milo.page.keyboard.press('Control+End');
  await milo.page.keyboard.type(' At our Mill Lane shop.');
  await milo.page.locator('button.btnSub').filter({ hasText: 'Send for approval' }).click();
  await expect(milo.page.getByText('Sent to the owner. It goes out once they say yes.')).toBeVisible();

  // its time comes and goes without the owner's yes: nothing is sent
  const [again] = await rootPosts(orgId);
  expect(again).toMatchObject({ state: 'DRAFT', content: expect.stringContaining('At our Mill Lane shop.') });
  await query(`update "Post" set "publishDate" = now() at time zone 'utc' + interval '15 seconds' where id = $1`, [again.id]);
  await olive.page.waitForTimeout(40_000);
  expect((await rootPosts(orgId))[0].state).toBe('DRAFT');

  // the owner's yes sends it, an hour late
  await query(`update "Post" set "publishDate" = now() at time zone 'utc' - interval '1 hour' where id = $1`, [again.id]);
  await olive.page.goto('/approvals');
  await expect(card).toContainText('Its time has passed');
  await expect(card).toContainText('The one on Mill Lane.');
  await olive.page.setViewportSize({ width: 390, height: 844 });
  await shoot(olive.page, '8-owner-phone');
  await olive.page.setViewportSize({ width: 1440, height: 900 });
  await card.getByRole('button', { name: 'Approve and post now' }).click();
  await expect(olive.page.getByTestId('approvals-empty')).toBeVisible();
  await expect.poll(async () => (await rootPosts(orgId))[0].state, { timeout: 90_000 }).toBe('PUBLISHED');

  // one post for two channels is one card, and one yes
  await connectSandbox(orgId, 'Sandbox · Fictional Bakery Events');
  await write(milo.page, 2, 'Our Christmas opening hours are on the door.');
  await milo.page.locator('button.btnSub').filter({ hasText: 'Send for approval' }).click();
  await expect(milo.page.getByText('Sent to the owner. It goes out once they say yes.')).toBeVisible();
  await olive.page.goto('/approvals');
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('heading')).toContainText(/Fictional Bakery.*Fictional Bakery Events|Fictional Bakery Events.*Fictional Bakery/);
  await expect(olive.page.getByTestId('approvals-count').filter({ visible: true }).first()).toHaveText(/^1/);
  await shoot(olive.page, '9-owner-two-channels');
  await card.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(olive.page.getByTestId('approvals-empty')).toBeVisible();
  await shoot(olive.page, '10-owner-empty');
  expect((await rootPosts(orgId)).slice(1).map(({ state }) => state)).toEqual(['QUEUE', 'QUEUE']);

  // the owner's own editor is as it always was
  await write(olive.page, 1, 'A post of my own');
  await expect(olive.page.getByTestId('sign-off-notice')).toHaveCount(0);
  await expect(olive.page.locator('button.btnSub').filter({ hasText: /^Schedule$/ })).toBeVisible();
});
