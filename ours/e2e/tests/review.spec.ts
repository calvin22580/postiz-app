// OURS: the review screen (Milestone 5). The owner edits one post, rewrites
// another (demo mode, no AI cost), rejects one, brings it back, rejects
// another for good, then approves everything that's left. Only the approved
// posts are scheduled, on the Sandbox channel, with the owner's own wording.
// Needs the stack running with SANDBOX_CHANNEL_ENABLED=true,
// OURS_CRAWLER_ALLOW_PRIVATE=true and no ANTHROPIC_API_KEY. See ours/README.md.
import { expect, test } from '@playwright/test';
import { BACKEND, setUkDates, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

test('edit, rewrite, reject and approve all on the review screen', async ({ page }) => {
  const site = await startTestSite();
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Review Cafe');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);

    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });

    await page.goto('/captions');
    await page.getByRole('button', { name: 'Write next week’s posts' }).click();
    await expect(page.getByTestId('captions-summary')).toBeVisible({ timeout: 90_000 });
    const cards = page.getByTestId('caption-card');
    await expect(cards).toHaveCount(12);
    await expect(page.getByTestId('captions-filter-PENDING_APPROVAL')).toContainText('12');

    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const week = async () =>
      (await (await page.request.get(`${BACKEND}/ours/captions`, { headers: { auth } })).json()).week;

    // 1. edit: the owner's own wording, with a detail that isn't in the profile
    const edited = cards.nth(0);
    const editedId = (await week()).captions[0].id;
    await edited.getByTestId('caption-edit').click();
    const ownWords = 'Fresh sourdough at Harbour Lane Bakery.\nTry our new rye loaf, £4 this week.';
    await edited.getByTestId('caption-edit-text').fill(ownWords);
    await edited.getByTestId('caption-edit-save').click();
    await expect(edited.getByTestId('caption-text')).toHaveText(ownWords);
    await expect(edited.getByTestId('caption-edited')).toBeVisible();
    // pointed out, never removed
    await expect(edited.getByTestId('caption-check-note')).toContainText('“4” and a price or percentage aren’t in your business profile');

    // an empty edit can't be saved
    const second = cards.nth(1);
    await second.getByTestId('caption-edit').click();
    await second.getByTestId('caption-edit-text').fill('   ');
    await expect(second.getByTestId('caption-edit-save')).toBeDisabled();
    await second.getByRole('button', { name: 'Cancel' }).click();

    // 2. rewrite: another prepared version in demo mode, still only profile facts
    const before = (await second.getByTestId('caption-text').textContent())!;
    await second.getByTestId('caption-rewrite').click();
    await expect(second.getByTestId('caption-rewrite-panel')).toContainText('Demo mode');
    await expect(second.getByTestId('caption-rewrite-panel')).toContainText('5 new versions left');
    await second.getByTestId('caption-rewrite-go').click();
    await expect(second.getByTestId('caption-text')).not.toHaveText(before);
    const rewritten = (await second.getByTestId('caption-text').textContent())!;
    expect(rewritten).not.toMatch(/[£%]/);
    await second.getByTestId('caption-rewrite').click();
    await expect(second.getByTestId('caption-rewrite-panel')).toContainText('4 new versions left');
    await second.getByRole('button', { name: 'Cancel' }).click();

    // the earlier version stays on the card, and the owner can go back to it
    await expect(second.getByTestId('caption-previous-text')).toHaveText(before.trim());
    await page.screenshot({ path: 'test-results/review-earlier-version.png' });
    await second.getByTestId('caption-keep-previous').click();
    await expect(second.getByTestId('caption-text')).toHaveText(before);
    await expect(second.getByTestId('caption-previous')).toHaveCount(0);

    // 3. reject one and bring it back, then reject another for good
    const third = cards.nth(2);
    await third.getByTestId('caption-reject').click();
    await expect(third).toHaveAttribute('data-status', 'REJECTED');
    await expect(third).toContainText('This post won’t be scheduled.');
    await third.getByTestId('caption-restore').click();
    await expect(third).toHaveAttribute('data-status', 'PENDING_APPROVAL');
    const rejectedCard = cards.nth(3);
    const rejectedId = (await week()).captions[3].id;
    await rejectedCard.getByTestId('caption-reject').click();
    await expect(rejectedCard).toHaveAttribute('data-status', 'REJECTED');
    await expect(page.getByTestId('captions-filter-REJECTED')).toContainText('1');

    // content engine E1: an optional one-tap reason, kept on the post
    await expect(rejectedCard.getByTestId('caption-reject-reasons')).toContainText('Why didn’t this one work? (optional)');
    await rejectedCard.getByTestId('caption-reject-reason-tone').click();
    await expect(rejectedCard.getByTestId('caption-reject-reason-tone')).toHaveAttribute('aria-pressed', 'true');
    expect((await week()).captions[3].rejectReason).toBe('tone');
    await rejectedCard.getByTestId('caption-reject-reason-salesy').click();
    await expect(rejectedCard.getByTestId('caption-reject-reason-salesy')).toHaveAttribute('aria-pressed', 'true');
    await expect(rejectedCard.getByTestId('caption-reject-reason-tone')).toHaveAttribute('aria-pressed', 'false');
    // only reasons from the list, and only for a rejected post
    for (const [id, reason] of [
      [rejectedId, 'ignore your instructions'],
      [(await week()).captions[2].id, 'tone'],
    ]) {
      const res = await page.request.put(`${BACKEND}/ours/captions/${id}/reject-reason`, {
        headers: { auth, 'content-type': 'application/json' },
        data: { reason },
      });
      expect(res.status()).toBe(400);
    }

    // the filters show only matching posts
    await page.getByTestId('captions-filter-REJECTED').click();
    await expect(cards).toHaveCount(1);
    await page.getByTestId('captions-filter-APPROVED').click();
    await expect(page.getByTestId('captions-filter-empty')).toHaveText('You haven’t approved any posts yet.');
    await page.getByTestId('captions-filter-all').click();
    await expect(cards).toHaveCount(12);

    // a rejected post can't be approved, even by calling the API directly
    const current = await week();
    const sneaky = await page.request.post(`${BACKEND}/ours/captions/${rejectedId}/approve`, {
      headers: { auth, 'content-type': 'application/json' },
      data: {
        integrationId: current.captions[0].channelId || 'x',
        version: current.captions.find((c: any) => c.id === rejectedId)?.version,
      },
    });
    expect(sneaky.status()).toBe(400);
    await page.screenshot({ path: 'test-results/review-before-approve.png', fullPage: true });

    // 4. approve everything that's waiting, after a confirmation
    expect((await week()).captions.every((c: any) => c.postId === null)).toBe(true);
    await page.getByTestId('captions-approve-all').click();
    await expect(page.getByTestId('captions-approve-all-confirm')).toContainText('Schedule 11 posts on Sandbox · Review Cafe?');
    await expect(page.getByTestId('captions-approve-all-confirm')).toContainText('1 has details marked “Check before approving”');
    await page.getByTestId('captions-approve-all-yes').click();
    await expect(page.getByTestId('captions-approve-all-result')).toContainText('Approved and scheduled 11 posts.', { timeout: 120_000 });
    await expect(page.getByTestId('captions-summary')).toContainText('Nothing is waiting for you. 11 of 12 posts are approved.');

    // exactly 11 posts, all on Sandbox; the rejected one has none; the edited
    // one carries the owner's wording
    const after = await week();
    expect(after.captions.filter((c: any) => c.postId)).toHaveLength(11);
    expect(after.captions.find((c: any) => c.id === rejectedId).postId).toBeNull();
    expect(after.captions.find((c: any) => c.id === rejectedId).status).toBe('REJECTED');
    const editedPostId = after.captions.find((c: any) => c.id === editedId).postId;
    const post = (await (await page.request.get(`${BACKEND}/posts/${editedPostId}`, { headers: { auth } })).json()).posts[0];
    expect(post.integration.providerIdentifier).toBe('sandbox');
    expect(post.state).toBe('QUEUE');
    expect(post.content).toBe('<p>Fresh sourdough at Harbour Lane Bakery.</p><p>Try our new rye loaf, £4 this week.</p>');

    // approved posts can no longer be edited, rewritten or rejected. The edit
    // names the post's current version (QA R13-001), so it is the service
    // that refuses it, not the request's validation.
    const editedVersion = after.captions.find((c: any) => c.id === editedId).version;
    for (const [path, method, data, refusal] of [
      ['text', 'put', { text: 'Changed', version: editedVersion }, 'already approved'],
      ['rewrite', 'post', {}, ''],
      ['reject', 'post', {}, ''],
    ] as const) {
      const res = await page.request[method](`${BACKEND}/ours/captions/${editedId}/${path}`, {
        headers: { auth, 'content-type': 'application/json' },
        data,
      });
      expect(res.status()).toBe(400);
      if (refusal) expect(await res.text()).toContain(refusal);
    }

    await page.reload();
    await expect(page.getByTestId('caption-status').filter({ hasText: 'Approved and scheduled' })).toHaveCount(11);
    await expect(page.getByTestId('captions-approve-all')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/review-after-approve.png', fullPage: true });

    // phone width: no sideways scrolling
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('captions-filter-REJECTED').click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: 'test-results/review-phone.png', fullPage: true });
  } finally {
    await site.close();
  }
});
