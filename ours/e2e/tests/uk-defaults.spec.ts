// UK date defaults and hidden developer screens, seen from a browser set to
// US English in New York, so no format here can come from the browser itself.
// Only a new owner's time zone does.
// Needs the stack running without NEXT_PUBLIC_DEFAULT_LOCALE,
// NEXT_PUBLIC_DEFAULT_TIMEZONE or NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS set.
import { test, expect } from '@playwright/test';
import { BACKEND, signUp } from './helpers';

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

const dateIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());

test('onboarding skips the Connect Agents step', async ({ page }) => {
  await signUp(page);
  await expect(page.getByText('Connect Your Channels')).toBeVisible();
  await expect(page.getByText('What happens next').first()).toBeVisible();
  await expect(page.getByText('Watch Tutorial')).toHaveCount(0);
  await expect(page.getByText('Connect Agents')).toHaveCount(0);

  // Continue goes straight to what happens next (our step, not upstream's
  // tutorial video), and Back returns to channels.
  await page.getByText('Continue without channels').click();
  await expect(page.getByTestId('onboarding-next-steps')).toBeVisible();
  await expect(page.getByText(/^Learn How to Use/)).toHaveCount(0);
  await expect(page.getByText('Connect Your AI Agent')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText('Connect Your Channels')).toBeVisible();
});

test('calendar shows DD/MM/YYYY and a 24-hour clock in the new owner’s own time zone', async ({ page }) => {
  await signUp(page);
  await page.goto('/launches');

  // Week view: the date range and the day headers use DD/MM/YYYY.
  await expect(
    page.getByText(/^\d{2}\/\d{2}\/\d{4} - \d{2}\/\d{2}\/\d{4}$/).first()
  ).toBeVisible();
  // Today is today in New York, and nothing says the times are somebody else's.
  await expect(page.getByText(dateIn('America/New_York'), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^Times here are/)).toHaveCount(0);
  // 24-hour clock in the hour column.
  await expect(page.getByText('13:00', { exact: true }).first()).toBeAttached();
  await expect(page.getByText(/^1:00 PM$/)).toHaveCount(0);

  // Settings show their time zone, the London default and the 24-hour clock.
  await page.goto('/settings');
  await expect(page.locator('select[name="timezone"]')).toHaveValue('America/New_York');
  await expect(page.locator('select[name="timezone"] option[value=""]')).toHaveText(
    'Automatic (Europe/London)'
  );
  await expect(page.locator('select[name="metric"]')).toHaveValue('GLOBAL');

  // The default is theirs to choose, and the calendar then says whose times it shows.
  await Promise.all([
    page.waitForEvent('load'),
    page.locator('select[name="timezone"]').selectOption(''),
  ]);
  await expect(page.locator('select[name="timezone"]')).toHaveValue('');
  await page.goto('/launches');
  await expect(page.getByText('Times here are London time.')).toBeVisible();
  await expect(page.getByText(dateIn('Europe/London'), { exact: true }).first()).toBeVisible();
});

test('settings hide the developer screens', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  await expect(page.getByText('Global Settings').first()).toBeVisible();
  // Off without OURS_TEAM_INVITES=true and a plan with team members, also by a
  // direct link, and the server refuses upstream's invitation either way.
  await expect(page.getByText('Teams', { exact: true })).toHaveCount(0);
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
  const invited = await page.request.post(`${BACKEND}/settings/team`, {
    headers: { auth },
    data: { email: 'colleague@example.invalid', role: 'USER', sendEmail: false },
  });
  expect(invited.status()).toBe(503);
  await expect(page.getByText('Agents / Dev')).toHaveCount(0);
  // Apps stays, showing only Approved Apps (where customers revoke access).
  await page.getByText('Apps', { exact: true }).first().click();
  await expect(page.getByText('Approved Apps').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approved Apps' })).toHaveCount(0);
  await expect(page.locator('a[href*="docs.postiz.com"]')).toHaveCount(0);

  // A direct link to a hidden tab falls back to Global Settings.
  await page.goto('/settings?tab=teams');
  await expect(page.getByText('Global Settings').first()).toBeVisible();
  await expect(page.getByText('Add another member')).toHaveCount(0);
  await page.goto('/settings?tab=agents');
  await expect(page.getByText('Global Settings').first()).toBeVisible();
  await expect(page.getByText('docs.postiz.com')).toHaveCount(0);
  await expect(page.locator('a[href*="docs.postiz.com"]')).toHaveCount(0);
});
