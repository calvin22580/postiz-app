// @vitest-environment jsdom
// OURS (2026-12-27): a first visit no longer flips to right-to-left and back
// while the language loads (components/layout/html.component.tsx).
import { afterEach, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createInstance, type i18n } from 'i18next';

const mock = vi.hoisted(() => ({ settings: undefined as unknown }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useTranslationSettings: () => mock.settings,
}));

import { HtmlComponent } from '@gitroom/frontend/components/layout/html.component';

afterEach(cleanup);

it.each([
  ['en', 'ltr'],
  ['he', 'rtl'],
  ['ar', 'rtl'],
])('starts left-to-right, then follows %s', async (lng, dir) => {
  const settings: i18n = createInstance();
  expect(settings.dir()).toBe('rtl'); // i18next's own answer with no language
  mock.settings = settings;
  render(h(HtmlComponent));
  expect(document.documentElement.dir).toBe('ltr');
  await act(async () => {
    await settings.init({ lng, resources: { [lng]: { translation: {} } } });
  });
  expect(document.documentElement.dir).toBe(dir);
});

it('is right from the start when the language is already known', async () => {
  const settings = createInstance();
  await settings.init({ lng: 'he', resources: { he: { translation: {} } } });
  mock.settings = settings;
  render(h(HtmlComponent));
  expect(document.documentElement.dir).toBe('rtl');
});
