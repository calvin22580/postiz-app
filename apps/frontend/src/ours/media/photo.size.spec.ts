// OURS: what the browser test (ours/e2e/tests/uploads.spec.ts) can't bring about.
import { expect, it } from 'vitest';
import { shrinkPhoto } from '@gitroom/frontend/ours/media/photo.size';

const png = (size: number) => new Blob([new Uint8Array(size)], { type: 'image/png' });

it('keeps the shrunk photo when making it lighter fails', async () => {
  // Node has no createImageBitmap, like an old browser
  const small = png(4_000_000);
  await expect(shrinkPhoto(png(9_000_000), async () => small)).resolves.toBe(small);
});
