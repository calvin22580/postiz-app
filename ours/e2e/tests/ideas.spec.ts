// OURS (2026-12-27): ideas and saved words. The owner jots down an idea with a
// photo, saves a caption and a hashtag group, makes a post from the idea in the
// usual editor and adds the saved words to it, on a computer and on a phone.
// Needs the stack running with OURS_IDEAS=true, SANDBOX_CHANNEL_ENABLED=true
// and OURS_BILLING_MODE=test. Skips itself when ideas are off. See ours/README.md.
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';

// one orange pixel
const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64'
);

const authOf = async (page: Page) => ({ auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value });

const addSandbox = async (page: Page) => {
  await page.getByText('Sandbox (test only, never publishes)').first().click();
  await page.fill('input[name="name"]', 'E2E Cafe');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForURL(/added=sandbox/);
};

const start = async (page: Page) => {
  await signUp(page);
  const headers = await authOf(page);
  const answer = await (await page.request.get(`${BACKEND}/ours/ideas`, { headers })).json();
  test.skip(!answer.on, 'ideas are off');
  await addSandbox(page);
  const upload = await page.request.post(`${BACKEND}/media/upload-simple`, {
    headers,
    multipart: { file: { name: 'roof.png', mimeType: 'image/png', buffer: PHOTO } },
  });
  expect(upload.ok(), await upload.text()).toBeTruthy();
  return headers;
};

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

for (const [device, viewport] of [
  ['computer', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`an idea becomes a post with saved words in it, on a ${device}`, async ({ page }) => {
    const headers = await start(page);
    await page.setViewportSize(viewport);
    const picture = (name: string) => page.screenshot({ path: `test-results/ideas-${device}-${name}.png` });

    // jot it down, with a photo
    await page.goto('/ideas');
    await expect(page.getByText('Your ideas will wait here')).toBeVisible();
    await picture('empty');
    const text = 'New slate roof in Ely <done> & dusted\n\nAsk us for a quote';
    await page.getByLabel('Your idea').fill(text);
    await page.getByRole('button', { name: 'Add photos or videos' }).click();
    await page.locator('img[src*="/uploads/"]').first().click({ position: { x: 8, y: 8 } });
    await page.getByRole('button', { name: /Add selected media/i }).click();
    await expect(page.getByRole('button', { name: 'Take off photo or video 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Save idea' }).click();
    const idea = page.getByTestId('idea');
    await expect(idea).toHaveCount(1);
    await expect(idea).toContainText('New slate roof in Ely <done> & dusted');
    await expect(idea.locator('img')).toHaveCount(1);
    await expect(page.getByLabel('Your idea')).toHaveValue('');
    await noSidewaysScroll(page);
    await picture('ideas');

    // keep a caption and a hashtag group
    await page.getByRole('button', { name: 'Captions', exact: true }).click();
    await page.getByRole('button', { name: 'New caption' }).click();
    await page.getByLabel('Caption').fill('Call us on 01353 000000.\nWe answer every day.');
    await page.getByLabel(/^Name/).fill('How to book');
    await page.getByRole('button', { name: 'Save caption' }).click();
    await expect(page.getByTestId('saved-words').filter({ visible: true })).toContainText('How to book');
    await page.getByRole('button', { name: 'Hashtags', exact: true }).click();
    await page.getByRole('button', { name: 'New hashtag group' }).click();
    await page.getByLabel('Hashtags', { exact: true }).last().fill('roofing, slate-repairs #Ely ely local builder');
    await expect(page.getByText('That’s 6 hashtags')).toHaveCount(0);
    await expect(page.getByTestId('saved-words-hashtags').getByRole('listitem')).toHaveCount(5);
    await picture('hashtags-form');
    await page.getByRole('button', { name: 'Save hashtags' }).click();
    await expect(page.getByTestId('saved-words').filter({ visible: true })).toContainText('#slaterepairs');
    await noSidewaysScroll(page);

    // make the post
    await page.getByRole('button', { name: 'Ideas', exact: true }).click();
    await idea.getByRole('button', { name: 'Make a post' }).click();
    const post = page.locator('[contenteditable=true]').first();
    await expect(post).toContainText('New slate roof in Ely <done> & dusted');
    await page.getByRole('button', { name: 'Saved words' }).first().click();
    const picker = page.getByTestId('saved-words-picker');
    await expect(picker).toContainText('How to book');
    await picture('picker');
    await picker.getByRole('button', { name: /How to book/ }).click();
    await expect(picker).toBeHidden();
    await page.getByRole('button', { name: 'Saved words' }).first().click();
    await picker.getByRole('button', { name: /#roofing/ }).click();
    await expect(post).toContainText('#slaterepairs');
    await picture('editor');

    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/posts'));
    if (device === 'phone') {
      // a phone keeps Schedule under Post
      await page.getByRole('button', { name: 'Post', exact: true }).click();
      await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    } else {
      await page.locator('button.btnSub').filter({ hasText: /^Schedule$/ }).click({ position: { x: 40, y: 22 } });
    }
    const response = await saved;
    expect(response.status(), await response.text()).toBeLessThan(300);
    const [{ postId }] = await response.json();
    await expect(page.getByTestId('idea-made')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Already made into posts' })).toBeVisible();
    await expect(idea.getByRole('button', { name: 'Make another post' })).toBeVisible();
    await picture('made');

    const [{ content, image }] = await query('SELECT content, image FROM "Post" WHERE id = $1', [postId]);
    expect(content).toBe(
      '<p>New slate roof in Ely &lt;done&gt; &amp; dusted</p><p></p><p>Ask us for a quote</p><p></p>' +
        '<p>Call us on 01353 000000.</p><p>We answer every day.</p><p></p>' +
        '<p>#roofing #slaterepairs #Ely #local #builder</p>'
    );
    expect(JSON.parse(image)).toHaveLength(1);

    // delete the idea; its post stays
    await idea.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete idea' }).click();
    await expect(idea).toHaveCount(0);
    expect((await page.request.get(`${BACKEND}/posts/${postId}`, { headers })).ok()).toBeTruthy();
  });
}

test('one business never sees or changes another’s ideas and saved words', async ({ page, browser }) => {
  await signUp(page);
  const mine = await authOf(page);
  const answer = await (await page.request.get(`${BACKEND}/ours/ideas`, { headers: mine })).json();
  test.skip(!answer.on, 'ideas are off');
  const id = crypto.randomUUID();
  const save = (who: Page, headers: { auth: string }, path: string, data: object) =>
    who.request.put(`${BACKEND}/ours${path}/${id}`, { headers, data });
  const idea = { organizationId: answer.organizationId, text: 'Mine', mediaIds: [] };
  const words = { organizationId: answer.organizationId, kind: 'CAPTION', name: '', text: 'Mine' };
  // sent twice, saved once
  for (let i = 0; i < 2; i++) {
    expect((await save(page, mine, '/ideas', idea)).ok()).toBeTruthy();
    expect((await save(page, mine, '/saved-words', words)).ok()).toBeTruthy();
  }

  const other = await browser.newContext();
  const theirs = await other.newPage();
  await signUp(theirs);
  const headers = await authOf(theirs);
  const { organizationId } = await (await theirs.request.get(`${BACKEND}/ours/ideas`, { headers })).json();
  // the id is taken, and so is anything written while the other business was showing
  for (const shown of [{ organizationId }, {}]) {
    expect((await save(theirs, headers, '/ideas', { ...idea, ...shown, text: 'Taken' })).status()).toBe(409);
    expect((await save(theirs, headers, '/saved-words', { ...words, ...shown, text: 'Taken' })).status()).toBe(409);
  }
  expect((await theirs.request.post(`${BACKEND}/ours/ideas/${id}/used`, { headers })).status()).toBe(404);
  await theirs.request.delete(`${BACKEND}/ours/ideas/${id}`, { headers });
  await theirs.request.delete(`${BACKEND}/ours/saved-words/${id}`, { headers });
  expect((await (await theirs.request.get(`${BACKEND}/ours/ideas`, { headers })).json()).ideas).toEqual([]);

  expect((await (await page.request.get(`${BACKEND}/ours/ideas`, { headers: mine })).json()).ideas).toMatchObject([
    { id, text: 'Mine', usedAt: null },
  ]);
  expect((await (await page.request.get(`${BACKEND}/ours/saved-words`, { headers: mine })).json()).words).toMatchObject([
    { id, text: 'Mine' },
  ]);
  await other.close();
});

test('a save that may not have gone through never counts as a post, and nothing half-written is lost', async ({ page }) => {
  await start(page);
  await page.goto('/ideas');
  const text = page.getByLabel('Your idea');
  await text.fill('First');
  await page.getByRole('button', { name: 'Save idea' }).click();
  const idea = page.getByTestId('idea');
  await expect(idea).toHaveCount(1);

  // half-written, while looking at another tab and while the list can't be read
  await text.fill('Half written');
  await page.getByRole('button', { name: 'Captions', exact: true }).click();
  await page.getByRole('button', { name: 'Ideas', exact: true }).click();
  await expect(text).toHaveValue('Half written');
  await page.route('**/ours/ideas', (route) => route.fulfill({ status: 503, body: '{}' }));
  await idea.getByRole('button', { name: 'Change' }).click();
  await page.getByTestId('idea-change').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('We couldn’t load what you’ve saved.').filter({ visible: true })).toBeVisible();
  await expect(text).toHaveValue('Half written');
  await page.unroute('**/ours/ideas');

  // no answer from the server: the editor says so, and the idea stays as it was
  await page.route('**/posts', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, body: '{}' }) : route.continue()
  );
  await idea.getByRole('button', { name: 'Make a post' }).click();
  await expect(page.locator('[contenteditable=true]').first()).toContainText('First');
  await page.locator('button.btnSub').filter({ hasText: /^Schedule$/ }).click({ position: { x: 40, y: 22 } });
  await expect(page.getByText('Unconfirmed').first()).toBeVisible();
  await page.getByText('Post Preview').locator('xpath=following-sibling::*').locator('svg').click();
  await page.getByRole('button', { name: 'Close without saving' }).click();
  await expect(page.getByText('Create Post')).toBeHidden();
  await expect(idea.getByRole('button', { name: 'Make a post' })).toBeVisible();
  await expect(page.getByTestId('idea-made')).toHaveCount(0);
});
