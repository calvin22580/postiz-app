// OURS: no website: the owner types their business name and one thing they
// do, checks the profile, and goes on to a first week of posts. Nothing is
// read from the web. Also: a save that can't be confirmed keeps what they
// typed, a form from before a change in another tab saves nothing, and after
// a failed read again they can go back to what they saved. Needs the stack
// running as for the other browser tests (no ANTHROPIC_API_KEY, so the week
// is written by the demo writer; OURS_CRAWLER_ALLOW_PRIVATE=true for the test
// site). See ours/README.md.
import { expect, Page, Route, test } from '@playwright/test';
import { BACKEND, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';

const MANUAL = '**/ours/business-profile/manual';

// A stand-in answer from the backend, allowed across origins like the real one.
const answer = (route: Route, body: string, contentType: string) => {
  const headers = {
    'access-control-allow-origin': route.request().headers()['origin'] || '*',
    'access-control-allow-credentials': 'true',
  };
  if (route.request().method() === 'OPTIONS') {
    return route.fulfill({
      status: 204,
      headers: {
        ...headers,
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers': route.request().headers()['access-control-request-headers'] || '',
      },
    });
  }
  return route.fulfill({ status: 200, contentType, headers, body });
};

const authHeaders = async (page: Page) => {
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')?.value;
  return { auth: auth!, 'content-type': 'application/json' };
};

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

test('keeps what the owner typed when a save can’t be confirmed, saves once, and fits a small phone', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/business-profile');
  await expect(page.getByText('Let’s get to know your business')).toBeVisible();
  const uncaught: string[] = [];
  page.on('pageerror', (e) => uncaught.push(e.message));

  // on a small phone the website box is still a full-size box
  const website = await page.getByLabel('Your website address').boundingBox();
  expect(website!.height).toBeGreaterThanOrEqual(44);

  await page.getByRole('button', { name: 'Enter my details instead' }).click();
  const name = page.getByLabel('Business name');
  const service = page.getByLabel('One thing you do or sell');
  const save = page.getByRole('button', { name: 'Save my details' });
  await name.fill('Holloway Plumbing');
  await service.fill('Boiler servicing');
  for (const control of [name, service, save]) {
    const box = await control.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  }

  // the connection drops: a warning, the button back, nothing lost
  await page.route(MANUAL, (route) => route.abort('internetdisconnected'));
  await save.click();
  await expect(page.getByTestId('profile-owner-error')).toContainText('couldn’t confirm that was saved');
  await expect(save).toBeEnabled();
  await expect(name).toHaveValue('Holloway Plumbing');
  await expect(service).toHaveValue('Boiler servicing');
  await page.unroute(MANUAL);

  // an answer that isn't a saved profile (a proxy's error page, say)
  await page.route(MANUAL, (route) => answer(route, '<html>Down for maintenance</html>', 'text/html'));
  await save.click();
  await expect(page.getByTestId('profile-owner-error')).toContainText('couldn’t confirm that was saved');
  await expect(save).toBeEnabled();
  await expect(name).toHaveValue('Holloway Plumbing');
  await page.unroute(MANUAL);

  // a double click saves once, and nothing else is started for them
  let sent = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/ours/business-profile/manual')) sent += 1;
  });
  await save.dblclick();
  await expect(page.getByTestId('profile-summary')).toContainText('Started from the details you gave us');
  expect(sent).toBe(1);
  await expect(page).toHaveURL(/\/business-profile/);
  expect(uncaught).toEqual([]);
});

test('a form from before a change in another tab saves nothing until the owner chooses the latest version', async ({ page }) => {
  await signUp(page);
  await page.goto('/business-profile');
  await page.getByRole('button', { name: 'Enter my details instead' }).click();
  await page.getByLabel('Business name').fill('Holloway Plumbing');
  await page.getByLabel('One thing you do or sell').fill('Boiler servicing');

  // meanwhile, another tab saves different details
  const headers = await authHeaders(page);
  const { context } = await (await page.request.get(`${BACKEND}/ours/business-profile`, { headers })).json();
  const other = await page.request.post(`${BACKEND}/ours/business-profile/manual`, {
    headers,
    data: { businessName: 'Holloway Heating', service: 'Boiler repairs', context },
  });
  expect(other.ok()).toBeTruthy();

  let manualPosts = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/ours/business-profile/manual')) manualPosts += 1;
  });

  const save = page.getByRole('button', { name: 'Save my details' });
  await save.click();
  const problem = page.getByTestId('profile-owner-error');
  await expect(problem).toContainText('changed in another tab or window');
  // stale form cannot be retried by clicking Save or pressing Enter until refreshed
  await expect(save).toBeDisabled();
  await page.getByLabel('Business name').press('Enter');
  expect(manualPosts).toBe(1);
  // nothing re-sent or swapped in: what they typed is still there
  await expect(page.getByLabel('Business name')).toHaveValue('Holloway Plumbing');

  await problem.getByRole('button', { name: 'Show the latest version' }).click();
  await expect(page.getByTestId('profile-field-businessName')).toContainText('Holloway Heating');
  await expect(page.locator('body')).not.toContainText('Holloway Plumbing');
});

test('after reading the website again fails, the owner goes back to everything saved', async ({ page }) => {
  const site = await startTestSite();
  let open = true;
  try {
    await signUp(page);
    await page.goto('/business-profile');
    await page.getByLabel('Your website address').fill(site.url);
    await page.getByRole('button', { name: 'Read my website' }).click();
    await expect(page.getByTestId('profile-summary')).toContainText('Built from 4 pages', { timeout: 90_000 });

    // the website can't be reached this time
    await site.close();
    open = false;
    await page.getByRole('button', { name: 'Read my website again' }).click();
    const keep = page.getByTestId('profile-keep');
    await expect(keep).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('profile-error')).toBeVisible();
    // manual replacement is not offered when earlier saved details exist
    await expect(page.getByRole('button', { name: 'Enter my details instead' })).toHaveCount(0);

    await keep.getByRole('button', { name: 'Keep my saved details' }).click();
    await expect(page.getByTestId('profile-summary')).toContainText('Built from 4 pages');
    await expect(page.getByTestId('profile-field-services')).toContainText('Sourdough loaves');
    await expect(page.getByTestId('profile-field-email')).toContainText('hello@harbourlane.example');
  } finally {
    if (open) await site.close();
  }
});
