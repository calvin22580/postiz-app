// OURS: "Add many posts at once" (ours/README.md). A pasted list and
// a spreadsheet are looked through and scheduled on the Sandbox channel, on a
// computer and on a phone. A lost answer never makes a second post, a full
// plan stops the run and keeps the rest, and one press takes it all back.
// Needs the stack started with OURS_MANY_POSTS=true, SANDBOX_CHANNEL_ENABLED=true
// and OURS_BILLING_MODE=test:
//   E2E_MANY_POSTS=on pnpm exec playwright test many-posts
// With a stack that hasn't got OURS_MANY_POSTS, E2E_MANY_POSTS=off checks that
// nothing of it shows.
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, signUp } from './helpers';

const MODE = process.env.E2E_MANY_POSTS;

const signUpWithSandbox = async (page: Page) => {
  await signUp(page);
  // a press while the page is still settling can go missing
  const name = page.locator('input[name="name"]');
  await expect(async () => {
    if (!(await name.isVisible())) await page.getByText('Sandbox (test only, never publishes)').first().click({ timeout: 4_000 });
    await expect(name).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 60_000 });
  await name.fill('Hove Heating');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForURL(/added=sandbox/);
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
  const res = await page.request.get(`${BACKEND}/ours/many-posts`, { headers: { auth } });
  return { auth, overview: await res.json() };
};

const saved = (organizationId: string) =>
  query<{ content: string; state: string; date: string; image: string }>(
    `SELECT content, state, image, to_char("publishDate", 'YYYY-MM-DD HH24:MI') AS date
       FROM "Post" WHERE "organizationId" = $1 AND "deletedAt" IS NULL ORDER BY "publishDate", content`,
    [organizationId]
  );

const paste = async (page: Page, posts: string[]) => {
  await page.goto('/many-posts');
  await page.getByTestId('many-posts-paste').fill(posts.map((p, i) => `${i + 1}. ${p}`).join('\n\n'));
  await page.getByTestId('many-posts-look').click();
  await expect(page.getByTestId('many-posts-schedule')).toHaveText(`Schedule ${posts.length} posts`);
};

// the last step shows every post by day, for every list
const schedule = async (page: Page) => {
  await page.getByTestId('many-posts-schedule').click();
  await expect(page.getByTestId('many-posts-sure')).toBeVisible();
  await page.getByTestId('many-posts-yes').click();
};

test.describe('switched on', () => {
  test.skip(MODE !== 'on', 'needs a stack started with OURS_MANY_POSTS=true (set E2E_MANY_POSTS=on)');

  test('a spreadsheet is looked through, scheduled into free times and taken back', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/launches');
    await page.getByTestId('many-posts-link').click();
    const day = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
    const uk = day.split('-').reverse().join('/');
    const csv = [
      'Text,Image URL,Posting Time,Channel',
      `"Our new van is on the road, look out for us.",,${uk} 09:35,`,
      '"Bleed the radiators first.\n\nStill banging? Give us a ring.",,,',
      'bleed the radiators first. still banging? give us a ring.,,,',
      'Meet Sam.,sam.png,,',
      'We closed early.,,05/01/2026 10:00,',
      'Look at this.,,,TikTok',
    ].join('\r\n');
    await page.getByTestId('many-posts-file-input').setInputFiles({ name: 'posts.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });

    const list = page.getByTestId('many-posts-list').locator('> li');
    await expect(list).toHaveCount(6);
    await expect(page.getByTestId('many-posts-needs-you')).toHaveText('3 posts need you. Show the first. 1 repeat is left out.');
    await expect(list.nth(0)).toContainText('09:35');
    await expect(list.nth(2)).toContainText('The same words as post 2.');
    await expect(list.nth(3)).toContainText('Add the photo “sam.png”');
    await expect(list.nth(4)).toContainText('This day has passed.');
    await expect(list.nth(5)).toContainText('“TikTok”, which isn’t one of your channels');
    expect(await saved(overview.organizationId)).toHaveLength(0);

    // the photo is matched by its name
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    await page.getByTestId('many-posts-add-photos-input').setInputFiles({ name: 'Sam.PNG', mimeType: 'image/png', buffer: png });
    await expect(page.getByTestId('many-posts-schedule')).toHaveText('Schedule 3 posts');
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('3 posts are scheduled');
    await expect(page.getByTestId('many-posts-rest')).toContainText('2 posts aren’t scheduled yet.');

    const posts = await saved(overview.organizationId);
    expect(posts.map((p) => p.state)).toEqual(['QUEUE', 'QUEUE', 'QUEUE']);
    expect(new Set(posts.map((p) => p.date)).size).toBe(3);
    expect(posts.find((p) => p.content.includes('new van'))!.date.slice(0, 10)).toBe(day);
    expect(JSON.parse(posts.find((p) => p.content.includes('Meet Sam'))!.image)).toHaveLength(1);

    await page.getByTestId('many-posts-undo').click();
    await page.getByTestId('many-posts-undo-yes').click();
    await expect(page.getByTestId('many-posts-undone')).toBeVisible();
    expect(await saved(overview.organizationId)).toHaveLength(0);
  });

  test('days that don’t match their dates take the dates with one press', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/many-posts');
    const at = [9, 11].map((n) => new Date(Date.now() + n * 86400000));
    const said = (d: Date, off = 0) =>
      `${new Date(d.getTime() + off * 86400000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} ${d.getUTCDate()} ${d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
    await page.getByTestId('many-posts-paste').fill(`Week 1:\n${said(at[0], 1)} - 7:00am\nRoll out your mat.\n\n${said(at[1], 1)} - 12:00pm\nLegs up the wall.`);
    await page.getByTestId('many-posts-look').click();
    const list = page.getByTestId('many-posts-list').locator('> li');
    await expect(list).toHaveCount(2);
    await expect(list.nth(0).getByTestId('many-posts-meant')).toHaveText(`Use ${said(at[0])}`);
    await page.getByTestId('many-posts-use-dates').click();
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    const posts = await saved(overview.organizationId);
    expect(posts.map((p) => p.date.slice(0, 10))).toEqual(at.map((d) => d.toISOString().slice(0, 10)));
    expect(posts.map((p) => p.content).join()).not.toMatch(/Week|day/);
  });

  test('or the weekdays, when the words name one', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/many-posts');
    const at = [9, 11].map((n) => new Date(Date.now() + n * 86400000));
    const name = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
    // the day after each has the wrong weekday
    const next = at.map((d) => new Date(d.getTime() + 86400000));
    const line = (i: number) => `${name(at[i])} ${next[i].getUTCDate()} ${next[i].toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
    await page.getByTestId('many-posts-paste').fill(`${line(0)}\n${name(at[0])} night wind-down.\n\n${line(1)}\nLegs up the wall.`);
    await page.getByTestId('many-posts-look').click();
    await expect(page.getByTestId('many-posts-wrong-days').getByRole('button').first()).toHaveText('Use the weekdays');
    await expect(page.getByTestId('many-posts-on-day')).toHaveCount(2);
    await page.getByTestId('many-posts-use-weekdays').click();
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    expect((await saved(overview.organizationId)).map((p) => p.date.slice(0, 10)).sort()).toEqual(at.map((d) => d.toISOString().slice(0, 10)));
  });

  test('a list that starts with today’s weekday starts tomorrow, or in its own order', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/many-posts');
    const on = (n: number) => new Date(Date.now() + n * 86400000);
    const name = (n: number) => on(n).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Europe/London' });
    const day = (n: number) => on(n).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    await page.getByTestId('many-posts-paste').fill(`${name(0)}\nSoup is on.\n\n${name(1)}\nNew mugs are in.`);
    await page.getByTestId('many-posts-look').click();
    const notice = page.getByTestId('many-posts-sooner');
    await expect(notice).toContainText(`We start with ${name(1)}’s post`);
    await page.getByTestId('many-posts-in-order').click();
    await expect(notice).toBeHidden();
    await page.getByTestId('many-posts-back').click();
    await page.getByTestId('many-posts-look').click();
    await expect(notice).toBeVisible();
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    expect((await saved(overview.organizationId)).map((p) => p.date.slice(0, 10)).sort()).toEqual([day(1), day(7)]);
  });

  test('a week from an assistant goes out on its own days, without the assistant’s own words', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/many-posts');
    await page.getByTestId('many-posts-paste').fill(
      [
        'Here’s a week of posts for your plumbing business:',
        '### Monday – Meet the team\n**Caption:** Meet Sam, who joined us this month.\n**Image idea:** Sam next to the van',
        '### Wednesday – Quick tip\n**Caption:** Radiators cold at the top? Ring us on [your phone number].',
        '---\nWould you like me to write shorter versions?',
      ].join('\n\n')
    );
    await page.getByTestId('many-posts-look').click();
    const list = page.getByTestId('many-posts-list').locator('> li');
    await expect(list).toHaveCount(2);
    await expect(page.getByTestId('many-posts-said')).toContainText('“Would you like me to write shorter versions?”');
    await expect(list.nth(0)).toContainText('Mon');
    await expect(list.nth(0).getByTestId('many-posts-aside')).toHaveText('Left out of this post: Meet the team. Image idea: Sam next to the van');
    await expect(list.nth(1)).toContainText('Fill in “[your phone number]” first, or take it out.');
    await list.nth(1).getByTestId('many-posts-edit-button').click();
    await list.nth(1).getByTestId('many-posts-words').fill('Radiators cold at the top? Ring us.');
    await expect(page.getByTestId('many-posts-schedule')).toHaveText('Schedule 2 posts');
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    const posts = await saved(overview.organizationId);
    expect(posts.map((p) => new Date(`${p.date.slice(0, 10)}T12:00Z`).getUTCDay())).toEqual([1, 3]);
    expect(posts.map((p) => p.content).join()).not.toMatch(/Monday|Meet the team|Image idea|Here’s/);
  });

  test('what only the owner can say waits for them: a day and time, and an assistant’s last words', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/many-posts');
    await page.getByTestId('many-posts-paste').fill('Monday 7pm: Quiz night\n\nWednesday 9am: Soup is on');
    await page.getByTestId('many-posts-look').click();
    const list = page.getByTestId('many-posts-list').locator('> li');
    await expect(list.nth(0)).toContainText('It starts with “Monday 7pm”. Is that when it goes out?');
    await list.nth(0).getByTestId('many-posts-not-when').click();
    await expect(list.nth(0)).toContainText('Quiz night');
    await page.getByTestId('many-posts-back').click();
    await page.getByTestId('many-posts-look').click();
    await page.getByTestId('many-posts-all-when').click();
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    const posts = await saved(overview.organizationId);
    expect(posts.map((p) => p.content.replace(/<[^>]+>/g, '')).sort()).toEqual(['Quiz night', 'Soup is on']);
    expect(posts.map((p) => new Date(`${p.date.slice(0, 10)}T12:00Z`).getUTCDay()).sort()).toEqual([1, 3]);

    await page.goto('/many-posts');
    await page.getByTestId('many-posts-paste').fill('Here are 2 posts for your café:\n\n**Post 1**\nNew mugs are in.\n\n**Post 2**\nMeet Sam.\n\nLet me know if you’d like more like these!');
    await page.getByTestId('many-posts-look').click();
    await expect(list.nth(1)).toContainText('Is “Let me know if you’d like more like these!” part of this post?');
    await list.nth(1).getByTestId('many-posts-leave-out').click();
    await schedule(page);
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    expect((await saved(overview.organizationId)).map((p) => p.content).join()).not.toContain('Let me know');
  });

  test('the last step shows every post by day, and “Undo all” says what was there before', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await page.goto('/many-posts');
    // a long post is all there to read, on this step too
    await page.getByTestId('many-posts-paste').fill(Array.from({ length: 9 }, (_, i) => `Our mug number ${i + 1} is on the shelf and ready to go.`).join('\n'));
    await page.getByTestId('many-posts-split').selectOption('one');
    await page.getByTestId('many-posts-look').click();
    await page.getByTestId('many-posts-schedule').click();
    await expect(page.getByTestId('many-posts-going')).toContainText('Our mug number 9');
    // nor is a second press of "Go back" one of "Save as drafts instead"
    await page.getByTestId('many-posts-not-yet').dblclick();
    await expect(page.getByTestId('many-posts-list')).toBeVisible();
    await expect(page.getByTestId('many-posts-draft')).toBeEnabled();
    await page.getByTestId('many-posts-back').click();
    await page.getByTestId('many-posts-paste').fill('New mugs are in.');
    await page.getByTestId('many-posts-look').click();
    // a second press of the same button is no yes
    await page.getByTestId('many-posts-schedule').dblclick();
    await expect(page.getByTestId('many-posts-spread')).toContainText('1 post on ');
    await expect(page.getByTestId('many-posts-check')).toBeHidden();
    await page.getByTestId('many-posts-yes').click();
    await expect(page.getByTestId('many-posts-done')).toContainText('1 post is scheduled');

    await page.goto('/many-posts');
    await page.getByTestId('many-posts-paste').fill('We’re back from 14 March.\n\nNew mugs are in.\n\nOur soup is on.');
    await page.getByTestId('many-posts-look').click();
    const list = page.getByTestId('many-posts-list').locator('> li');
    await expect(list.nth(0)).toContainText('It mentions “14 March”, and goes out on');
    await expect(list.nth(1)).toContainText('These words are already in your calendar for');
    await page.getByTestId('many-posts-schedule').click();
    await expect(page.getByTestId('many-posts-spread')).toContainText('2 posts, one a day, from ');
    await expect(page.getByTestId('many-posts-free-days')).toHaveText('None of them has a day of its own, so they go out on the next free days.');
    await expect(page.getByTestId('many-posts-check')).toContainText('Your list mentions “14 March”. Check the days.');
    await expect(page.getByTestId('many-posts-check')).toContainText('1 repeat is left out.');
    await expect(page.getByTestId('many-posts-going').locator('> li')).toHaveCount(2);
    // nothing has gone, and another pace gives them other days
    expect(await saved(overview.organizationId)).toHaveLength(1);
    await page.getByTestId('many-posts-not-yet').click();
    await page.getByTestId('many-posts-change').click();
    await page.getByText('A post a week').click();
    await page.getByTestId('many-posts-schedule').click();
    await expect(page.getByTestId('many-posts-spread')).toContainText('2 posts, one a week, from ');
    const days = await page.getByTestId('many-posts-going').locator('> li').allInnerTexts();
    await page.getByTestId('many-posts-yes').click();
    await expect(page.getByTestId('many-posts-done')).toContainText('2 posts are scheduled');
    // on the days and at the times it showed
    const shown = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const went = (await saved(overview.organizationId)).filter((p) => !p.content.includes('mugs')).map((p) => shown.format(new Date(`${p.date.replace(' ', 'T')}:00Z`)));
    expect(days.map((d) => /\d+ \w{3}/.exec(d)![0] + ', ' + /\d\d:\d\d/.exec(d)![0])).toEqual(went);
    await page.getByTestId('many-posts-undo').click();
    await page.getByTestId('many-posts-undo-yes').click();
    await expect(page.getByTestId('many-posts-undone')).toHaveText('1 post was in your calendar before this, and is still there. The rest are off your calendar.');
    expect((await saved(overview.organizationId)).map((p) => p.content.replace(/<[^>]+>/g, ''))).toEqual(['New mugs are in.']);
  });

  test('a spreadsheet that opens late leaves the changes made since', async ({ page }) => {
    await signUpWithSandbox(page);
    await paste(page, ['Our new van is on the road.', 'Meet Sam.']);
    await page.getByTestId('many-posts-back').click();
    await page.getByTestId('many-posts-paste').fill('');
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        await new Promise((go) => ((window as unknown as { open: unknown }).open = go));
        return read.call(this);
      };
    });
    const file = { name: 'posts.csv', mimeType: 'text/csv', buffer: Buffer.from('Post\nFrom the file') };
    await page.getByTestId('many-posts-file-input').setInputFiles(file);
    await page.getByTestId('many-posts-back-to-list').click();
    const list = page.getByTestId('many-posts-list').locator('> li');
    await list.nth(1).getByTestId('many-posts-edit-button').click();
    await list.nth(1).getByTestId('many-posts-words').fill('Meet Sam and Jo.');
    const release = () => page.evaluate(() => (window as unknown as { open: () => void }).open());
    await release();
    await page.waitForTimeout(500);
    await expect(list).toHaveCount(2);
    await expect(list.nth(1).getByTestId('many-posts-words')).toHaveValue('Meet Sam and Jo.');
    // one that is waited for still opens
    await page.getByTestId('many-posts-back').click();
    await page.getByTestId('many-posts-file-input').setInputFiles(file);
    await release();
    await expect(list).toHaveCount(1);
    await expect(list).toContainText('From the file');
  });

  test('signed out while the list goes out, the owner keeps it and carries on', async ({ page, context }) => {
    const { overview } = await signUpWithSandbox(page);
    await paste(page, ['Our new van is on the road.', 'Bleed the radiators first.', 'Meet Sam.']);
    const cookies = await context.cookies();
    let sent = 0;
    await page.route(/\/posts$/, async (route) => {
      if (route.request().method() === 'POST' && ++sent === 2) await context.clearCookies({ name: 'auth' });
      return sent === 2 ? route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }) : route.continue();
    });
    await schedule(page);
    await expect(page.getByTestId('many-posts-stopped')).toContainText('You’ve been signed out.');
    expect(await saved(overview.organizationId)).toHaveLength(1);
    await context.addCookies(cookies);
    await page.getByRole('button', { name: 'Carry on' }).click();
    await expect(page.getByTestId('many-posts-done')).toContainText('3 posts are scheduled');
    expect(await saved(overview.organizationId)).toHaveLength(3);
  });

  test('on a phone, a lost answer never makes a second post', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    try {
      const { overview } = await signUpWithSandbox(page);
      await paste(page, ['Our new van is on the road.', 'Bleed the radiators first.', 'Meet Sam.', 'Turn outside taps off before a frost.']);
      // the way to schedule stays in sight, and nothing is wider than the phone
      await expect(page.getByTestId('many-posts-schedule')).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

      // the second post is saved, but its answer never arrives
      let sent = 0;
      await page.route(/\/posts$/, async (route) => {
        if (route.request().method() !== 'POST' || ++sent !== 2) return route.continue();
        await route.fetch();
        return route.abort();
      });
      await schedule(page);
      await expect(page.getByTestId('many-posts-done')).toContainText('4 posts are scheduled');
      expect(sent).toBeGreaterThan(4);
      const posts = await saved(overview.organizationId);
      expect(posts).toHaveLength(4);
      expect(new Set(posts.map((p) => p.date)).size).toBe(4);

      // the one whose answer was lost is taken back with the others
      await page.getByTestId('many-posts-undo').click();
      await page.getByTestId('many-posts-undo-yes').click();
      await expect(page.getByTestId('many-posts-undone')).toBeVisible();
      expect(await saved(overview.organizationId)).toHaveLength(0);
    } finally {
      await context.close();
    }
  });

  test('with the connection gone for good, the owner is told, and “Undo all” still finds the post', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await paste(page, ['Our new van is on the road.', 'Bleed the radiators first.', 'Meet Sam.']);
    let sent = 0;
    await page.route(/\/posts$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      if (++sent === 1) return route.continue();
      if (sent === 2) await route.fetch();
      return route.abort();
    });
    await page.route(/\/many-posts\/find$/, (route) => route.abort());
    await schedule(page);
    await expect(page.getByTestId('many-posts-stopped')).toContainText('We couldn’t reach Kanosena.');
    await page.getByTestId('many-posts-stop-here').click();
    await expect(page.getByTestId('many-posts-done')).toContainText('1 post is scheduled');
    await expect(page.getByTestId('many-posts-unsure')).toContainText('1 post may or may not be in your calendar');
    await expect(page.getByTestId('many-posts-rest')).toContainText('1 post isn’t scheduled yet.');
    // it can't promise to take back what it can't see
    await page.getByTestId('many-posts-undo').click();
    await page.getByTestId('many-posts-undo-yes').click();
    await expect(page.getByText('We couldn’t reach Kanosena.')).toBeVisible();
    expect(await saved(overview.organizationId)).toHaveLength(2);

    // changed in the meantime: the calendar's version is the one shown
    await page.unroute(/\/posts$/);
    await page.unroute(/\/many-posts\/find$/);
    await page.getByTestId('many-posts-see-rest').click();
    const list = page.getByTestId('many-posts-list').locator('> li');
    await expect(list).toHaveCount(2);
    await list.nth(0).getByTestId('many-posts-edit-button').click();
    await list.nth(0).getByTestId('many-posts-words').fill('Bleed the radiators, then ring us.');
    await expect(page.getByTestId('many-posts-schedule')).toHaveText('Schedule 2 posts');
    await page.getByTestId('many-posts-draft').click();
    await expect(page.getByTestId('many-posts-earlier')).toBeVisible();
    await expect(page.getByTestId('many-posts-scheduled')).toContainText('Bleed the radiators first.');
    expect((await saved(overview.organizationId)).map((p) => p.state).sort()).toEqual(['DRAFT', 'QUEUE', 'QUEUE']);
    await page.getByTestId('many-posts-undo').click();
    await page.getByTestId('many-posts-undo-yes').click();
    await expect(page.getByTestId('many-posts-undone')).toContainText('Nothing from this list will go out.');
    expect(await saved(overview.organizationId)).toHaveLength(0);
  });

  test('a full plan stops the run, says why, and keeps the rest', async ({ page }) => {
    const { overview } = await signUpWithSandbox(page);
    await paste(page, ['Our new van is on the road.', 'Bleed the radiators first.', 'Meet Sam.']);
    let sent = 0;
    await page.route(/\/posts$/, (route) =>
      route.request().method() === 'POST' && ++sent > 1
        ? route.fulfill({ status: 402, contentType: 'application/json', body: JSON.stringify({ message: 'You’ve used all your scheduled posts.' }) })
        : route.continue()
    );
    await schedule(page);
    await expect(page.getByTestId('many-posts-stopped')).toContainText('You’ve used all your scheduled posts.');
    expect(sent).toBe(2);
    // the app's own question about the plan, over it
    await page.getByRole('button', { name: /^(No, cancel!|Cancel)$/ }).click();
    await page.getByTestId('many-posts-stop-here').click();
    await expect(page.getByTestId('many-posts-done')).toContainText('1 post is scheduled');
    await expect(page.getByTestId('many-posts-rest')).toContainText('2 posts aren’t scheduled yet.');
    expect(await saved(overview.organizationId)).toHaveLength(1);

    // with room again, the rest go out and the first isn't doubled
    await page.unroute(/\/posts$/);
    await page.getByTestId('many-posts-see-rest').click();
    await expect(page.getByTestId('many-posts-schedule')).toHaveText('Schedule 2 posts');
    await page.getByTestId('many-posts-draft').click();
    await expect(page.getByTestId('many-posts-done')).toContainText('1 post is scheduled');
    await expect(page.getByTestId('many-posts-done')).toContainText('2 more are drafts');
    expect((await saved(overview.organizationId)).map((p) => p.state).sort()).toEqual(['DRAFT', 'DRAFT', 'QUEUE']);
  });
});

test('switched off, nothing of it shows', async ({ page }) => {
  test.skip(MODE !== 'off', 'needs a stack without OURS_MANY_POSTS (set E2E_MANY_POSTS=off)');
  const { overview, auth } = await signUpWithSandbox(page);
  expect(overview).toEqual({ on: false });
  await page.goto('/launches');
  await expect(page.getByText('Create Post').first()).toBeVisible();
  await expect(page.getByTestId('many-posts-link')).toHaveCount(0);
  await page.goto('/many-posts');
  await expect(page.getByText('This isn’t switched on yet.')).toBeVisible();
  const res = await page.request.post(`${BACKEND}/ours/many-posts/undo`, { headers: { auth }, data: { posts: ['x'] } });
  expect(res.status()).toBe(404);
});
