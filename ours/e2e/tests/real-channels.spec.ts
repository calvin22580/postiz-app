// OURS: approving weekly posts onto the business's own channels
// (OURS_REAL_CHANNEL_POSTS). Each platform's posts go to a channel of that
// platform, a Sandbox channel is still offered as a test, Discord asks which
// Discord channel first, and "Approve all" names the real accounts. Nothing
// is published: the "real" channels are rows added to the local database, and
// the posts are scheduled for next week.
// Run against a stack started with OURS_REAL_CHANNEL_POSTS=true (plus the
// usual SANDBOX_CHANNEL_ENABLED=true, OURS_CRAWLER_ALLOW_PRIVATE=true and no
// ANTHROPIC_API_KEY):
//   E2E_REAL_CHANNELS=on pnpm exec playwright test real-channels
import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { BACKEND, setUkDates, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

const DATABASE_URL =
  process.env.E2E_DATABASE_URL ||
  'postgresql://postiz-local:postiz-local-pwd@localhost:5432/postiz-db-local';

const query = async <T = any>(sql: string, params: unknown[]) => {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    await client.end();
  }
};

// A channel of another platform, copied from the organisation's Sandbox
// channel row, so it has every column a connected channel has.
const addChannel = async (sandboxId: string, providerIdentifier: string, name: string) => {
  const columns = (
    await query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'Integration'`,
      []
    )
  ).map((c) => c.column_name);
  const set: Record<string, string> = {
    id: `e2e-${providerIdentifier}-${Date.now()}`,
    internalId: `e2e-${providerIdentifier}-${Date.now()}`,
    name,
    providerIdentifier,
  };
  const keys = Object.keys(set);
  const copied = columns.filter((c) => !keys.includes(c));
  await query(
    `insert into "Integration" (${[...keys, ...copied].map((c) => `"${c}"`).join(', ')})
     select ${keys.map((_, i) => `$${i + 2}`).join(', ')}, ${copied.map((c) => `"${c}"`).join(', ')}
     from "Integration" where id = $1`,
    [sandboxId, ...keys.map((k) => set[k])]
  );
  return set.id;
};

test('weekly posts go to each platform’s own channel once real channels are on', async ({ page }) => {
  test.skip(
    process.env.E2E_REAL_CHANNELS !== 'on',
    'needs a stack started with OURS_REAL_CHANNEL_POSTS=true (set E2E_REAL_CHANNELS=on)'
  );
  const site = await startTestSite();
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Real Cafe');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);
    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const headers = { auth, 'content-type': 'application/json' };

    const before = await (await page.request.get(`${BACKEND}/ours/captions/channels`, { headers })).json();
    expect(before.realEnabled).toBe(true);
    const sandboxId = before.channels[0].id;
    const facebookId = await addChannel(sandboxId, 'facebook', 'Harbour Lane Page');
    await addChannel(sandboxId, 'discord', 'Harbour Lane Server');

    const channels = await (await page.request.get(`${BACKEND}/ours/captions/channels`, { headers })).json();
    expect(channels.channels.map((c: any) => [c.name, c.platform])).toEqual(
      expect.arrayContaining([
        ['Sandbox · Real Cafe', null],
        ['Harbour Lane Page', 'facebook'],
        ['Harbour Lane Server', 'discord'],
      ])
    );
    expect(JSON.stringify(channels)).not.toContain('token');

    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });
    await page.goto('/captions');
    await page.getByRole('button', { name: 'Write next week’s posts' }).click();
    await expect(page.getByTestId('captions-summary')).toBeVisible({ timeout: 90_000 });

    // a three-platform trial: the two connected platforms first, then Instagram
    for (const platform of ['facebook', 'discord', 'instagram']) {
      await expect(page.locator(`[data-testid="caption-card"][data-platform="${platform}"]`)).toHaveCount(4);
    }
    const bar = page.getByTestId('captions-channel-note');
    await expect(bar).toContainText('Where posts go');
    await expect(bar).toContainText('published for real at the times shown');
    await expect(page.getByTestId('captions-destination-facebook').locator('select')).toHaveValue(facebookId);
    await expect(page.getByTestId('captions-destination-instagram').locator('select option')).toHaveText([
      'Sandbox · Real Cafe (test only)',
    ]);
    await expect(page.getByTestId('captions-destination-instagram')).toContainText(
      'Test only until you connect an Instagram channel'
    );
    // the made-up Discord server has no channel list to load
    await expect(page.getByTestId('captions-destination-discord')).toContainText(
      'We couldn’t load the Discord channel list'
    );

    // Discord posts wait for a Discord channel to be chosen
    const discord = page.locator('[data-testid="caption-card"][data-platform="discord"]').first();
    await expect(discord.getByTestId('caption-approve')).toBeDisabled();
    await expect(discord.getByTestId('caption-choose-first')).toContainText('Choose a Discord channel');

    // a Facebook post is scheduled on the Facebook Page
    const facebook = page.locator('[data-testid="caption-card"][data-platform="facebook"]').first();
    await facebook.getByRole('button', { name: 'Approve and schedule on Harbour Lane Page' }).click();
    await expect(facebook.getByTestId('caption-status')).toHaveText('Approved and scheduled');
    await expect(facebook.getByTestId('caption-approved')).toContainText('change or cancel it in your calendar');
    const week = (await (await page.request.get(`${BACKEND}/ours/captions`, { headers })).json()).week;
    const approved = week.captions.find((c: any) => c.status === 'APPROVED');
    expect(approved.channelId).toBe(facebookId);
    const [post] = await query(`select "integrationId", settings from "Post" where id = $1`, [approved.postId]);
    expect(post.integrationId).toBe(facebookId);
    expect(JSON.parse(post.settings)).toMatchObject({ __type: 'facebook', post_type: 'post' });

    // a post only goes to a channel of its own platform
    const instagramPost = week.captions.find((c: any) => c.platform === 'instagram');
    const refused = await page.request.post(`${BACKEND}/ours/captions/${instagramPost.id}/approve`, {
      headers,
      data: { integrationId: facebookId },
    });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain('Choose one of your Instagram channels');

    // Approve all names where posts go and leaves the Discord ones waiting
    await page.getByTestId('captions-approve-all').click();
    const confirm = page.getByTestId('captions-approve-all-confirm');
    await expect(confirm).toContainText('Schedule 7 posts on Harbour Lane Page and Sandbox · Real Cafe?');
    await expect(confirm).toContainText('published for real');
    await expect(confirm).toContainText('4 posts have nowhere to go yet');
    await page.screenshot({ path: 'test-results/real-channels.png', fullPage: true });
    await bar.screenshot({ path: 'test-results/real-channels-where.png' });
    await confirm.getByRole('button', { name: 'Cancel' }).click();
  } finally {
    await site.close();
  }
});
