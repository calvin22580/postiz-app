// @vitest-environment jsdom
// OURS (2026-12-27): the media library's window is fetched after the page,
// at the first click or key press.
import { afterEach, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

vi.mock('@gitroom/frontend/components/media/media.component', () => ({
  ShowMediaBoxModal: () => h('p', null, 'library ready'),
}));
vi.mock('@gitroom/frontend/components/launches/helpers/media.settings.component', () => ({
  MediaSettingsLayout: () => h('p', null, 'settings ready'),
}));

import { MediaWindows } from '@gitroom/frontend/ours/speed/media.windows';

afterEach(cleanup);

it.each([
  ['key press', () => fireEvent.keyDown(document.body, { key: 'Tab' })],
  ['tap', () => fireEvent.pointerDown(document.body)],
  ['click alone, as from a screen reader', () => fireEvent.click(document.body)],
])('draws nothing until the first %s, then both windows', async (_, start) => {
  const { container } = render(h(MediaWindows));
  expect(container.textContent).toBe('');
  start();
  await waitFor(() => expect(container.textContent).toBe('library readysettings ready'));
});
