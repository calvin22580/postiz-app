// OURS: "What this brought you". One plain page a month: the posts that went
// out, the clicks on the owner's counted links, and one question only the
// owner can answer. A number we don't have is said to be missing, never 0.
// Needs the stack running with OURS_WHAT_IT_BROUGHT=true. With it off only
// the "switched off" test runs. See ours/README.md.
import { randomUUID } from 'node:crypto';
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const PREVIEW = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

const headersOf = async (page: Page) => ({
  auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value,
  'content-type': 'application/json',
});
const isOn = async (page: Page) =>
  (await (await page.request.get(`${BACKEND}/ours/brought/status`, { headers: await headersOf(page) })).json()).on as boolean;
const orgOf = async (email: string) =>
  (await query<{ organizationId: string }>(
    'select uo."organizationId" from "UserOrganization" uo join "User" u on u.id = uo."userId" where u.email = $1', [email]
  ))[0].organizationId;

// midday in the middle of last month, and its name
const lastMonth = () => {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
  const at = new Date(Date.UTC(year, month - 2, 14, 12));
  return { at, name: new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'Europe/London' }).format(at) };
};

const addChannel = async (org: string, name: string, provider: string) => {
  const id = randomUUID();
  await query(
    `insert into "Integration" (id, "internalId", "organizationId", name, "providerIdentifier", type, token, disabled)
     values ($1, $1, $2, $3, $4, 'social', 'not-a-real-token', true)`,
    [id, org, name, provider]
  );
  return id;
};
const addPost = (org: string, channel: string, at: Date, content: string, state = 'PUBLISHED') =>
  query(
    `insert into "Post" (id, state, "publishDate", "publishedAt", "organizationId", "integrationId", content, "group", "releaseURL", "updatedAt")
     values ($1, $2::"State", $3, $4, $5, $6, $7, $1, $8, now())`,
    [randomUUID(), state, at, state === 'PUBLISHED' ? at : null, org, channel, content, state === 'PUBLISHED' ? 'https://www.facebook.com/example/posts/1' : null]
  );

test('a month shows what went out, counts real clicks, and asks the owner about work', async ({ page, playwright }) => {
  const org = await orgOf(await signUp(page));
  test.skip(!(await isOn(page)), 'OURS_WHAT_IT_BROUGHT is off');

  // nothing yet: no number is made up, and there is nothing to ask about
  await page.goto('/launches');
  await page.locator('a[href="/what-this-brought-you"]').first().click();
  await expect(page.getByTestId('brought-heading')).toHaveText('What this brought you');
  await expect(page.getByTestId('brought-posts-out')).toHaveText('0posts that we have a record of');
  await expect(page.getByTestId('brought-clicks-total')).toContainText('We don’t know');
  await expect(page.getByTestId('brought-posts')).toContainText('We have no record of a post going out');
  await expect(page.getByTestId('brought-question')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/brought-empty.png', fullPage: true });

  // two posts last month, two this month, one with a problem and one test post
  const last = lastMonth();
  const now = new Date(Date.now() - 1000);
  const facebook = await addChannel(org, 'Harbour Lane Café', 'facebook');
  const instagram = await addChannel(org, 'harbourlane', 'instagram');
  const sandbox = await addChannel(org, 'Practice', 'sandbox');
  await addPost(org, facebook, last.at, '<p>The new autumn menu is on the board.</p>');
  await addPost(org, instagram, last.at, '<p>Cheese scones, just out of the oven.</p>');
  await addPost(org, facebook, now, '<p>We’re open until 4pm today &amp; there’s soup.</p>');
  await addPost(org, instagram, now, '<p>Mince pies are back.</p>');
  await addPost(org, facebook, now, '<p>This one failed.</p>', 'ERROR');
  await addPost(org, sandbox, now, '<p>Only a test.</p>');
  await page.reload();
  await expect(page.getByTestId('brought-posts-out')).toContainText('2');
  await expect(page.getByTestId('brought-posts-out')).toContainText('posts went out on');
  await expect(page.getByTestId('brought-post')).toHaveCount(2);
  await expect(page.getByTestId('brought-posts')).toContainText('We’re open until 4pm today & there’s soup.');
  await expect(page.getByTestId('brought-posts')).not.toContainText('Only a test.');
  await expect(page.getByTestId('brought-failed')).toContainText('1 post had a problem');
  await expect(page.getByTestId('brought-sandbox')).toContainText('1 Sandbox post is left out');
  // these posts weren't written by us, so nothing is claimed about likes
  await expect(page.getByTestId('brought-reported')).toHaveCount(0);

  // a counted link: a wrong address is turned away in words
  await page.getByTestId('brought-link-url').fill('not a website');
  await page.getByRole('button', { name: 'Instagram bio' }).click();
  await page.getByTestId('brought-link-make').click();
  await expect(page.getByTestId('brought-link-error')).toContainText('Check the web address');
  await page.getByTestId('brought-link-url').fill('www.harbourlane.example.com/book');
  await page.getByTestId('brought-link-make').click();
  const link = page.getByTestId('brought-link');
  await expect(link).toContainText('Instagram bio');
  // counted from now, and 0 is a real 0 from here on
  await expect(page.getByTestId('brought-link-clicks')).toHaveText('0 clicks');
  await expect(page.getByTestId('brought-clicks')).toContainText('We started counting on');
  const address = (await page.getByTestId('brought-link-address').textContent())!;

  // two taps from a phone count; a link preview, a HEAD check and a prefetch don't
  const open = async (userAgent: string, extra: Record<string, string> = {}, method = 'GET') => {
    const visitor = await playwright.request.newContext({ userAgent });
    const res = await visitor.fetch(address, { method, maxRedirects: 0, headers: extra });
    const seen = { status: res.status(), headers: res.headers() };
    await visitor.dispose();
    return seen;
  };
  for (let i = 0; i < 2; i++) {
    const { status, headers } = await open(PHONE);
    expect(status).toBe(302);
    expect(headers.location).toContain('https://www.harbourlane.example.com/book?utm_source=instagram-bio&utm_medium=link');
    expect(headers['cache-control']).toContain('no-store');
    expect(headers['set-cookie']).toBeUndefined();
  }
  expect((await open(PREVIEW)).status).toBe(302);
  await open(PHONE, { 'sec-purpose': 'prefetch' });
  await open(PHONE, {}, 'HEAD');
  await expect
    .poll(async () => Number((await query<{ n: string }>('select coalesce(sum(clicks), 0) n from ours_link_clicks where "organizationId" = $1', [org]))[0].n))
    .toBe(2);
  await page.reload();
  await expect(page.getByTestId('brought-clicks-total')).toContainText('2');
  await expect(page.getByTestId('brought-link-clicks')).toHaveText('2 clicks');

  // the page it opens can move; the counted link stays the same
  await page.getByTestId('brought-link-change').click();
  await page.getByTestId('brought-link-new-url').fill('https://www.harbourlane.example.com/new-menu');
  await link.getByRole('button', { name: 'Save' }).click();
  await expect(link).toContainText('Opens www.harbourlane.example.com/new-menu');
  await expect(page.getByTestId('brought-link-address')).toHaveText(address);
  expect((await open(PREVIEW)).headers.location).toContain('/new-menu?utm_source=');
  // labels are left out of what it says it opens, and nothing else is
  await page.getByTestId('brought-link-change').click();
  await page.getByTestId('brought-link-new-url').fill(`https://www.harbourlane.example.com/?utm_source=mine&page_id=12&utm_campaign=${'x'.repeat(300)}`);
  await link.getByRole('button', { name: 'Save' }).click();
  await expect(link).toContainText('Opens www.harbourlane.example.com?page_id=12 Change');

  // the question, answered, kept and changed
  await expect(page.getByTestId('brought-said')).toContainText('We don’t know');
  await page.getByTestId('brought-answer-yes').check({ force: true });
  await page.getByTestId('brought-note').fill('A table of eight who saw the mince pies');
  await page.getByTestId('brought-question').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/brought-question.png', fullPage: true });
  await page.getByTestId('brought-answer-save').click();
  await expect(page.getByTestId('brought-answer')).toContainText('You said: Yes. “A table of eight who saw the mince pies”');
  await expect(page.getByTestId('brought-answer')).toBeFocused();
  await page.reload();
  await expect(page.getByTestId('brought-said')).toContainText('You told us a post brought in work');
  await page.screenshot({ path: 'test-results/brought-full.png', fullPage: true });
  await page.getByTestId('brought-answer-change').click();
  await page.getByTestId('brought-answer-unsure').check({ force: true });
  await page.getByTestId('brought-answer-cancel').click();
  await expect(page.getByTestId('brought-answer')).toContainText('You said: Yes.');
  await page.getByTestId('brought-answer-change').click();
  await expect(page.getByTestId('brought-answer-yes')).toBeChecked();
  await page.getByTestId('brought-answer-no').check({ force: true });
  await page.getByTestId('brought-answer-save').click();
  await expect(page.getByTestId('brought-answer')).toHaveText('You said: Not that I know of');
  await expect(page.getByTestId('brought-answer')).toBeFocused();

  // last month: asked about from this one, and its clicks aren't known
  await expect(page.getByTestId('brought-ask-about')).toContainText(`Did a post bring you work in ${last.name}?`);
  await page.getByRole('button', { name: `Tell us about ${last.name}` }).click();
  await expect(page.getByTestId('brought-month')).toContainText(last.name);
  await expect(page.getByTestId('brought-month')).toBeFocused();
  await expect(page.getByTestId('brought-posts')).toContainText('The new autumn menu is on the board.');
  await expect(page.getByTestId('brought-clicks-total')).toContainText('We don’t know');
  await expect(page.getByTestId('brought-clicks')).toContainText(`You had no counted links in ${last.name}`);
  await expect(page.getByTestId('brought-link-clicks')).toHaveCount(0);
  await expect(page.getByTestId('brought-earlier')).toHaveCount(0);
  await page.getByTestId('brought-later').click();
  await expect(page.getByTestId('brought-month')).toContainText('so far');
  await expect(page.getByTestId('brought-month')).toBeFocused();
  // and again, now that both months are loaded already
  await page.getByTestId('brought-earlier').click();
  await expect(page.getByTestId('brought-month')).toContainText(last.name);
  await expect(page.getByTestId('brought-month')).toBeFocused();
  await page.getByTestId('brought-later').click();
  await expect(page.getByTestId('brought-month')).toContainText('so far');
  await expect(page.getByTestId('brought-month')).toBeFocused();

  // one network can't run the number up: everyone is still sent on, but no more than 30 an hour count
  for (let i = 0; i < 35; i++) expect((await open(PHONE)).status).toBe(302);
  await page.reload();
  await expect(page.getByTestId('brought-link-clicks')).toHaveText('30 clicks');

  // one we switched off sends nobody on, and its owner is told
  await query('update ours_counted_link set "blockedAt" = now() where "organizationId" = $1', [org]);
  expect((await open(PHONE)).status).toBe(404);
  await page.reload();
  await expect(link).toContainText('We’ve switched this link off');
  await expect(page.getByTestId('brought-link-copy')).toHaveCount(0);

  // on a phone nothing runs off the side
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByTestId('brought-post')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/brought-phone.png', fullPage: true });
});

test('nobody else sees or changes a business’s month, and it is out of sight while switched off', async ({ page, request }) => {
  const org = await orgOf(await signUp(page));
  const headers = await headersOf(page);
  const on = await isOn(page);

  // no sign-in, no numbers; and a link that never existed says so kindly
  expect((await request.get(`${BACKEND}/ours/brought`)).status()).toBe(401);
  const gone = await request.get(`${BACKEND}/ours/go/zzzzzzz`);
  expect(gone.status()).toBe(404);
  expect(await gone.text()).toContain('This link doesn’t work any more');

  if (!on) {
    expect((await page.request.get(`${BACKEND}/ours/brought`, { headers })).status()).toBe(404);
    await page.goto('/launches');
    await expect(page.locator('a[href="/launches"]').first()).toBeVisible();
    await expect(page.locator('a[href="/what-this-brought-you"]')).toHaveCount(0);
    await page.goto('/what-this-brought-you');
    await expect(page.getByTestId('campaigns-off')).toBeVisible();
    await expect(page.getByTestId('brought-posts-out')).toHaveCount(0);
    return;
  }

  // another business's link: not listed, and not theirs to change
  const other = randomUUID();
  await query(
    'insert into ours_counted_link (id, "organizationId", code, label, url, "updatedAt") values ($1, $2, $3, $4, $5, now())',
    [other, randomUUID(), other.slice(0, 8), 'Someone else', 'https://someone.example.com/']
  );
  const mine = await (await page.request.get(`${BACKEND}/ours/brought`, { headers })).json();
  expect(mine.organizationId).toBe(org);
  expect(mine.links).toEqual([]);
  expect((await page.request.put(`${BACKEND}/ours/brought/links/${other}`, { headers, data: { organizationId: org, url: 'https://mine.example.com' } })).status()).toBe(404);
  // a tab still showing another business saves nothing
  const elsewhere = await page.request.post(`${BACKEND}/ours/brought/links`, { headers, data: { organizationId: randomUUID(), label: 'Bio', url: 'https://mine.example.com' } });
  expect(elsewhere.status()).toBe(409);
  expect((await query('select id from ours_counted_link where "organizationId" = $1', [org]))).toEqual([]);
  // no posts went out, so there is nothing to answer
  const answer = await page.request.post(`${BACKEND}/ours/brought/answer`, { headers, data: { organizationId: org, month: mine.month, answer: 'yes' } });
  expect(answer.status()).toBe(400);
});
