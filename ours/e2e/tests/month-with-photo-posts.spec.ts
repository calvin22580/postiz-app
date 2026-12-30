// OURS (2026-12-28): a month of posts and photos into posts, side by side. A
// photo post keeps off a day one of the month's posts waits for a yes on, and
// the same photo isn't posted by both, whichever had it first. Run against a
// stack started as for month.spec.ts, with OURS_PHOTO_POSTS=true and
// OURS_PHOTO_EDITS=true too. Skips itself when one of them is off.
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { BACKEND, query, setUkDates, signUp } from './helpers';

const photo = (name: string) => path.join(__dirname, '../../site/public/photos', `${name}.webp`);
const [SINK, TOOLS] = ['sink', 'tools'].map(photo);
const claim = (value: string) => ({ claims: [{ value, origin: 'owner', sources: [] as string[] }] });

// a new owner with a Sandbox channel and a profile
const owner = async (page: Page) => {
  await signUp(page);
  await setUkDates(page, { enabled: false });
  const headers = { auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value };
  const read = async (what: string) => (await page.request.get(`${BACKEND}/ours/${what}`, { headers })).json();
  const { enabled, organizationId: orgId } = await read('month');
  test.skip(!enabled || !(await read('photos')).on || !(await read('photo-posts')).demo, 'needs OURS_MONTH, OURS_PHOTO_EDITS and OURS_PHOTO_POSTS, without an AI key');
  await page.getByText('Sandbox (test only, never publishes)').first().click();
  await page.fill('input[name="name"]', 'Harbour Plumbing');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForURL(/added=sandbox/);
  await query(
    `insert into ours_business_profile (id, "organizationId", "websiteUrl", status, fields, "updatedAt")
     values (gen_random_uuid(), $1, 'https://example.test', 'READY', $2, now())`,
    [orgId, JSON.stringify({ businessName: claim('Harbour Plumbing'), whatTheyDo: claim('Plumbing, kitchens and bathrooms') })]
  );
  return orgId as string;
};

// "Your photos" on the month's screen, one after the other
const addToMonth = async (page: Page, photos: string[]) => {
  await page.goto('/month');
  for (const [i, file] of photos.entries()) {
    if (i) await page.getByTestId('photo-add-tile').click();
    await page.getByTestId('photo-own-checkbox').check();
    await page.getByTestId('photo-input').setInputFiles(file);
    await expect(page.getByTestId('photo-tile')).toHaveCount(i + 1);
  }
};
const writeMonth = async (page: Page) => {
  await page.getByRole('button', { name: 'Write my month' }).click();
  await expect(page.getByTestId('month-summary')).toBeVisible({ timeout: 90_000 });
};
const sendPhotos = async (page: Page, photos: string[]) => {
  await page.goto('/photo-posts');
  await page.getByTestId('photo-posts-choose-input').setInputFiles(photos);
  await expect(page.getByTestId('photo-posts-tile')).toHaveCount(photos.length);
  await page.getByTestId('photo-posts-create').click();
  await expect(page.getByTestId('photo-posts-post')).toHaveCount(1);
};

test('a photo post keeps off a day and a photo of the month that waits for a yes', async ({ page }) => {
  const orgId = await owner(page);
  await addToMonth(page, [SINK]);
  await writeMonth(page);
  // one of its posts is due tomorrow evening, the rest from Monday
  const [{ day }] = await query<{ day: string }>(
    `update ours_caption_draft set "scheduledFor" = (((now() at time zone 'Europe/London')::date + 1 + time '19:40') at time zone 'Europe/London') at time zone 'utc'
     where id = (select id from ours_caption_draft where "organizationId" = $1 order by "scheduledFor" limit 1)
     returning to_char("scheduledFor", 'YYYY-MM-DD') as day`, [orgId]
  );
  await sendPhotos(page, [SINK, TOOLS]);
  await expect(page.getByTestId('photo-posts-unused')).toContainText('This photo is already in another of your posts.');
  const queued = await query<{ day: string }>(`select to_char("publishDate", 'YYYY-MM-DD') as day from "Post" where "organizationId" = $1 and state = 'QUEUE'`, [orgId]);
  expect(queued).toHaveLength(1);
  expect(queued[0].day > day).toBe(true);
  const waiting = await query<{ day: string }>(`select to_char("scheduledFor", 'YYYY-MM-DD') as day from ours_caption_draft where "organizationId" = $1 and status = 'PENDING_APPROVAL'`, [orgId]);
  expect(waiting.map((p) => p.day)).not.toContain(queued[0].day);
});

test('a month picks a photo that isn’t in a photo post first', async ({ page }) => {
  const orgId = await owner(page);
  await sendPhotos(page, [SINK]);
  // the newest is picked first otherwise
  await addToMonth(page, [TOOLS, SINK]);
  await writeMonth(page);
  const photos = await query<{ id: string }>(`select id from ours_photo where "organizationId" = $1 order by "createdAt"`, [orgId]);
  const [{ plan }] = await query<{ plan: any }>(`select plan from ours_month where "organizationId" = $1`, [orgId]);
  expect(plan.ideas.flatMap((idea: any) => idea.picture?.photoId || [])).toEqual(photos.map((p) => p.id));
});
