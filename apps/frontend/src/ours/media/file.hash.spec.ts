// OURS: the browser's fingerprint is the one upstream's sha256 package gives.
import { expect, it } from 'vitest';
import sha256 from 'sha256';
import { fileHashOf } from '@gitroom/frontend/ours/media/file.hash';

it.each(['', 'abc', 'é'.repeat(5000)])('matches upstream (%#)', async (text) => {
  const bytes = new TextEncoder().encode(text);
  expect(await fileHashOf(bytes.buffer as ArrayBuffer)).toBe(sha256(Buffer.from(bytes)));
});
