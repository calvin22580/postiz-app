// OURS: photos are shrunk in the browser before they are uploaded
// (ours/media/photo.size.ts). Facebook refuses photos over 4 MB, so a heavy PNG
// becomes a JPEG, unless parts of it are see-through: then it stays a PNG and is
// made smaller. Needs only the stack running.
import { expect, Page, test } from '@playwright/test';
import { signUp } from './helpers';

// Random dots, the heaviest thing a PNG can hold; see-through ones have a clear edge.
const dots = (page: Page, seeThrough: boolean) =>
  page.evaluate(async (clear) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1600;
    const context = canvas.getContext('2d')!;
    const picture = context.createImageData(1200, 1600);
    for (let at = 0; at < picture.data.length; at += 65536) {
      crypto.getRandomValues(picture.data.subarray(at, at + 65536));
    }
    for (let at = 3; at < picture.data.length; at += 4) picture.data[at] = 255;
    context.putImageData(picture, 0, 0);
    if (clear) context.clearRect(0, 0, 1200, 300);
    return canvas.toDataURL('image/png').split(',')[1];
  }, seeThrough);

for (const [name, seeThrough, type] of [
  ['a heavy PNG is saved as a light JPEG', false, 'image/jpeg'],
  ['a heavy see-through PNG stays see-through, and light', true, 'image/png'],
] as const) {
  test(name, async ({ page }) => {
    await signUp(page);
    await page.goto('/media');
    const buffer = Buffer.from(await dots(page, seeThrough), 'base64');
    expect(buffer.length).toBeGreaterThan(4_000_000);

    await page.locator('input[type=file]').first().setInputFiles({ name: 'Dots.png', mimeType: 'image/png', buffer });
    const saved = page.locator('img[src*="/uploads/"]').first();
    await expect(saved).toBeVisible({ timeout: 30_000 });

    const answer = await page.request.get((await saved.getAttribute('src'))!);
    expect(answer.headers()['content-type']).toContain(type);
    expect((await answer.body()).length).toBeLessThanOrEqual(3_500_000);

    const corner = await saved.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(img, 0, 0);
      return { clear: context.getImageData(2, 2, 1, 1).data[3] === 0, shape: img.naturalWidth / img.naturalHeight };
    });
    expect(corner.clear).toBe(seeThrough);
    expect(corner.shape).toBeCloseTo(3 / 4, 2);
  });
}
