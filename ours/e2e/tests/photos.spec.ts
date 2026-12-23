// OURS: photo touch-ups. The owner adds their own photo to the weekly posts
// screen, asks for touch-ups, chooses which version posts get, uses the photo
// on a post and approves it. The Sandbox post carries the photo and asks for
// the "made with AI" label. Needs the stack running with
// SANDBOX_CHANNEL_ENABLED=true, OURS_PHOTO_EDITS=true, OURS_BILLING_MODE=test,
// OURS_CRAWLER_ALLOW_PRIVATE=true, and no ANTHROPIC_API_KEY or
// OURS_GEMINI_API_KEY (demo writer and demo touch-ups, no AI cost). Skips
// itself when photo touch-ups are off. See ours/README.md.
import { expect, test } from '@playwright/test';
import zlib from 'node:zlib';
import { BACKEND, setUkDates, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

// A dim "shop front" picture made here, so the test needs no image files: a
// grey-blue sky, a terracotta wall with a dark doorway, a pavement.
const shopFront = (width: number, height: number) => {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      let rgb: [number, number, number];
      if (y < height * 0.3) rgb = [70 + (y % 40) / 4, 84, 100];
      else if (y > height * 0.85) rgb = [62, 60, 58];
      else if (x > width * 0.4 && x < width * 0.6 && y > height * 0.45) rgb = [28, 24, 22];
      else if (x > width * 0.12 && x < width * 0.32 && y > height * 0.4 && y < height * 0.62) rgb = [96, 110, 104];
      else rgb = [112, 58, 44];
      row.set(rgb.map(Math.round), 1 + x * 3);
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};
const PHOTO = shopFront(800, 600);

// width and height from a JPEG's start-of-frame marker
const jpegSize = (buf: Buffer) => {
  expect(buf[0]).toBe(0xff);
  expect(buf[1]).toBe(0xd8);
  let i = 2;
  while (i < buf.length) {
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
    i += 2 + length;
  }
  throw new Error('no JPEG size');
};

test('owners touch up their own photos and use them on approved posts', async ({ page }) => {
  const site = await startTestSite();
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const api = (path: string) => page.request.get(`${BACKEND}${path}`, { headers: { auth } });
    const photos = async () => {
      const res = await api('/ours/photos');
      expect(res.ok()).toBe(true);
      const body = await res.json();
      expect(typeof body.on).toBe('boolean');
      return body;
    };
    test.skip((await photos()).on === false, 'photo touch-ups are off (OURS_PHOTO_EDITS)');

    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Photo Bakery');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);

    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });

    await page.goto('/captions');
    await page.getByRole('button', { name: 'Write next week’s posts' }).click();
    await expect(page.getByTestId('captions-summary')).toBeVisible({ timeout: 90_000 });
    const week = async () => (await (await api('/ours/captions')).json()).week;

    // the panel starts empty, says it's a demo, and shows the allowance
    const panel = page.getByTestId('photos-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('photos-empty')).toBeVisible();
    await expect(panel.getByTestId('photos-demo-notice')).toContainText('Demo mode');
    await expect(panel.getByTestId('photos-allowance')).toHaveText(/^0 of \d+ touch-ups used/);
    // no photo picker on posts until there is a photo
    await expect(page.getByTestId('caption-photo-picker')).toHaveCount(0);

    // the owner must confirm it's their photo before adding it
    await expect(panel.getByTestId('photo-add-button')).toBeDisabled();
    const refused = await page.request.post(`${BACKEND}/ours/photos`, {
      headers: { auth, 'content-type': 'application/json' },
      data: { dataUrl: `data:image/png;base64,${PHOTO.toString('base64')}`, ownPhoto: false },
    });
    expect(refused.status()).toBe(400);
    await panel.getByTestId('photo-own-checkbox').check();
    await panel.getByTestId('photo-input').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PHOTO });
    await expect(panel.getByTestId('photo-tile')).toHaveCount(1);
    await expect(panel.getByTestId('photo-detail')).toBeVisible();

    // stored as a clean JPEG of the same size, metadata stripped
    let photo = (await photos()).photos[0];
    expect(photo).toMatchObject({ width: 800, height: 600, edit: null, useEdited: false, editsLeft: 5 });
    const original = await page.request.get(photo.originalPath);
    expect(original.ok()).toBe(true);
    expect(jpegSize(await original.body())).toEqual({ width: 800, height: 600 });

    // something that isn't a picture is refused with a plain message
    await panel.getByTestId('photo-add-tile').click();
    await panel.getByTestId('photo-own-checkbox').check();
    await panel.getByTestId('photo-input').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: Buffer.from('<svg><script>alert(1)</script></svg>') });
    await expect(panel.getByRole('alert')).toContainText(/JPEG|PNG/);
    await expect(panel.getByTestId('photo-tile')).toHaveCount(1);
    await panel.getByTestId('photo-tile').click();

    // touch-up 1: better light and colour (demo adjusts the picture locally)
    const detail = panel.getByTestId('photo-detail');
    await expect(detail.getByTestId('photo-ai-note')).toContainText('made with AI');
    await detail.getByTestId('photo-edit-kind').selectOption('light');
    await detail.getByTestId('photo-edit-button').click();
    await expect(detail.getByTestId('photo-edited-badge')).toHaveText('Better light and colour. Demo touch-up, no AI', { timeout: 60_000 });
    await expect(panel.getByTestId('photos-allowance')).toHaveText(/^1 of \d+ touch-ups used/);
    photo = (await photos()).photos[0];
    expect(photo.edit).toMatchObject({ kind: 'light', status: 'READY', demo: true });
    expect(photo.useEdited).toBe(true);
    expect(photo.editsLeft).toBe(4);
    const lighter = await page.request.get(photo.edit.path);
    expect(lighter.ok()).toBe(true);
    expect(jpegSize(await lighter.body())).toEqual({ width: 800, height: 600 });
    await panel.screenshot({ path: 'test-results/photos-touch-up.png' });

    // "remove something" needs a note before it can run
    await detail.getByTestId('photo-edit-kind').selectOption('remove');
    await expect(detail.getByTestId('photo-edit-button')).toBeDisabled();
    await detail.getByTestId('photo-edit-note').fill('the bin by the door');
    await expect(detail.getByTestId('photo-edit-button')).toBeEnabled();

    // touch-up 2: plain background in the brand colour
    await detail.getByTestId('photo-edit-kind').selectOption('background');
    await detail.getByTestId('photo-edit-brand-bg').check();
    await detail.getByTestId('photo-edit-button').click();
    // the new touch-up replaces the earlier one
    await expect(detail.getByTestId('photo-edited-badge')).toHaveText('Plain background. Demo touch-up, no AI', { timeout: 60_000 });
    await expect(detail.getByTestId('photo-editing-again')).toHaveCount(0);
    await expect(panel.getByTestId('photos-allowance')).toHaveText(/^2 of \d+ touch-ups used/);
    photo = (await photos()).photos[0];
    expect(photo.edit).toMatchObject({ kind: 'background', status: 'READY' });
    expect(photo.editsLeft).toBe(3);

    // the owner can go back to the original, then choose the touch-up again
    await detail.getByTestId('photo-original-use').click();
    await expect(detail.getByTestId('photo-original-used')).toBeVisible();
    expect((await photos()).photos[0].useEdited).toBe(false);
    await detail.getByTestId('photo-edited-use').click();
    await expect(detail.getByTestId('photo-edited-used')).toBeVisible();
    expect((await photos()).photos[0].useEdited).toBe(true);

    // touch-ups appear on the plan page's allowances
    const plan = await (await api('/ours/plan')).json();
    expect(JSON.stringify(plan)).toContain('photoEdits');

    // use the photo on the first post instead of its graphic
    const cards = page.getByTestId('caption-card');
    const first = cards.first();
    const firstId = (await week()).captions[0].id;
    await first.getByTestId('caption-photo-open').click();
    await first.getByTestId('caption-photo-option').first().click();
    await expect(first.getByTestId('caption-graphic-info')).toHaveText('Your photo, demo touch-up');
    await expect(first.getByTestId('caption-photo-clear')).toBeVisible();
    let caption = (await week()).captions.find((c: any) => c.id === firstId);
    expect(caption.graphic).toMatchObject({ choice: 'photo', photo: { id: photo.id, edited: true, demo: true } });
    const preview = await api(`/ours/captions/${firstId}/graphic`);
    expect(preview.headers()['content-type']).toBe('image/jpeg');
    await first.screenshot({ path: 'test-results/photos-on-post.png' });

    // putting the graphic back works, then the photo again
    await first.getByTestId('caption-photo-clear').click();
    await expect(first.getByTestId('caption-photo-clear')).toHaveCount(0);
    expect((await week()).captions.find((c: any) => c.id === firstId).graphic.choice).not.toBe('photo');
    await first.getByTestId('caption-photo-open').click();
    await first.getByTestId('caption-photo-option').first().click();
    await expect(first.getByTestId('caption-photo-clear')).toBeVisible();

    // approve it: the post carries one image, the touched-up photo; a demo
    // touch-up uses no AI, so it asks for no "made with AI" label
    await first.getByRole('button', { name: /Approve and schedule on Sandbox · Photo Bakery/ }).click();
    await expect(first.getByTestId('caption-status')).toHaveText('Approved and scheduled');
    await expect(first.getByTestId('caption-graphic-ai-label')).toHaveCount(0);
    caption = (await week()).captions.find((c: any) => c.id === firstId);
    expect(caption.graphic.path).toMatch(/\/uploads\/.+\.jpe?g$/);
    expect(caption.graphic.madeWithAi).toBe(false);
    const post = (await (await api(`/posts/${caption.postId}`)).json()).posts[0];
    expect(post.integration.providerIdentifier).toBe('sandbox');
    const images = typeof post.image === 'string' ? JSON.parse(post.image) : post.image;
    expect(images).toHaveLength(1);
    expect(images[0].path).toBe(caption.graphic.path);
    const settings = typeof post.settings === 'string' ? JSON.parse(post.settings) : post.settings;
    expect(settings.made_with_ai).toBeUndefined();
    const attached = await page.request.get(caption.graphic.path);
    expect(attached.ok()).toBe(true);
    // fitted to a shape every platform accepts (4:5 to 1.91:1)
    const size = jpegSize(await attached.body());
    expect(size.width / size.height).toBeGreaterThanOrEqual(0.8);
    expect(size.width / size.height).toBeLessThanOrEqual(1.91);

    // the Sandbox page shows the image, without the AI label
    await page.goto(`/sandbox/${caption.postId}`);
    await expect(page.getByTestId('sandbox-post')).toBeVisible();
    await expect(page.getByTestId('sandbox-post-image')).toHaveCount(1);
    await expect(page.getByTestId('sandbox-post-ai-label')).toHaveCount(0);
    await page.getByTestId('sandbox-post').screenshot({ path: 'test-results/photos-sandbox-post.png' });

    // deleting the photo leaves the approved post's own copy in place
    await page.goto('/captions');
    await panel.getByTestId('photo-tile').click();
    await panel.getByTestId('photo-delete').click();
    await panel.getByTestId('photo-delete-confirm').click();
    await expect(panel.getByTestId('photos-empty')).toBeVisible();
    expect((await page.request.get(caption.graphic.path)).ok()).toBe(true);

    // phone width: nothing spills sideways
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(panel).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await site.close();
  }
});
