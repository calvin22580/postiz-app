// OURS: photo touch-ups. The owner adds their own photo to the weekly posts
// screen, asks for touch-ups, chooses which version posts get, uses the photo
// on a post and approves it. The Sandbox post carries the photo and asks for
// the "made with AI" label. Needs the stack running with
// SANDBOX_CHANNEL_ENABLED=true, OURS_PHOTO_EDITS=true, OURS_BILLING_MODE=test,
// OURS_CRAWLER_ALLOW_PRIVATE=true, and no ANTHROPIC_API_KEY or
// OURS_GEMINI_API_KEY (demo writer and demo touch-ups, no AI cost). Skips
// itself when photo touch-ups are off. The second test covers "Ask for a
// change" and "Words on your photo": it needs OURS_PHOTO_ASK=true and
// OURS_PHOTO_WORDS=true too, and skips itself without them. The third covers
// "Turn this photo into an advert": it needs OURS_PHOTO_WORDS=true,
// OURS_PHOTO_ADVERTS=true and OURS_AI_CREDITS=150, and no OURS_FAL_API_KEY
// (demo adverts, no AI cost). The last covers the Photos screen, and needs
// OURS_PHOTO_WORDS=true. See ours/README.md.
import { expect, test } from '@playwright/test';
import zlib from 'node:zlib';
import { BACKEND, query, setUkDates, signUp } from './helpers';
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
    // (sent for the business on screen, so only the own-photo check refuses it)
    const { organizationId } = await photos();
    const refused = await page.request.post(`${BACKEND}/ours/photos`, {
      headers: { auth, 'content-type': 'application/json' },
      data: { dataUrl: `data:image/png;base64,${PHOTO.toString('base64')}`, ownPhoto: false, organizationId },
    });
    expect(refused.status()).toBe(400);
    expect(JSON.stringify(await refused.json())).toContain('Confirm this is your photo to use.');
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

test('owners ask for a change in their own words, and put words and their logo on a photo', async ({ page }) => {
  const site = await startTestSite();
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const api = (path: string) => page.request.get(`${BACKEND}${path}`, { headers: { auth } });
    const photos = async () => (await api('/ours/photos')).json();
    const before = await photos();
    test.skip(
      !before.on || !before.words || !before.kinds.some((k: any) => k.key === 'ask'),
      'the typing box or the words are off (OURS_PHOTO_ASK, OURS_PHOTO_WORDS)'
    );

    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Words Bakery');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);
    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });
    await page.goto('/captions');
    await page.getByRole('button', { name: 'Write next week’s posts' }).click();
    await expect(page.getByTestId('captions-summary')).toBeVisible({ timeout: 90_000 });

    const panel = page.getByTestId('photos-panel');
    await panel.getByTestId('photo-own-checkbox').check();
    await panel.getByTestId('photo-input').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PHOTO });
    const detail = panel.getByTestId('photo-detail');
    await expect(detail).toBeVisible();

    // the typing box comes first, with examples to start from
    await expect(detail.getByTestId('photo-edit-kind')).toHaveValue('ask');
    await expect(detail.getByTestId('photo-edit-button')).toBeDisabled();
    await detail.getByTestId('photo-ask-example').first().click();
    await expect(detail.getByTestId('photo-ask-note')).toHaveValue('Make it look like early evening light');

    // a change that would mislead customers is refused, and costs nothing: even
    // when the first answer to say so was read just before it was given back
    let stale = true;
    const photosAnswers = /\/ours\/photos(\/[^/]+\/edit)?$/;
    await page.route(photosAnswers, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      if (stale && json.photos?.[0]?.edit?.status === 'FAILED') {
        stale = false;
        json.allowance.used = 1;
      }
      await route.fulfill({ response, json });
    });
    await detail.getByTestId('photo-ask-note').fill('Add a crowd of happy customers');
    await detail.getByTestId('photo-edit-button').click();
    await expect(detail.getByTestId('photo-edit-failed')).toContainText('We can’t add something that wasn’t there', { timeout: 60_000 });
    await expect(detail.getByTestId('photo-ask-note')).toHaveValue('Add a crowd of happy customers');
    await expect.poll(() => stale).toBe(false);
    await expect(panel.getByTestId('photos-allowance')).toHaveText(/^0 of \d+ touch-ups used/);
    await page.unroute(photosAnswers);
    await panel.screenshot({ path: 'test-results/photos-ask-refused.png' });

    // one that keeps it true goes ahead, labelled as a demo
    await detail.getByTestId('photo-ask-note').fill('Make it look like early evening light');
    await detail.getByTestId('photo-edit-button').click();
    await expect(detail.getByTestId('photo-edited-badge')).toHaveText('Ask for a change. Demo touch-up, no AI', { timeout: 60_000 });
    await expect(panel.getByTestId('photos-allowance')).toHaveText(/^1 of \d+ touch-ups used/);
    // the next change starts from the touched-up photo, unless they say otherwise
    await expect(detail.getByTestId('photo-edit-from')).toHaveValue('edited');
    await expect
      .poll(() => detail.getByTestId('photo-edited').locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await panel.screenshot({ path: 'test-results/photos-ask.png' });
    await detail.getByTestId('photo-original-use').click();
    await expect(detail.getByTestId('photo-original-used')).toBeVisible();
    await expect(detail.getByTestId('photo-edit-from')).toHaveValue('original');

    // words: no logo yet, so only words can go on
    const words = detail.getByTestId('photo-words');
    await expect(words.getByTestId('photo-words-save')).toBeDisabled();
    await expect(words.getByTestId('photo-words-logo')).toBeDisabled();
    await words.getByTestId('photo-words-text').fill('Open late 🎉');
    await words.getByTestId('photo-words-save').click();
    await expect(detail.getByTestId('photo-error')).toContainText('We can’t draw “🎉”');
    await words.getByTestId('photo-words-text').fill('Fresh sourdough, £4.50 a loaf');
    await words.getByTestId('photo-words-save').click();
    await expect(words.getByTestId('photo-words-image')).toBeVisible();
    await expect(words.getByTestId('photo-words-save')).toBeDisabled();

    // on a post: the same picture, and it isn't AI, so no AI label
    const first = page.getByTestId('caption-card').first();
    await first.getByTestId('caption-photo-open').click();
    await first.getByTestId('caption-photo-option').first().click();
    await expect(first.getByTestId('caption-graphic-info')).toHaveText('Your photo');
    const week = async () => (await (await api('/ours/captions')).json()).week;
    const id = (await week()).captions[0].id;
    const onPost = async () => (await api(`/ours/captions/${id}/graphic`)).body();
    const photoId = (await photos()).photos[0].id;
    const withWords = await onPost();
    expect(withWords.equals(await (await api(`/ours/photos/${photoId}/image`)).body())).toBe(true);

    // a logo and a new brand colour reach the photo and the post
    const kit = page.getByTestId('brand-kit');
    await kit.getByText('Your graphics').click();
    await kit.getByTestId('brand-logo-input').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: shopFront(200, 120) });
    await expect(kit.getByTestId('brand-logo')).toBeVisible();
    await expect(words.getByTestId('photo-words-logo')).toBeEnabled();
    await words.getByTestId('photo-words-logo').check();
    await words.getByTestId('photo-words-style').selectOption('shade');
    await words.getByTestId('photo-words-save').click();
    await expect(words.getByTestId('photo-words-save')).toBeDisabled();
    await expect(words.getByTestId('photo-words-image')).toHaveAttribute('alt', /and your logo/);
    expect((await onPost()).equals(withWords)).toBe(false);
    await panel.screenshot({ path: 'test-results/photos-words.png' });
    await first.screenshot({ path: 'test-results/photos-words-on-post.png' });

    await first.getByRole('button', { name: /Approve and schedule on Sandbox · Words Bakery/ }).click();
    await expect(first.getByTestId('caption-status')).toHaveText('Approved and scheduled');
    await expect(first.getByTestId('caption-graphic-ai-label')).toHaveCount(0);
    const caption = (await week()).captions.find((c: any) => c.id === id);
    expect(caption.graphic.madeWithAi).toBe(false);
    const attached = await page.request.get(caption.graphic.path);
    expect(jpegSize(await attached.body())).toEqual({ width: 800, height: 600 });

    // taking the words off leaves the approved post's own copy alone
    await words.getByTestId('photo-words-remove').click();
    await expect(words.getByTestId('photo-words-image')).toHaveCount(0);
    await expect(words.getByTestId('photo-words-text')).toHaveValue('');
    expect((await photos()).photos[0].words).toBeNull();
    expect((await page.request.get(caption.graphic.path)).ok()).toBe(true);

    // phone width: nothing spills sideways
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(words).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await panel.screenshot({ path: 'test-results/photos-words-phone.png' });
  } finally {
    await site.close();
  }
});

test('owners turn a photo into an advert, change its words and look, and use it on a post', async ({ page }) => {
  const site = await startTestSite();
  try {
    await signUp(page);
    await setUkDates(page, { enabled: false });
    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const api = (path: string) => page.request.get(`${BACKEND}${path}`, { headers: { auth } });
    const photos = async () => (await api('/ours/photos')).json();
    const before = await photos();
    test.skip(!before.on || !before.adverts?.demo || before.adverts.credits.limit !== 150, 'demo adverts are off (OURS_PHOTO_ADVERTS, OURS_AI_CREDITS=150)');

    await page.getByText('Sandbox (test only, never publishes)').first().click();
    await page.fill('input[name="name"]', 'Advert Candles');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.waitForURL(/added=sandbox/);
    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toBeVisible({ timeout: 90_000 });
    await page.goto('/captions');
    await page.getByRole('button', { name: 'Write next week’s posts' }).click();
    await expect(page.getByTestId('captions-summary')).toBeVisible({ timeout: 90_000 });

    const panel = page.getByTestId('photos-panel');
    await panel.getByTestId('photo-own-checkbox').check();
    await panel.getByTestId('photo-input').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PHOTO });
    const detail = panel.getByTestId('photo-detail');
    const card = detail.getByTestId('photo-advert');
    await expect(card).toBeVisible();
    // closed until asked for
    await expect(card.getByTestId('advert-make')).toHaveCount(0);
    await card.getByTestId('photo-advert-open').click();
    await expect(card.getByTestId('advert-credits')).toContainText('150 of 150 AI credits left in your free trial');
    await expect(card.getByTestId('advert-ai-note')).toContainText('Demo mode');
    await card.getByTestId('advert-look-photo').check();
    await expect(card.getByTestId('advert-make')).toHaveText('Make advert');
    await card.getByTestId('advert-look-tabletop').check();
    await expect(card.getByTestId('advert-make')).toHaveText('Make advert (20 credits)');
    await card.getByTestId('advert-text').fill('Handmade candles');
    await card.getByTestId('advert-line').fill('£12 each, in the shop and online');
    await panel.screenshot({ path: 'test-results/photos-advert-form.png' });
    await card.getByTestId('advert-make').click();

    // it opens as a photo of its own, labelled as the demo it is
    await expect(detail.getByTestId('advert-badge')).toHaveText('Demo advert, no AI', { timeout: 60_000 });
    await expect(detail.getByTestId('advert-image')).toHaveAttribute('alt', /Handmade candles/);
    await expect(panel.getByTestId('photo-tile')).toHaveCount(2);
    await expect(detail.getByTestId('photo-edit-button')).toHaveCount(0);
    expect((await photos()).adverts.credits.used).toBe(20);
    await expect(detail.getByTestId('photo-words-text')).toHaveValue('Handmade candles');
    await expect(detail.getByTestId('photo-words-line')).toHaveValue('£12 each, in the shop and online');
    // its words always go under the product
    await expect(detail.getByTestId('photo-words-style')).toBeVisible();
    await expect(detail.getByTestId('photo-words-place')).toHaveCount(0);
    const advertId = (await photos()).photos[0].id;
    const picture = async () => (await api(`/ours/photos/${advertId}/image`)).body();
    const first = await picture();
    await expect(detail.getByTestId('advert-image')).toBeVisible();
    await panel.screenshot({ path: 'test-results/photos-advert.png' });

    // the longest words allowed still leave the product clear
    await detail.getByTestId('photo-words-text').fill('Handmade candles poured in small batches in Leeds and ready to post on Mondays'.padEnd(80, '!'));
    await detail.getByTestId('photo-words-line').fill('£12 each or three for £30, in the shop, at the Saturday market and online with free posting'.slice(0, 90));
    await detail.getByTestId('photo-words-save').click();
    await expect(detail.getByTestId('advert-image')).toHaveAttribute('alt', /small batches/);
    await detail.getByTestId('advert').screenshot({ path: 'test-results/photos-advert-long-words.png' });

    // new words are free
    await detail.getByTestId('photo-words-text').fill('Candles made in Leeds');
    await detail.getByTestId('photo-words-save').click();
    await expect(detail.getByTestId('advert-image')).toHaveAttribute('alt', /Candles made in Leeds/);
    expect((await picture()).equals(first)).toBe(false);
    expect((await photos()).adverts.credits.used).toBe(20);

    // another look takes its place, with the same words
    await card.getByTestId('photo-advert-open').click();
    await card.getByTestId('advert-look-colour').check();
    await card.getByTestId('advert-shape').selectOption('square');
    await card.getByTestId('advert-make').click();
    await expect(detail.getByTestId('advert-credits')).toContainText('125 of 150', { timeout: 60_000 });
    await expect.poll(async () => (await photos()).photos[0].edit.status, { timeout: 60_000 }).toBe('READY');
    await expect(panel.getByTestId('photo-tile')).toHaveCount(2);
    expect(jpegSize(await picture())).toMatchObject({ width: 2048, height: 2048 });
    await expect(detail.getByTestId('advert-image')).toHaveAttribute('alt', /Candles made in Leeds/);

    // on a post, and approved: the same picture, and no AI label for a demo
    const post = page.getByTestId('caption-card').first();
    await post.getByTestId('caption-photo-open').click();
    await post.getByRole('option', { name: 'Your advert' }).click();
    await expect(post.getByTestId('caption-graphic-info')).toHaveText('Your advert, demo without AI');
    await expect(post.getByRole('img').first()).toBeVisible();
    await post.screenshot({ path: 'test-results/photos-advert-on-post.png' });
    await post.getByRole('button', { name: /Approve and schedule on Sandbox · Advert Candles/ }).click();
    await expect(post.getByTestId('caption-status')).toHaveText('Approved and scheduled');
    const caption = (await (await api('/ours/captions')).json()).week.captions[0];
    expect(caption.graphic.madeWithAi).toBe(false);
    expect(jpegSize(await (await page.request.get(caption.graphic.path)).body())).toEqual({ width: 2048, height: 2048 });

    // the photo it came from can go: the advert has its own copy
    await panel.getByTestId('photo-tile').last().click();
    await expect(detail.getByTestId('photo-advert')).toBeVisible();
    await detail.getByTestId('photo-delete').click();
    await detail.getByTestId('photo-delete-confirm').click();
    await expect(panel.getByTestId('photo-tile')).toHaveCount(1);
    await panel.getByTestId('photo-tile').first().click();
    await expect(detail.getByTestId('advert-image')).toBeVisible();

    // phone width: nothing spills sideways
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(detail.getByTestId('advert-image')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await panel.screenshot({ path: 'test-results/photos-advert-phone.png' });
  } finally {
    await site.close();
  }
});

test('owners use a photo from the Photos screen in an ordinary post', async ({ page }) => {
  await signUp(page);
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
  const api = (path: string) => page.request.get(`${BACKEND}${path}`, { headers: { auth } });
  const photos = async () => (await api('/ours/photos')).json();
  test.skip(!(await photos()).words, 'words on photos are off (OURS_PHOTO_WORDS)');

  // before there is a channel to post to
  await page.goto('/photos');
  const panel = page.getByTestId('photos-panel');
  await panel.getByTestId('photo-own-checkbox').check();
  await panel.getByTestId('photo-input').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PHOTO });
  const detail = panel.getByTestId('photo-detail');
  const use = detail.getByTestId('photo-use-button');
  await use.click();
  await expect(detail.getByTestId('photo-error')).toHaveText('Add a channel first, then use your photo in a post.');
  await detail.getByRole('link', { name: 'Add a channel' }).click();
  await page.waitForURL(/\/launches/);
  await page.getByText('Sandbox (test only, never publishes)').first().click();
  await page.fill('input[name="name"]', 'Photos Bakery');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForURL(/added=sandbox/);

  // words typed but not saved aren't on the picture yet
  await page.goto('/launches');
  await page.getByRole('link', { name: 'Photos' }).click();
  await page.waitForURL(/\/photos$/);
  await panel.getByTestId('photo-tile').click();
  await expect(use).toBeEnabled();
  await detail.getByTestId('photo-words-text').fill('Fresh sourdough, £4.50 a loaf');
  await expect(use).toBeDisabled();
  await detail.getByTestId('photo-words-save').click();
  await expect(detail.getByTestId('photo-words-image')).toBeVisible();
  await expect(use).toBeEnabled();
  await page.screenshot({ path: 'test-results/photos-screen.png', fullPage: true });

  // the post editor opens with the picture, and only the owner schedules it
  await use.click();
  const editor = page.locator('.ProseMirror').first();
  await expect(editor).toBeVisible();
  const [copy] = await query('SELECT "mediaId" FROM ours_photo_copy WHERE "photoId" = $1', [(await photos()).photos[0].id]);
  // as if AI had a part in it: the demo here uses none
  await query('UPDATE ours_photo_copy SET "madeWithAi" = true WHERE "mediaId" = $1', [copy.mediaId]);
  await page.screenshot({ path: 'test-results/photos-screen-editor.png' });
  await editor.click();
  await page.keyboard.type('Baked this morning.');

  // no answer from the server: closing the editor doesn't say the post is saved
  await page.route(`${BACKEND}/posts`, (route) => route.abort());
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByText('Unconfirmed — ').first()).toBeVisible();
  await page.getByText('Post Preview', { exact: true }).locator('xpath=following-sibling::div').locator('svg').click();
  await page.getByRole('button', { name: 'Yes, close it!' }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByTestId('photos-post-saved')).toHaveCount(0);
  await page.unroute(`${BACKEND}/posts`);

  await use.click();
  await editor.click();
  await page.keyboard.type('Baked this morning.');
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByTestId('photos-post-saved')).toContainText('Your post is saved in your calendar.', { timeout: 30_000 });

  const [post] = await query('SELECT id, image, settings, state FROM "Post" WHERE image LIKE $1', [`%${copy.mediaId}%`]);
  expect(post.state).toBe('QUEUE');
  expect(JSON.parse(post.settings).made_with_ai).toBe(true);
  const [image] = JSON.parse(post.image);
  const attached = await (await page.request.get(image.path)).body();
  expect(attached.equals(await (await api(`/ours/photos/${(await photos()).photos[0].id}/image`)).body())).toBe(true);

  // used again, it is the same picture in the media library
  await use.click();
  await expect(editor).toBeVisible();
  expect(await query('SELECT id FROM ours_photo_copy WHERE "photoId" = $1', [(await photos()).photos[0].id])).toHaveLength(1);

  // phone width: nothing spills sideways
  await page.goto('/photos');
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByTestId('photo-tile').click();
  await expect(use).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/photos-screen-phone.png', fullPage: true });
});
