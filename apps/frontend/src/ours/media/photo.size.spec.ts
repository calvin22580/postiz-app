import { expect, it } from 'vitest';
import { photoSize, withoutWebp } from './photo.size';

it('makes a JPEG of a WebP of any size, and leaves the other pictures’ rule as it was', () => {
  const compressor = { opts: { ...photoSize } };
  const limit = (type: string) => withoutWebp(compressor, new Blob(['a'], { type }), () => compressor.opts.convertSize);
  expect(limit('image/webp')).toBe(0);
  expect(limit('image/png')).toBe(Infinity);
  expect(limit('image/jpeg')).toBe(Infinity);
  expect(() => withoutWebp(compressor, new Blob([], { type: 'image/webp' }), () => { throw new Error('unreadable'); })).toThrow('unreadable');
  expect(limit('image/png')).toBe(Infinity);
});
