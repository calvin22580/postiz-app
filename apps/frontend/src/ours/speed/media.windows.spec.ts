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

it('draws nothing until the first click or key press, then both windows', async () => {
  const { container } = render(h(MediaWindows));
  expect(container.textContent).toBe('');
  fireEvent.keyDown(document.body, { key: 'Tab' });
  await waitFor(() => expect(container.textContent).toBe('library readysettings ready'));
});
