// @vitest-environment jsdom
// OURS (2026-12-27): the bell wrote dates the American way ("Dec 26, 2026 6:30
// PM") whatever the owner's date format setting said.
import { createElement as h } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { ShowNotification } from '@gitroom/frontend/components/notifications/notification.component';

const bell = () =>
  render(
    h(ShowNotification, {
      notification: { createdAt: '2025-07-26T17:30:00.000Z', content: 'Your post has been published' },
      newNotification: false,
    })
  ).container.textContent;

beforeEach(() => setUserTimezone('Europe/London'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  setUserTimezone(null);
});

it('follows the date format setting', () => {
  expect(bell()).toBe('Your post has been published26/07/2025 18:30');
  cleanup();
  localStorage.setItem('isUS', 'US');
  expect(bell()).toBe('Your post has been publishedJul 26, 2025 6:30 PM');
});
