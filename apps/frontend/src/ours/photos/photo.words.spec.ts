// @vitest-environment jsdom
// OURS: "Words on your photo" (photo touch-ups). Taking the words off empties
// the form, but never loses what the owner typed while they came off.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Photo } from '@gitroom/frontend/ours/photos/photos.hooks';

vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({ usePhotoImage: () => ({ data: undefined, error: undefined }) }));
vi.mock('@gitroom/frontend/ours/captions/caption.card', () => ({ PrimarySmallButton: (): null => null }));

import { PhotoWordsForm } from './photo.words';

afterEach(cleanup);

const photo = { id: 'p1', version: 1, words: { text: 'Open late', line: 'Every Friday', place: 'bottom', style: 'band', logo: true } } as unknown as Photo;
const options = {
  max: 60,
  places: [{ key: 'bottom', label: 'Bottom' }],
  styles: [{ key: 'band', label: 'Band' }],
  hasLogo: true,
} as any;

const line = () => screen.getByTestId<HTMLInputElement>('photo-words-line');
const text = () => screen.getByTestId<HTMLInputElement>('photo-words-text');
const logo = () => screen.getByTestId<HTMLInputElement>('photo-words-logo');

// presses "Take off", and answers it when told to
const takeOff = () => {
  let answer: (ok: boolean) => void = () => undefined;
  const send = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
  render(createElement(PhotoWordsForm, { photo, options, brandColour: '#1F5F5B', busy: false, send }));
  fireEvent.click(screen.getByTestId('photo-words-remove'));
  return (ok: boolean) => act(async () => answer(ok));
};

it('empties the form once the words are off, and keeps it when they couldn’t be taken off', async () => {
  await takeOff()(true);
  expect([text().value, line().value, logo().checked]).toEqual(['', '', false]);
  cleanup();
  await takeOff()(false);
  expect([text().value, line().value, logo().checked]).toEqual(['Open late', 'Every Friday', true]);
});

it('keeps new words typed while the old ones came off', async () => {
  const answer = takeOff();
  fireEvent.change(text(), { target: { value: 'Closed Monday' } });
  fireEvent.change(line(), { target: { value: 'Back on Tuesday' } });
  await answer(true);
  expect([text().value, line().value, logo().checked]).toEqual(['Closed Monday', 'Back on Tuesday', false]);
});
