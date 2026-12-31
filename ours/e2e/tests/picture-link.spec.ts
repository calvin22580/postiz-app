// OURS: pictures from a web link. The owner pastes a link in the media library:
// a page is refused with an explanation, a picture is added. Needs the usual
// browser-test stack started with OURS_PICTURE_LINKS=true. See ours/README.md,
// "Pictures from a web link".
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test.skip(process.env.E2E_PICTURE_LINKS !== 'on', 'needs the stack started with OURS_PICTURE_LINKS=true');

test('an owner adds a picture from its web link', async ({ page }) => {
  const picture = await (async () => {
    await page.setContent('<body style="margin:0;background:#2f6f4f"></body>');
    return page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 400 } });
  })();
  const site = http.createServer((req, res) => {
    const isPicture = req.url === '/van-outside.png';
    res.writeHead(200, { 'content-type': isPicture ? 'image/png' : 'text/html' }).end(isPicture ? picture : '<p>Our photos</p>');
  });
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

  try {
    await signUp(page);
    await page.goto('/media');
    // an empty library has its buttons under this, not at the top
    await expect(page.getByText('have any media yet')).toBeVisible();
    await page.getByTestId('picture-link-open').last().click();
    await page.getByTestId('picture-link-url').fill(`${base}/photos`);
    await page.getByTestId('picture-link-add').click();
    await expect(page.getByTestId('picture-link-error')).toContainText('opens a web page, not a picture');
    await expect(page.getByTestId('picture-link-url')).toHaveValue(`${base}/photos`);

    await page.getByTestId('picture-link-url').fill(`${base}/van-outside.png`);
    await page.getByTestId('picture-link-url').press('Enter');
    await expect(page.getByText('Picture added to your library')).toBeVisible();
    await expect(page.getByTestId('picture-link-url')).toHaveCount(0);
    await expect(page.getByText('van-outside.jpg')).toBeVisible();
  } finally {
    await new Promise((done) => site.close(done));
  }
});
