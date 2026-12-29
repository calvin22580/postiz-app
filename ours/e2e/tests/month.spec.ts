// OURS: a hands-off month. The owner presses one button, looks through four
// weeks of posts, turns one idea down, plays a video and approves the rest
// together on the Sandbox channel, then tells us about a day they are closed. Needs the stack running with
// OURS_MONTH=true, OURS_MONTH_IN_TRIAL=true, SANDBOX_CHANNEL_ENABLED=true, OURS_BILLING_MODE=test,
// OURS_CRAWLER_ALLOW_PRIVATE=true, ffmpeg installed and no ANTHROPIC_API_KEY
// (sample posts, no AI cost). Skips itself when the month is off. See
// ours/README.md.
import { expect, test } from '@playwright/test';
import { BACKEND, setUkDates, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

test('writes a month of posts and schedules what the owner approves together', async ({ page }) => {
  const site = await startTestSite();
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const read = async () => {
      const res = await page.request.get(`${BACKEND}/ours/month`, { headers: { auth } });
      expect(res.ok()).toBe(true);
      return res.json();
    };
    test.skip(!(await read()).enabled, 'the hands-off month is off (OURS_MONTH)');

    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Month Bakery');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);

    // without a profile, the screen sends the owner to set one up
    await expect(page.locator('a[href="/month"]').first()).toBeAttached();
    await page.goto('/month');
    await page.getByRole('link', { name: 'Tell us about your business' }).click();
    await page.waitForURL(/\/business-profile/);
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });

    await page.goto('/month');
    await page.getByRole('button', { name: 'Write my month' }).click();
    await expect(page.getByTestId('month-summary')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('month-demo')).toContainText('without AI');
    await expect(page.getByTestId('month-week')).toHaveCount(4);

    // only profile facts, and nothing is scheduled before the owner says so
    const posts = async () => (await read()).month.ideas.flatMap((idea: any) => idea.posts);
    const written = await posts();
    expect(written.length).toBeGreaterThan(15);
    expect(written.every((p: any) => p.status === 'PENDING_APPROVAL' && p.postId === null)).toBe(true);
    for (const { text } of written) expect(text).not.toMatch(/[£%]|Best Bakery 2024/);

    // an idea turned down is out on every channel
    const idea = page.getByTestId('month-idea').first();
    const id = await idea.getAttribute('data-idea');
    await idea.getByTestId('month-idea-no').click();
    await expect(page.getByTestId('month-turned-down-list')).toBeVisible();
    const refused = (await posts()).filter((p: any) => p.status === 'REJECTED');
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.every((p: any) => p.monthIdea === id)).toBe(true);

    // a video is made the first time it is played
    const film = (await read()).month.ideas.find((x: any) => x.format === 'video' && x.id !== id);
    const card = page.locator(`[data-idea="${film.id}"]`);
    await card.getByRole('button', { name: /^Play/ }).click();
    await expect(card.locator('video')).toBeVisible({ timeout: 90_000 });

    // one approval for the month: in a free trial its first week is scheduled,
    // and the rest waits for the paid plan
    const { approveTo } = (await read()).month;
    await expect(page.getByTestId('month-trial')).toContainText('once your paid plan has started');
    const waiting = (await posts()).filter((p: any) => p.status === 'PENDING_APPROVAL');
    const inTrial = waiting.filter((p: any) => p.scheduledFor.slice(0, 10) <= approveTo).length;
    expect(inTrial).toBeGreaterThan(1);
    expect(waiting.length).toBeGreaterThan(inTrial);
    const bar = page.getByTestId('month-bar');
    await bar.getByRole('button', { name: /^Approve/ }).click();
    await expect(page.getByTestId('captions-approve-all-confirm')).toContainText('Month Bakery');
    await page.getByTestId('captions-approve-all-yes').click();
    await expect(page.getByTestId('captions-approve-all-result')).toContainText(`${waiting.length - inTrial} of them`, { timeout: 180_000 });
    await expect(page.getByTestId('month-bar')).toContainText(`That’s your month. ${waiting.length} posts approved`);

    const yes = (await posts()).filter((p: any) => p.status === 'APPROVED');
    expect(yes).toHaveLength(waiting.length);
    const approved = yes.filter((p: any) => !p.approvedAhead);
    expect(approved).toHaveLength(inTrial);
    expect(approved.every((p: any) => p.scheduledFor.slice(0, 10) <= approveTo)).toBe(true);
    for (const post of approved) {
      expect(post.calendar).toMatchObject({ state: 'QUEUE' });
      expect(new Date(post.calendar.publishDate)).toEqual(new Date(post.scheduledFor));
    }
    // nothing of the rest is on the calendar, and a yes can be taken back
    const ahead = yes.filter((p: any) => p.approvedAhead);
    expect(ahead.every((p: any) => p.postId === null && p.scheduledFor.slice(0, 10) > approveTo)).toBe(true);
    const later = page.locator(`[data-idea="${ahead[0].monthIdea}"]`);
    await later.getByRole('button', { name: 'Take back your yes to change it' }).click();
    await expect(page.getByTestId('month-bar')).toContainText('ready');
    expect((await posts()).find((p: any) => p.id === ahead[0].id)).toMatchObject({ status: 'PENDING_APPROVAL', approvedAhead: null });

    // something happens: the approved posts it makes wrong come off the
    // calendar, and a post about it waits for a yes
    const [wrong] = approved;
    const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/London' }).format(new Date(wrong.scheduledFor));
    const news = page.getByTestId('month-news');
    await news.getByRole('textbox').fill(`We’re closed on ${day}, the oven is being mended.`);
    await page.getByTestId('month-news-send').click();
    await expect(page.getByTestId('month-news-changed')).toContainText('Off your calendar until you’ve looked', { timeout: 60_000 });
    await expect(news).toContainText('We’ve written a post about it, waiting for your yes');
    const now = await posts();
    for (const { id } of approved.filter((p: any) => p.monthIdea === wrong.monthIdea)) {
      const post = now.find((p: any) => p.id === id);
      expect(post.status).toBe('APPROVED');
      expect(post.calendar).toMatchObject({ state: 'DRAFT' });
      expect(post.madeWrong).toHaveLength(1);
    }
    expect(now.filter((p: any) => p.calendar?.state === 'QUEUE').length).toBeGreaterThan(0);
    expect(now.filter((p: any) => p.monthIdea === 'n01').every((p: any) => p.status === 'PENDING_APPROVAL')).toBe(true);
  } finally {
    await site.close();
  }
});
