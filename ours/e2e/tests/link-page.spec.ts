// OURS: the link page. The owner fills it in and puts it online, a visitor who
// isn't signed in opens it without being given a cookie, and taking it down
// takes it away. Needs the stack running with OURS_LINK_PAGE=true (backend and
// frontend). See ours/README.md, "Link page".
import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test.skip(process.env.E2E_LINK_PAGE !== 'on', 'needs the stack started with OURS_LINK_PAGE=true');

test('an owner puts a link page online, a visitor opens it, and it can be taken down', async ({ page, browser }) => {
  const name = `e2e-cafe-${Date.now()}`;
  await signUp(page);
  await page.goto('/link-page');
  await page.getByTestId('link-page-title').fill('E2E Test Cafe');
  await page.getByTestId('link-page-name').fill(name);
  await page.getByTestId('link-page-save').click();
  await expect(page.getByTestId('link-page-error')).toContainText('Add at least one way to reach you');

  await page.getByTestId('link-page-phone').fill('01632 960123');
  await page.getByTestId('link-page-whatsapp').fill('07700 900123');
  await page.getByTestId('link-page-add').click();
  await page.getByTestId('link-page-link-label').fill('See our menu');
  await page.getByTestId('link-page-link-url').fill('cafe.example.test/menu');
  await expect(page.getByTestId('link-page-preview')).toContainText('See our menu');
  await page.getByTestId('link-page-save').click();
  await expect(page.getByTestId('link-page-error')).toContainText('country code');
  await page.getByTestId('link-page-whatsapp').fill('+44 7700 900123');
  await page.getByTestId('link-page-save').click();
  await expect(page.getByTestId('link-page-online')).toContainText(`/l/${name}`);
  await expect(page.getByTestId('link-page-name')).toBeDisabled();

  const visitor = await browser.newContext();
  const visit = await visitor.newPage();
  expect((await visit.goto(`/l/${name}`))?.status()).toBe(200);
  await expect(visit.getByRole('heading', { level: 1 })).toHaveText('E2E Test Cafe');
  await expect(visit.getByRole('link', { name: 'Call 01632 960123' })).toHaveAttribute('href', 'tel:01632960123');
  await expect(visit.getByRole('link', { name: 'Message us on WhatsApp' })).toHaveAttribute('href', 'https://wa.me/447700900123');
  await expect(visit.getByRole('link', { name: 'See our menu' })).toHaveAttribute('href', 'https://cafe.example.test/menu');
  await expect(visit.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  expect(await visitor.cookies()).toEqual([]);

  await page.getByTestId('link-page-down').click();
  await expect(page.getByTestId('link-page-done')).toHaveText('Your page is no longer online.');
  expect((await visit.goto(`/l/${name}`))?.status()).toBe(404);
  await visitor.close();
});
