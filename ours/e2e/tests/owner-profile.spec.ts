// OURS: no website: the owner types their business name and one thing they
// do, checks the profile, and goes on to a first week of posts. Nothing is
// read from the web. Needs the stack running as for the other browser tests
// (no ANTHROPIC_API_KEY, so the week is written by the demo writer). See
// ours/README.md.
import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('starts a profile from the owner’s own details, then writes a first week', async ({ page }) => {
  await signUp(page);
  await page.goto('/business-profile');
  await expect(page.getByText('Let’s get to know your business')).toBeVisible();

  // the way in without a website, under the website form
  const toggle = page.getByRole('button', { name: 'Enter my details instead' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('profile-owner-privacy')).toContainText('anything private');
  const save = page.getByRole('button', { name: 'Save my details' });
  await expect(save).toBeDisabled();

  await page.getByLabel('Business name').fill('Holloway Plumbing');
  await page.getByLabel('One thing you do or sell').fill('Boiler servicing');
  await save.click();

  // a profile in the owner's words, not labelled as read from a website or a demo
  await expect(page.getByTestId('profile-summary')).toContainText('Started from the details you gave us');
  await expect(page.getByTestId('profile-demo-notice')).toHaveCount(0);
  const name = page.getByTestId('profile-field-businessName');
  await expect(name).toContainText('Holloway Plumbing');
  await expect(name.getByTestId('owner-entered')).toHaveText('Added by you');
  await expect(page.getByTestId('profile-field-phone').getByTestId('not-found')).toHaveText('Not added yet.');
  await expect(page.locator('body')).not.toContainText('Not found on your website');
  await expect(page.getByRole('button', { name: 'Read my website again' })).toHaveCount(0);

  // still there after a reload
  await page.reload();
  await expect(page.getByTestId('profile-field-services')).toContainText('Boiler servicing');

  // on to the weekly posts, written from those two details
  await page.getByRole('link', { name: 'Go to your weekly posts' }).click();
  await page.waitForURL(/\/captions/);
  await page.getByRole('button', { name: 'Write next week’s posts' }).click();
  await expect(page.getByTestId('captions-summary')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('caption-text').first()).toContainText('Boiler servicing');
});
