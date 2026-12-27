// OURS (2026-12-24): approving posts by a link. The owner makes a link, and
// someone with no account opens it on their phone, asks for one change and
// approves one post. Needs the usual stack (see captions.spec.ts) started
// with OURS_APPROVAL_LINKS=true, and E2E_APPROVAL_LINKS=on.
import { type BrowserContext, expect, test } from '@playwright/test';
import { BACKEND, setUkDates, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

test.skip(process.env.E2E_APPROVAL_LINKS !== 'on', 'needs OURS_APPROVAL_LINKS=true');

test('someone without an account approves a post by a link, and only by saying yes', async ({ page, browser }) => {
  const site = await startTestSite();
  let phone: BrowserContext | undefined;
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Harbour Lane');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);
    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });
    await page.goto('/captions');
    await page.getByRole('button', { name: 'Write next week’s posts' }).click();
    await expect(page.getByTestId('captions-summary')).toContainText('12 of 12 posts are waiting', { timeout: 90_000 });

    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const captions = async () =>
      (await (await page.request.get(`${BACKEND}/ours/captions`, { headers: { auth } })).json()).week.captions as any[];
    const approved = async () => (await captions()).filter((c) => c.status === 'APPROVED').length;

    // the owner makes a link
    const share = page.getByTestId('share-for-approval');
    await share.getByTestId('share-open').click();
    await share.getByTestId('share-name').fill('Sam from the café');
    // nothing is chosen for them
    await expect(share.getByTestId('share-make')).toBeDisabled();
    await share.getByTestId('share-all').click();
    await share.getByTestId('share-post').last().getByRole('checkbox').uncheck();
    await expect(share.getByTestId('share-summary')).toContainText('without asking you again');
    await expect(share.getByTestId('share-make')).toHaveText('Let them approve these 11 posts');
    await share.screenshot({ path: 'test-results/approval-links-make.png' });
    await share.getByTestId('share-make').click();
    const url = await share.getByTestId('share-url').inputValue();
    const code = await share.getByTestId('share-code').inputValue();
    await share.screenshot({ path: 'test-results/approval-links-made.png' });
    await share.getByTestId('share-done').click();
    await expect(share.getByTestId('approval-link')).toContainText('Not opened yet');

    // a phone with no account. Opening the link asks our API for nothing.
    phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-GB', timezoneId: 'America/New_York' });
    const visitor = await phone.newPage();
    const asked: string[] = [];
    visitor.on('request', (r) => { if (r.url().includes('/ours/')) asked.push(`${r.method()} ${r.url()}`); });
    await visitor.goto(url);
    await expect(visitor.getByTestId('entry-name')).toBeVisible();
    await visitor.waitForTimeout(1500);
    expect(asked).toEqual([]);
    await visitor.screenshot({ path: 'test-results/approval-links-entry.png' });

    // a wrong code shows nothing
    await visitor.getByTestId('entry-name').fill('Sam Lee');
    await visitor.getByTestId('entry-code').fill('2222-2222');
    await visitor.getByTestId('entry-open').click();
    await expect(visitor.getByTestId('entry-error')).toContainText('That code isn’t right');
    await expect(visitor.getByTestId('shared-post')).toHaveCount(0);

    await visitor.getByTestId('entry-code').fill(code.toLowerCase());
    await visitor.getByTestId('entry-open').click();
    const posts = visitor.getByTestId('shared-post');
    await expect(posts).toHaveCount(11);
    await expect(visitor.getByTestId('shared-summary')).toContainText('11 posts are waiting for you');
    // the business's own time, wherever the phone is
    await expect(posts.first()).toContainText(/Monday \d{2}\/\d{2}\/\d{4} at 08:30/);
    await expect(posts.first().locator('img')).toBeVisible();
    await visitor.screenshot({ path: 'test-results/approval-links-posts.png' });

    // pressing Approve asks first; "Not yet" approves nothing
    await posts.first().getByTestId('shared-approve').click();
    await expect(posts.first().getByTestId('shared-confirm')).toContainText('Sandbox · Harbour Lane');
    await expect(posts.first().getByTestId('shared-confirm')).toBeFocused();
    await posts.first().screenshot({ path: 'test-results/approval-links-confirm.png' });
    await posts.first().getByRole('button', { name: 'Not yet' }).click();
    expect(await approved()).toBe(0);

    // a change
    await posts.nth(1).getByTestId('shared-ask').click();
    await posts.nth(1).getByTestId('shared-note').fill('Please mention the car park');
    await posts.nth(1).getByTestId('shared-send').click();
    await expect(posts.nth(1).getByTestId('shared-change')).toContainText('It hasn’t been changed yet');
    expect(await approved()).toBe(0);

    // the owner changes the first post meanwhile: the yes isn't for that
    const [first] = await captions();
    const edit = await page.request.put(`${BACKEND}/ours/captions/${first.id}/text`, {
      headers: { auth, 'content-type': 'application/json' }, data: { text: 'Fresh rolls from 9am.', version: first.version },
    });
    expect(edit.ok(), await edit.text()).toBeTruthy();
    await posts.first().getByTestId('shared-approve').click();
    await posts.first().getByTestId('shared-yes').click();
    await expect(posts.first().getByRole('alert')).toContainText('changed after you opened it');
    expect(await approved()).toBe(0);
    // nor can they approve the new words, or read them, until the owner shares them
    await expect(posts.first()).toHaveAttribute('data-state', 'changed');
    await expect(posts.first().getByTestId('shared-text')).toHaveCount(0);
    await expect(posts.first().getByTestId('shared-approve')).toHaveCount(0);
    await posts.first().screenshot({ path: 'test-results/approval-links-changed.png' });
    await page.reload();
    const again = page.getByTestId('approval-changed');
    await expect(again).toContainText('Fresh rolls from 9am.');
    await expect(again).toContainText('to Sandbox · Harbour Lane');
    await expect(again).toContainText('can’t approve it until you share the new version.');
    await expect(again).toContainText('Its picture may have changed too');
    await expect(again.getByTestId('approval-share-again')).toBeDisabled();
    await again.getByTestId('share-again-post').getByRole('checkbox').check();
    await expect(again.getByTestId('share-summary')).toContainText('without asking you again');
    await page.getByTestId('approval-link-posts').getByText('The 11 posts on this link').click();
    await share.screenshot({ path: 'test-results/approval-links-share-again.png' });
    await again.getByTestId('approval-share-again').click();
    await expect(again).toHaveCount(0);
    expect(await approved()).toBe(0);
    await visitor.reload();
    await visitor.getByTestId('entry-name').fill('Sam Lee');
    await visitor.getByTestId('entry-code').fill(code);
    await visitor.getByTestId('entry-open').click();
    await expect(posts.first().getByTestId('shared-text')).toHaveText('Fresh rolls from 9am.');

    // now a yes to what is on screen
    await expect(posts.first().locator('img')).toBeVisible();
    await posts.first().getByTestId('shared-approve').click();
    await posts.first().getByTestId('shared-yes').click();
    await expect(posts.first().getByTestId('shared-approved')).toContainText('Approved by Sam Lee');
    await posts.first().screenshot({ path: 'test-results/approval-links-approved.png' });
    const after = await captions();
    expect(after.filter((c) => c.status === 'APPROVED').map((c) => c.id)).toEqual([first.id]);
    const post = (await (await page.request.get(`${BACKEND}/posts/${after[0].postId}`, { headers: { auth } })).json()).posts[0];
    expect(post.state).toBe('QUEUE');
    expect(post.integration.providerIdentifier).toBe('sandbox');

    // neither the token nor the code was ever part of an address
    const token = url.split('#')[1];
    expect(asked.length).toBeGreaterThan(0);
    for (const request of asked) {
      expect(request).toMatch(/^(POST|OPTIONS) /);
      expect(request).not.toContain(token);
      expect(request).not.toContain(code);
      expect(request).not.toContain(code.replace('-', ''));
    }
    // nothing answers a plain visit, and other businesses' screens stay shut
    for (const path of ['open', 'approve', 'picture', 'change']) {
      expect((await visitor.request.get(`${BACKEND}/ours/approve-by-link/${path}`)).status()).toBe(404);
      expect((await visitor.request.post(`${BACKEND}/ours/approve-by-link/${path}`, { data: { token } })).status()).toBe(403);
    }
    expect((await visitor.request.get(`${BACKEND}/ours/approval-links`)).ok()).toBeFalsy();

    // the owner sees who said what
    await page.reload();
    const link = page.getByTestId('approval-link');
    await expect(link).toContainText('1 approved, 1 to change');
    await expect(link.getByTestId('approval-change')).toContainText('Please mention the car park');
    await expect(page.getByTestId('captions-summary')).toContainText('11 of 12 posts are waiting');
    await share.scrollIntoViewIfNeeded();
    await share.screenshot({ path: 'test-results/approval-links-answers.png' });

    // the owner approves a post while they're still typing: they're told
    await posts.nth(3).getByTestId('shared-ask').click();
    await posts.nth(3).getByTestId('shared-note').fill('Wait, not this one');
    const [, , , fourth] = await captions();
    const { channels } = await (await page.request.get(`${BACKEND}/ours/captions/channels`, { headers: { auth } })).json();
    const own = await page.request.post(`${BACKEND}/ours/captions/${fourth.id}/approve`, {
      headers: { auth, 'content-type': 'application/json' }, data: { integrationId: channels[0].id, version: fourth.version },
    });
    expect(own.ok(), await own.text()).toBeTruthy();
    await posts.nth(3).getByTestId('shared-send').click();
    await expect(posts.nth(3).getByRole('alert')).toContainText('Your request wasn’t sent');
    await expect(posts.nth(3).getByTestId('shared-approved')).toBeVisible();

    // the owner rejects one while they're reading it: it goes, and they're told
    const { id: third } = (await captions())[2];
    const no = await page.request.post(`${BACKEND}/ours/captions/${third}/reject`, {
      headers: { auth, 'content-type': 'application/json' }, data: {},
    });
    expect(no.ok(), await no.text()).toBeTruthy();
    await posts.nth(2).getByTestId('shared-approve').click();
    await posts.nth(2).getByTestId('shared-yes').click();
    await expect(posts).toHaveCount(10);
    await expect(visitor.getByTestId('shared-gone')).toContainText('isn’t on this link any more');

    // switched off, the open page can do nothing more
    await link.getByTestId('approval-link-stop').click();
    await expect(link).toHaveAttribute('data-state', 'stopped');
    await posts.nth(3).getByTestId('shared-approve').click();
    await posts.nth(3).getByTestId('shared-yes').click();
    await expect(posts.nth(3).getByRole('alert')).toContainText('doesn’t work any more');
    expect(await approved()).toBe(2);
  } finally {
    await phone?.close();
    await site.close();
  }
});
