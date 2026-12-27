// OURS: "How your posts did" (OURS_POST_RESULTS). Every post and channel, the
// best first and compared with the period before, on a computer and a phone.
// A number we don't have says "We don't know", never 0; X says why it has
// none; and Sandbox posts are labelled and never sit beside real ones.
// No platform is contacted: the "real" channels, posts and numbers are rows
// added to the local database, and the numbers count as just checked.
// Run against a stack started with OURS_POST_RESULTS=true and
// SANDBOX_CHANNEL_ENABLED=true (E2E_DATABASE_URL if it isn't the default one):
//   E2E_POST_RESULTS=on pnpm exec playwright test post-results
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
let made = 0;

const insert = (table: string, row: Record<string, unknown>) => {
  const keys = Object.keys(row);
  return query(
    `insert into "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(row)
  );
};

const addChannel = async (organizationId: string, providerIdentifier: string, name: string, more: Record<string, unknown> = {}) => {
  const id = `e2e-${providerIdentifier}-${Date.now()}-${++made}`;
  await insert('Integration', {
    id,
    internalId: `${Date.now()}${made}`,
    organizationId,
    name,
    providerIdentifier,
    type: 'social',
    token: 'e2e-never-used',
    updatedAt: new Date(),
    createdAt: new Date(Date.now() + made),
    ...more,
  });
  return id;
};

type Numbers = Partial<Record<'views' | 'likes' | 'comments' | 'shares' | 'clicks', number>>;
const addPost = async (
  organizationId: string,
  integrationId: string,
  days: number,
  content: string,
  // null: asked, and nothing reported; undefined: not asked yet
  numbers: Numbers | null | undefined,
  more: Record<string, unknown> = {}
) => {
  const id = `e2e-post-${Date.now()}-${++made}`;
  const at = ago(days);
  await insert('Post', {
    id,
    state: 'PUBLISHED',
    publishDate: at,
    publishedAt: at,
    organizationId,
    integrationId,
    content: `<p>${content}</p>`,
    group: `group-${id}`,
    releaseId: `release-${id}`,
    releaseURL: `https://example.test/${id}`,
    image: '[]',
    updatedAt: at,
    ...more,
  });
  if (numbers === undefined) return id;
  await insert('ours_post_result', {
    id: `result-${id}`,
    organizationId,
    postId: id,
    releaseId: `release-${id}`,
    checkedAt: new Date(),
    measuredAt: numbers ? new Date() : null,
    updatedAt: new Date(),
    ...(numbers || {}),
  });
  return id;
};

const headersOf = async (page: Page) => ({ auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.beforeEach(() => {
  test.skip(process.env.E2E_POST_RESULTS !== 'on', 'needs a stack started with OURS_POST_RESULTS=true (set E2E_POST_RESULTS=on)');
});

test('every post and channel, the best first, and never a made-up 0', async ({ page }) => {
  await signUp(page);
  const headers = await headersOf(page);

  // nothing connected yet
  await page.goto('/post-results');
  await expect(page.getByTestId('post-results-heading')).toHaveText('How your posts did');
  await expect(page.getByTestId('post-results-empty')).toContainText('Connect a channel first');
  await expect(page.locator('a[href="/post-results"]').filter({ hasText: 'Results' }).first()).toBeVisible();

  const org = (await (await page.request.get(`${BACKEND}/ours/post-results`, { headers })).json()).organizationId;
  const instagram = await addChannel(org, 'instagram', 'Copper Kettle Café');
  const facebook = await addChannel(org, 'facebook', 'The Copper Kettle');
  const bluesky = await addChannel(org, 'bluesky', 'copperkettle.example');
  const x = await addChannel(org, 'x', 'Copper Kettle');
  await addChannel(org, 'discord', 'Kettle regulars');
  const photo = (name: string) => ({ image: JSON.stringify([{ id: name, path: `${process.env.E2E_PHOTOS || 'http://localhost:4200'}/${name}.jpg` }]) });

  await page.reload();
  await expect(page.getByTestId('post-results-empty')).toContainText('Nothing went out in the last 30 days');

  await addPost(org, instagram, 3, 'Chocolate cake is back on the counter from Saturday. First come, first served.', { views: 1840, likes: 126, comments: 14, shares: 9 }, photo('cake-1'));
  await addPost(org, facebook, 5, 'We’re open until 6pm on Thursdays now, so there’s time for a cuppa after work.', { views: 960, likes: 48, comments: 11, shares: 6, clicks: 37 }, photo('cafe-1'));
  await addPost(org, bluesky, 6, 'What should our January soup be? Leek and potato, or carrot and coriander?', { likes: 12, comments: 19, shares: 2 });
  await addPost(org, instagram, 9, 'A quiet corner, a good book and a pot of tea.', { views: 1120, likes: 71, comments: 3, shares: 2 }, photo('mug-1'));
  await addPost(org, facebook, 12, 'Our cooked breakfast is now served until noon.', { views: 540, likes: 17, comments: 0, shares: 1, clicks: 12 }, photo('plate-1'));
  await addPost(org, x, 2, 'Fresh scones at 10.', null);
  const waiting = await addPost(org, facebook, 0.1, 'Thank you for a lovely year. We’re back on 2 January.', null);
  await addPost(org, instagram, 35, 'Mince pies are here.', { views: 1510, likes: 88, comments: 9, shares: 5 });
  await addPost(org, facebook, 40, 'Our Christmas opening hours.', { views: 1210, likes: 31, comments: 4, shares: 8, clicks: 22 });

  await page.reload();
  const posts = page.getByTestId('post-results-post');
  await expect(posts).toHaveCount(7);
  await expect(posts.first()).toContainText('Chocolate cake');
  await expect(posts.first().getByTestId('number-likes')).toContainText('126');
  await expect(posts.first().getByTestId('number-clicks')).toContainText('We don’t know');
  // a real 0 is a 0, and a missing number isn't
  await expect(posts.filter({ hasText: 'cooked breakfast' }).getByTestId('number-comments').locator('dd')).toHaveText('0');
  await expect(posts.filter({ hasText: 'January soup' }).getByTestId('number-views')).toContainText('We don’t know');
  // X has no numbers at all, so it shows none and its channel says why
  await expect(posts.filter({ hasText: 'Fresh scones' }).getByTestId('number-likes')).toHaveCount(0);
  const channels = page.getByTestId('post-results-channel');
  await expect(channels.filter({ hasText: 'X · 1 post' })).toContainText('charges');
  await expect(channels.filter({ hasText: 'Kettle regulars' })).toContainText('doesn’t give us numbers for posts');

  await expect(page.getByTestId('post-results-posts')).toContainText('Up from 2');
  await expect(page.getByTestId('post-results-likes')).toContainText('274');
  await expect(page.getByTestId('post-results-likes')).toContainText('Up from 119');
  await expect(page.getByTestId('post-results-likes')).toContainText('From 5 of 6 posts');
  // views aren't added up across platforms
  await expect(page.getByTestId('post-results-views')).toContainText('see them for each channel');
  await expect(posts.filter({ hasText: 'lovely year' })).toContainText('We don’t know its numbers yet');
  await page.screenshot({ path: 'test-results/post-results.png', fullPage: true });

  // sorting, one channel (with its views), another period
  await page.getByTestId('post-results-sort').selectOption('comments');
  await expect(posts.first()).toContainText('January soup');
  await page.getByTestId('post-results-pick').filter({ hasText: 'Copper Kettle Café' }).click();
  await expect(posts).toHaveCount(2);
  await expect(page.getByTestId('post-results-views')).toContainText('2,960');
  await expect(page.getByTestId('post-results-views')).toContainText('Up from 1,510');
  await page.getByTestId('post-results-all').click();
  await page.getByTestId('post-results-days-90').click();
  await expect(posts).toHaveCount(9);
  await expect(page.getByTestId('post-results-compared')).toContainText('nothing to compare with yet');

  // phone width: no sideways scrolling
  await page.getByTestId('post-results-days-30').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(posts).toHaveCount(7);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'test-results/post-results-phone.png', fullPage: true });

  // the answer never holds a token, and says null where we don't know
  const answer = await page.request.get(`${BACKEND}/ours/post-results?sort=newest`, { headers });
  const text = await answer.text();
  expect(text).not.toContain('e2e-never-used');
  expect(JSON.parse(text).list.find((p: { id: string }) => p.id === waiting)).toMatchObject({ views: null, likes: null, clicks: null });

  // another business sees none of it
  await page.context().clearCookies();
  await signUp(page);
  const other = await (await page.request.get(`${BACKEND}/ours/post-results?channel=${instagram}`, { headers: await headersOf(page) })).json();
  expect(other).toMatchObject({ channel: null, channels: [], list: [], posts: { value: 0 } });
});

test('Sandbox posts are labelled, and go once there is a real one', async ({ page }) => {
  await signUp(page);
  await page.getByText('Sandbox (test only, never publishes)').first().click();
  await page.fill('input[name="name"]', 'Results Cafe');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForURL(/added=sandbox/);
  const answer = await (await page.request.get(`${BACKEND}/ours/post-results`, { headers: await headersOf(page) })).json();
  const org = answer.organizationId;
  const [{ id: sandbox }] = await query<{ id: string }>(
    `select id from "Integration" where "organizationId" = $1 and "providerIdentifier" = 'sandbox'`,
    [org]
  );
  // the page asks for its numbers by itself, and shows them without a reload
  await addPost(org, sandbox, 1, 'A test post.', undefined);
  await page.goto('/post-results');
  await expect(page.getByTestId('post-results-checking')).toContainText('still getting some of your numbers');
  await expect(page.getByTestId('post-results-post').getByTestId('number-likes').locator('dd')).toHaveText(/^\d/, { timeout: 20_000 });
  await expect(page.getByTestId('post-results-checking')).toBeEmpty();
  await expect(page.getByTestId('post-results-simulated')).toContainText('nobody saw these posts');
  await expect(page.getByTestId('post-results-post')).toHaveCount(1);

  const facebook = await addChannel(org, 'facebook', 'Harbour Lane Page');
  await addPost(org, facebook, 1, 'A real post.', { views: 12, likes: 2 });
  await page.reload();
  await expect(page.getByTestId('post-results-post')).toHaveCount(1);
  await expect(page.getByTestId('post-results-post')).toContainText('A real post.');
  await expect(page.getByTestId('post-results-simulated')).toHaveCount(0);
});
