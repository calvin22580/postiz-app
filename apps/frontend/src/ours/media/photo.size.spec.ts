// OURS: what the browser test (ours/e2e/tests/uploads.spec.ts) can't bring about.
import { expect, it, vi } from 'vitest';
import { photoSize, shrinkPhoto, withoutWebp } from '@gitroom/frontend/ours/media/photo.size';

const png = (size: number) => new Blob([new Uint8Array(size)], { type: 'image/png' });

it('keeps the shrunk photo when making it lighter fails', async () => {
  // Node has no createImageBitmap, like an old browser
  const small = png(4_000_000);
  await expect(shrinkPhoto(png(9_000_000), async () => small)).resolves.toBe(small);
});

it('keeps the photo as it was picked when shrinking made it heavier', async () => {
  const picked = png(2_000_000);
  await expect(shrinkPhoto(picked, async () => png(4_500_000))).resolves.toBe(picked);
});

it.each([
  ['leaves a light moving WebP alone', 2, 1000, false],
  ['shrinks a WebP that stands still', 0, 1000, true],
  ['shrinks a heavy moving WebP', 2, 4_000_000, true],
] as const)('%s', async (_what, flags, size, shrunk) => {
  const start = new Uint8Array(size);
  start.set(new TextEncoder().encode('RIFF    WEBPVP8X'));
  start[20] = flags;
  const picked = new Blob([start], { type: 'image/webp' });
  const small = png(100);
  const shrink = vi.fn(async () => small);
  await expect(shrinkPhoto(picked, shrink)).resolves.toBe(shrunk ? small : picked);
  expect(shrink).toHaveBeenCalledTimes(shrunk ? 1 : 0);
});

it('makes a JPEG of a WebP of any size, and leaves the other pictures’ rule as it was', () => {
  const compressor = { opts: { ...photoSize } };
  const limit = (type: string) => withoutWebp(compressor, new Blob(['a'], { type }), () => compressor.opts.convertSize);
  expect(limit('image/webp')).toBe(0);
  expect(limit('image/png')).toBe(Infinity);
  expect(limit('image/jpeg')).toBe(Infinity);
  expect(() => withoutWebp(compressor, new Blob([], { type: 'image/webp' }), () => { throw new Error('unreadable'); })).toThrow('unreadable');
  expect(limit('image/png')).toBe(Infinity);
});
