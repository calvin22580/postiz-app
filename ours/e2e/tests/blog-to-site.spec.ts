// OURS: an approved blog post goes to the owner's connected WordPress site
// (B2): published on its date or saved there as a draft, only in the version
// they saw, and only once. The WordPress site is a stand-in on localhost
// (fixtures/test.wordpress.ts, which also says how to use a throwaway one).
// Run against a stack, orchestrator included, started with
// OURS_BLOG_POSTS=true, OURS_BLOG_TO_SITE=true, DISABLE_SSRF_PROTECTION=true
// (for the localhost site), OURS_CRAWLER_ALLOW_PRIVATE=true and no
// ANTHROPIC_API_KEY:
//   E2E_BLOG_TO_SITE=on pnpm exec playwright test blog-to-site
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';
import { startTestWordpress } from './fixtures/test.wordpress';

test.skip(
  process.env.E2E_BLOG_TO_SITE !== 'on',
  'needs a stack started with OURS_BLOG_TO_SITE=true (set E2E_BLOG_TO_SITE=on)'
);

// signed in, with a blog post waiting for approval
const waitingBlogPost = async (page: Page, siteUrl: string) => {
  await signUp(page);
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
  const headers = { auth, 'content-type': 'application/json' };
  await page.goto('/business-profile');
  await page.getByLabel('Your website address').fill(siteUrl);
  await page.getByRole('button', { name: 'Read my website' }).click();
  await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });
  await page.goto('/captions');
  await page.getByTestId('blog-write-go').click();
  await expect(page.getByTestId('blog-post')).toHaveAttribute('data-status', 'PENDING_APPROVAL', { timeout: 90_000 });
  return headers;
};

// a title of its own, so its posts can be told apart on a shared site
const editTitle = async (page: Page, title: string) => {
  await page.getByTestId('blog-edit').click();
  await page.getByTestId('blog-edit-title').fill(title);
  await page.getByTestId('blog-edit-save').click();
  await expect(page.getByTestId('blog-title')).toHaveText(title);
};

const connectWordpress = async (
  page: Page,
  headers: Record<string, string>,
  site: { url: string; username: string; password: string }
) => {
  const { url: state } = await (await page.request.get(`${BACKEND}/integrations/social/wordpress`, { headers })).json();
  const code = Buffer.from(JSON.stringify({ domain: site.url, username: site.username, password: site.password })).toString('base64');
  const res = await page.request.post(`${BACKEND}/integrations/social-connect/wordpress`, {
    headers,
    data: { state, code, timezone: '0' },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
};

const calendarPosts = (title: string) =>
  query<{ id: string; group: string; state: string }>(
    `select id, "group", state from "Post" where settings like '%' || $1 || '%' and "deletedAt" is null`,
    [title]
  );

test('publishes the approved version on its date, and only the version the owner saw', async ({ page }) => {
  const site = await startTestSite();
  const wordpress = await startTestWordpress();
  const title = `Sourdough Saturdays ${Date.now()}`;
  try {
    const headers = await waitingBlogPost(page, site.url);
    // nothing connected: copy and paste, with how to connect a website
    await expect(page.getByTestId('blog-site-connect')).toContainText('Is your website built with WordPress?');
    await expect(page.getByTestId('blog-approve')).toHaveText('Approve');

    await connectWordpress(page, headers, wordpress);
    await page.reload();
    await editTitle(page, title);
    await expect(page.getByTestId('blog-site-publish')).toBeChecked();
    await expect(page.getByTestId('blog-site-summary')).toContainText(`goes live on ${wordpress.url.replace(/^https?:\/\//, '')}`);
    await expect(page.getByTestId('blog-approve')).toHaveText('Approve and schedule');
    await page.getByTestId('blog-panel').screenshot({ path: 'test-results/blog-site-choose.png' });

    // changed in another tab since this page showed it: nothing is approved
    const { posts } = await (await page.request.get(`${BACKEND}/ours/blog-posts`, { headers })).json();
    const { id, version, description, body } = posts[0];
    const elsewhere = `${body}\n\nWe also bake to order.`;
    const edit = await page.request.put(`${BACKEND}/ours/blog-posts/${id}/words`, {
      headers,
      data: { title, description, body: elsewhere, version },
    });
    expect(edit.ok()).toBeTruthy();
    await page.getByTestId('blog-approve').click();
    await expect(page.getByTestId('blog-error')).toContainText('changed after you opened this page');
    expect(await calendarPosts(title)).toHaveLength(0);
    await page.getByTestId('blog-expand').click();
    await expect(page.getByTestId('blog-body')).toContainText('We also bake to order.');

    // the same for an edit started before the other tab's change
    const stale = await page.request.put(`${BACKEND}/ours/blog-posts/${id}/words`, {
      headers,
      data: { title, description, body, version },
    });
    expect(stale.status()).toBe(409);

    await page.getByTestId('blog-approve').click();
    const status = page.getByTestId('blog-site-status');
    await expect(status).toHaveAttribute('data-state', 'SCHEDULED');
    await expect(status).toContainText('Goes live on');
    // the button they pressed has gone: the keyboard goes on from the post
    await expect(page.getByTestId('blog-post')).toBeFocused();
    await expect(page.getByTestId('blog-send-open')).toHaveCount(0);
    await page.getByTestId('blog-panel').screenshot({ path: 'test-results/blog-site-scheduled.png' });
    const [scheduled, ...others] = await calendarPosts(title);
    expect(others).toHaveLength(0);
    // nothing on the website before its date
    expect(await wordpress.posts(title)).toHaveLength(0);

    // sending it again adds nothing, from this page or an old one
    const now = await (await page.request.get(`${BACKEND}/ours/blog-posts`, { headers })).json();
    const sendAgain = async (seen: string) =>
      (
        await page.request.post(`${BACKEND}/ours/blog-posts/${id}/send`, {
          headers,
          data: { version: seen, integrationId: now.sites.channels[0].id, draft: true },
        })
      ).status();
    expect(await sendAgain(now.posts[0].version)).toBe(400);
    expect(await sendAgain(version)).toBe(409);
    expect(await calendarPosts(title)).toHaveLength(1);

    // its date comes (moved to now in the calendar)
    const moved = await page.request.put(`${BACKEND}/posts/${scheduled.id}/date`, {
      headers,
      data: { date: new Date().toISOString().slice(0, 19), action: 'schedule' },
    });
    expect(moved.ok(), await moved.text()).toBeTruthy();
    await expect.poll(async () => (await wordpress.posts(title)).length, { timeout: 120_000 }).toBe(1);
    const [published] = await wordpress.posts(title);
    expect(published.status).toBe('publish');
    expect(published.content.rendered).toContain('We also bake to order.');
    expect(published.content.rendered).toContain('<h2>');
    await page.reload();
    await expect(status).toHaveAttribute('data-state', 'SENT', { timeout: 60_000 });
    await expect(page.getByTestId('blog-site-link')).toHaveAttribute('href', published.link);
    await expect(page.getByTestId('blog-site-edited')).toHaveCount(0);
    await page.getByTestId('blog-panel').screenshot({ path: 'test-results/blog-site-published.png' });
  } finally {
    await wordpress.close();
    await site.close();
  }
});

test('an approved post can be sent later, and saved on the website as a draft', async ({ page }) => {
  const site = await startTestSite();
  const wordpress = await startTestWordpress();
  const title = `Cakes to order ${Date.now()}`;
  try {
    const headers = await waitingBlogPost(page, site.url);
    await editTitle(page, title);
    await page.getByTestId('blog-approve').click();
    await expect(page.getByTestId('blog-status')).toHaveText('Approved');
    await expect(page.getByTestId('blog-copy')).toBeVisible();
    await expect(page.getByTestId('blog-site-status')).toHaveCount(0);
    expect(await calendarPosts(title)).toHaveLength(0);

    await connectWordpress(page, headers, wordpress);
    await page.reload();
    await page.getByTestId('blog-send-open').click();
    await page.getByTestId('blog-send').click();
    const status = page.getByTestId('blog-site-status');
    await expect(status).toHaveAttribute('data-state', 'SCHEDULED');

    // taken out of the calendar before its date: it can be sent again
    const [scheduled] = await calendarPosts(title);
    expect((await page.request.delete(`${BACKEND}/posts/${scheduled.group}`, { headers })).ok()).toBeTruthy();
    await page.reload();
    await expect(status).toHaveAttribute('data-state', 'REMOVED');
    await page.getByTestId('blog-send-open').click();
    await page.getByTestId('blog-site-draft').check();
    await expect(page.getByTestId('blog-site-date')).toHaveCount(0);
    await page.getByTestId('blog-panel').screenshot({ path: 'test-results/blog-site-draft.png' });
    await page.getByTestId('blog-send').click();
    // the screen looks again by itself until it is there
    await expect(status).toHaveAttribute('data-state', 'SENT', { timeout: 120_000 });
    await expect(status).toContainText('as a draft');
    const saved = await wordpress.posts(title);
    expect(saved.map((p) => p.status)).toEqual(['draft']);
    await page.getByTestId('blog-panel').screenshot({ path: 'test-results/blog-site-draft-saved.png' });
  } finally {
    await wordpress.close();
    await site.close();
  }
});
