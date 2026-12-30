// OURS: small copies of the pictures in the media library.
import { afterEach, expect, it, vi } from 'vitest';
import type { SyntheticEvent } from 'react';
import { smallPicture } from '@gitroom/frontend/ours/speed/small.picture';

const photo = 'https://media.example.test/abc.jpg';
afterEach(() => vi.unstubAllEnvs());

it('is the full picture until it is switched on', () => {
  vi.stubEnv('NEXT_PUBLIC_OURS_SMALL_PICTURES', '');
  expect(smallPicture(photo)).toEqual({ src: photo });
});

it('asks for a small copy of our own pictures only', () => {
  vi.stubEnv('NEXT_PUBLIC_OURS_SMALL_PICTURES', 'https://media.example.test/');
  expect(smallPicture(photo).src).toBe(
    'https://media.example.test/cdn-cgi/image/width=480,fit=scale-down,format=auto,onerror=redirect/abc.jpg'
  );
  for (const other of [
    'https://media.example.test.evil.test/abc.jpg',
    'https://elsewhere.example.test/abc.jpg',
    'https://media.example.test/abc.gif', // may move
  ]) {
    expect(smallPicture(other)).toEqual({ src: other });
  }
});

it('shows the full picture when the small copy fails, once', () => {
  vi.stubEnv('NEXT_PUBLIC_OURS_SMALL_PICTURES', 'https://media.example.test');
  const { src, onError } = smallPicture(photo);
  const img = { src, dataset: {} as Record<string, string> };
  const failed = () => onError!({ currentTarget: img } as unknown as SyntheticEvent<HTMLImageElement>);
  failed();
  expect(img.src).toBe(photo);
  img.src = 'untouched';
  failed();
  expect(img.src).toBe('untouched');
});
