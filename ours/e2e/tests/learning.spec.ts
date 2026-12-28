// OURS: business learning. A new owner gives us their website, we read all of
// it, and they check what we learned: yes, change it, or not right. Needs the
// stack running with OURS_BUSINESS_LEARNING=true, OURS_BRAND_MEMORY=true and
// OURS_CRAWLER_ALLOW_PRIVATE=true (so the backend may read the local test
// site), and no ANTHROPIC_API_KEY (demo learner, no AI cost).
import { expect, test } from '@playwright/test';
import { BACKEND, signUp } from './helpers';
import { startTestSite } from './fixtures/test.site';
import { BLOG_ORIGIN, BLOG_SITE } from '../../../libraries/nestjs-libraries/src/ours/crawler/__fixtures__/blog.site';

test('reads a whole website, then the owner says what is right', async ({ page }) => {
  const pages = { ...BLOG_SITE };
  const site = await startTestSite(pages, BLOG_ORIGIN);
  try {
    await signUp(page);
    const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
    const overview = async () => (await page.request.get(`${BACKEND}/ours/learning`, { headers: { auth } })).json();
    test.skip(!(await overview()).on, 'OURS_BUSINESS_LEARNING is off');

    // the business profile points here
    await page.goto('/business-profile');
    await page.getByTestId('learning-link').getByRole('link', { name: 'What we’ve learned' }).click();
    const start = page.getByTestId('learning-start');
    const read = start.getByRole('button', { name: 'Read my website' });

    // nothing is read until they say the website is theirs
    await start.getByLabel('Your website address').fill('ftp://nope');
    await expect(read).toBeDisabled();
    await start.getByRole('checkbox').check();
    await read.click();
    await expect(start.getByRole('alert')).toContainText('Only web addresses');
    const refused = await page.request.post(`${BACKEND}/ours/learning/start`, {
      headers: { auth },
      data: { url: site.url, permitted: false },
    });
    expect(refused.status()).toBe(400);

    // read: main pages and blog posts, but not the page robots.txt keeps private
    await start.getByLabel('Your website address').fill(site.url);
    await read.click();
    await expect(page.getByTestId('learning-progress')).toBeVisible();
    await expect(page.getByTestId('learning-heading')).toHaveText('Here’s what we’ve learned about you', { timeout: 90_000 });
    await expect(page.getByTestId('learning-summary')).toContainText('We read 4 pages and 3 blog posts');
    await expect(page.getByTestId('learning-demo')).toBeVisible();
    await page.getByRole('button', { name: 'See what we read' }).click();
    await expect(page.getByTestId('learning-pages')).toContainText('Slow coffee, explained');
    await expect(page.getByTestId('learning-pages')).not.toContainText('Private events');

    // every fact shows where it came from; no reviews, comments or names
    const standFor = page.getByTestId('learning-group-stand-for');
    const opened = standFor.getByTestId('learning-fact').filter({ hasText: 'We opened in 2021' });
    await expect(opened.getByRole('link', { name: 'About Slow Corner' })).toHaveAttribute('href', `${site.url}about`);
    for (const left of ['Best flat white', 'Loved this', 'Priya', 'Jo Example', 'Sam Example']) {
      await expect(page.locator('body')).not.toContainText(left);
    }

    // changed, then the wrong one, then the rest in one go
    await opened.getByRole('button', { name: 'Change' }).click();
    await page.getByLabel('Put this right').fill('We opened in 2020, because every coffee shop rushed us out of the door');
    await page.getByTestId('learning-edit').getByRole('button', { name: 'Save' }).click();
    await expect(opened).toHaveCount(0);
    await standFor.getByTestId('learning-fact').filter({ hasText: 'twice a month' }).getByRole('button', { name: 'Not right' }).click();
    await expect(page.getByTestId('learning-turned-down')).toBeVisible();
    await standFor.getByRole('button', { name: 'Yes, that’s right' }).click();
    await expect(standFor).toHaveCount(0);
    await page.getByTestId('learning-group-do').getByRole('button', { name: 'All 3 are right' }).click();
    await expect(page.getByTestId('learning-group-do')).toHaveCount(0);

    // a price needs its own yes, on the screen and on the server. Two pages
    // give a different one, so the owner says which is right
    await page.getByRole('button', { name: 'Prices, offers, dates and awards' }).click();
    const price = page.getByTestId('learning-group-one-by-one');
    await expect(price.getByTestId('learning-fact')).toHaveCount(1);
    await expect(price.getByTestId('learning-fact-text')).toContainText('£45');
    await expect(price.getByTestId('learning-other')).toContainText('Another page, About Slow Corner, says: Classes cost £40 each');
    await expect(price.getByRole('button', { name: /are right/ })).toHaveCount(0);
    const { facts } = await overview();
    const bulk = await page.request.post(`${BACKEND}/ours/learning/facts/confirm`, {
      headers: { auth },
      data: { ids: facts.suggested.map((f: { id: string }) => f.id) },
    });
    expect(bulk.status()).toBe(400);
    await price.getByRole('button', { name: 'The second one' }).click();
    await expect(price).toHaveCount(0);
    expect((await overview()).facts.confirmed.find((f: { value: string }) => f.value.includes('£40')).sourceUrl).toBe(`${site.url}about`);

    // in their own words
    const add = page.getByTestId('learning-add');
    await add.getByLabel('What it’s about').selectOption('policy');
    await add.getByLabel('Something about your business').fill('Dogs are welcome all day');
    await add.getByRole('button', { name: 'Add' }).click();
    const confirmed = page.getByTestId('learning-confirmed');
    await expect(confirmed).toContainText('We can use 7 facts in your posts');
    await confirmed.getByRole('button', { name: 'Show all 7' }).click();
    await expect(confirmed).toContainText('Dogs are welcome all day');
    await expect(confirmed).toContainText('We opened in 2020');

    // an offer ends, or they say that it doesn't. One that already has isn't taken
    await add.getByLabel('What it’s about').selectOption('offer');
    await add.getByLabel('Something about your business').fill('Two flat whites for the price of one');
    await add.getByRole('button', { name: 'Add' }).click();
    await expect(add.getByRole('alert')).toContainText('choose its last day');
    await add.getByLabel('It doesn’t end').check();
    await expect(add.getByLabel('Last day it’s true')).toHaveCount(0);
    await add.getByLabel('It doesn’t end').uncheck();
    await add.getByLabel('Last day it’s true').fill('2030-01-31');
    await add.getByRole('button', { name: 'Add' }).click();
    await expect(confirmed).toContainText('We can use 8 facts in your posts');
    const offer = confirmed.getByTestId('learning-fact').filter({ hasText: 'Two flat whites' });
    await expect(offer).toContainText('Until 31/01/2030');
    // changing only its last day closes the box too
    await offer.getByRole('button', { name: 'Change' }).click();
    await confirmed.getByLabel('Last day it’s true').fill('2030-02-28');
    await confirmed.getByTestId('learning-edit').getByRole('button', { name: 'Save' }).click();
    await expect(offer).toContainText('Until 28/02/2030');
    // or saying that it goes on, never by leaving it empty
    await offer.getByRole('button', { name: 'Change' }).click();
    await confirmed.getByLabel('Last day it’s true').fill('');
    await confirmed.getByTestId('learning-edit').getByRole('button', { name: 'Save' }).click();
    await expect(confirmed.getByRole('alert')).toContainText('choose its last day');
    await confirmed.getByLabel('It doesn’t end').check();
    await confirmed.getByTestId('learning-edit').getByRole('button', { name: 'Save' }).click();
    await expect(offer).not.toContainText('Until');
    await offer.getByRole('button', { name: 'Change' }).click();
    await confirmed.getByLabel('It doesn’t end').uncheck();
    await confirmed.getByTestId('learning-edit').getByRole('button', { name: 'Save' }).click();
    await expect(confirmed.getByRole('alert')).toContainText('choose its last day');
    await confirmed.getByRole('button', { name: 'Cancel' }).click();
    const past = await page.request.post(`${BACKEND}/ours/learning/facts`, {
      headers: { auth },
      data: { category: 'offer', value: 'Two flat whites for one', trueUntil: '2020-01-31' },
    });
    expect(past.status()).toBe(400);
    await offer.getByRole('button', { name: 'Stop using it' }).click();
    await expect(confirmed).toContainText('We can use 7 facts in your posts');

    // being closed needs both its days, or that it's every week: we never guess
    // them from the words
    await add.getByLabel('What it’s about').selectOption('closed');
    await add.getByLabel('Something about your business').fill('Closed Thursday and Friday for a refit');
    await add.getByRole('button', { name: 'Add' }).click();
    await expect(add.getByRole('alert')).toContainText('choose the first and the last day');
    await add.getByLabel('First day').fill('2030-03-07');
    await add.getByLabel('Last day').fill('2030-03-08');
    await add.getByRole('button', { name: 'Add' }).click();
    await expect(confirmed).toContainText('We can use 8 facts in your posts');
    const closed = confirmed.getByTestId('learning-fact').filter({ hasText: 'Closed Thursday and Friday' });
    await expect(closed).toContainText('Starts on 07/03/2030 · Until 08/03/2030');
    // the same words for other days are another closure
    await add.getByLabel('Something about your business').fill('Closed Thursday and Friday for a refit');
    await add.getByLabel('First day').fill('2030-03-14');
    await add.getByLabel('Last day').fill('2030-03-15');
    await add.getByRole('button', { name: 'Add' }).click();
    await expect(closed).toHaveCount(2);
    await closed.nth(1).getByRole('button', { name: 'Stop using it' }).click();
    await expect(closed).toHaveCount(1);
    await closed.getByRole('button', { name: 'Change' }).click();
    await expect(confirmed.getByLabel('First day')).toHaveValue('2030-03-07');
    await confirmed.getByLabel('It’s every week').check();
    await expect(confirmed.getByLabel('First day')).toHaveCount(0);
    await confirmed.getByTestId('learning-edit').getByRole('button', { name: 'Save' }).click();
    await expect(closed).toContainText('Every week');
    await closed.getByRole('button', { name: 'Stop using it' }).click();
    await expect(confirmed).toContainText('We can use 7 facts in your posts');

    // how they sound was learned too, with the words that show it
    const voice = page.getByTestId('memory-folder-voice').getByTestId('memory-lesson').first();
    await expect(voice).toContainText('From how you write already');
    await voice.getByRole('button', { name: 'Why we think this' }).click();
    await expect(voice.getByTestId('memory-examples').getByRole('link').first()).toHaveAttribute('href', new RegExp(site.url));

    // read again: what they answered stays answered, and a new price is asked
    // about beside the one they said yes to. One without VAT needs the whole
    // price before posts can use it
    pages['/classes/latte-art'] = pages['/classes/latte-art']
      .replace('£45', '£48')
      .replace('just bring yourself.', 'just bring yourself. Hiring the whole room costs £80 + VAT an hour.');
    await page.getByRole('button', { name: 'Read my website again' }).click();
    await start.getByRole('checkbox').check();
    await start.getByRole('button', { name: 'Read it again' }).click();
    await expect(page.getByTestId('learning-progress')).toBeVisible();
    await expect(page.getByTestId('learning-heading')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('learning-confirmed')).toContainText('We can use 7 facts in your posts');
    await expect(page.getByTestId('learning-turned-down')).toBeVisible();
    const after = await overview();
    expect(after.facts.suggested.map((f: { value: string }) => f.value).join()).not.toMatch(/2021|twice a month|£4[05]/);
    await page.getByRole('button', { name: 'Prices, offers, dates and awards' }).click();
    const newPrice = price.getByTestId('learning-fact').filter({ hasText: '£48' });
    await expect(newPrice.getByTestId('learning-other')).toContainText('You told us before: Classes cost £40 each');
    await expect(newPrice.getByRole('button', { name: 'Neither' })).toHaveCount(0);
    await newPrice.getByRole('button', { name: 'The first one' }).click();
    await expect(newPrice).toHaveCount(0);
    await expect(price.getByTestId('learning-vat')).toContainText('This is before VAT');
    await expect(price.getByRole('button', { name: 'No, that’s all a customer pays' })).toHaveCount(0);
    await expect(price.getByRole('button', { name: 'Yes, that’s right' })).toHaveCount(0);
    await price.getByRole('button', { name: 'Give the whole price' }).click();
    await price.getByRole('button', { name: 'Save' }).click();
    await expect(price.getByRole('alert')).toContainText('Posts have to give the whole price');
    await page.getByLabel('Put this right').fill('Hiring the whole room costs £96 an hour');
    await price.getByRole('button', { name: 'Save' }).click();
    await expect(price.getByRole('alert')).toContainText('all a customer pays');
    await price.getByLabel('This is all a customer pays').check();
    await price.getByRole('button', { name: 'Save' }).click();
    await expect(price).toHaveCount(0);
    const used = (await overview()).facts.confirmed.map((f: { value: string }) => f.value).join();
    expect(used).toContain('£48');
    expect(used).toContain('£96');
    expect(used).not.toContain('£40');

    // the same read filled in the business profile
    await page.goto('/business-profile');
    await expect(page.getByTestId('profile-summary')).toContainText('Built from 4 pages');
  } finally {
    await site.close();
  }
});

test('of two prices for one thing, the last one they gave us is used', async ({ page }) => {
  await signUp(page);
  const headers = { auth: (await page.context().cookies()).find((c) => c.name === 'auth')!.value };
  const profile = `${BACKEND}/ours/business-profile`;
  test.skip(!(await (await page.request.get(`${BACKEND}/ours/learning`, { headers })).json()).on, 'OURS_BUSINESS_LEARNING is off');
  const context = async () => (await (await page.request.get(profile, { headers })).json()).context;
  const manual = { businessName: 'Curl Corner', service: 'Cut and blow dry £25', context: await context() };
  expect((await page.request.post(`${profile}/manual`, { headers, data: manual })).ok()).toBe(true);

  // the address of one page is read as one page, and they are told
  await page.goto('/learned');
  const address = page.getByTestId('learning-start').getByLabel('Your website address');
  await address.fill('https://directory.example/biz/curl-corner');
  await expect(page.getByTestId('learning-one-page')).toContainText('give us its front page');
  await address.fill('https://curl-corner.example/en-gb/');
  await expect(page.getByTestId('learning-one-page')).toHaveCount(0);
  await address.fill('https://directory.example/?shop=curl-corner');
  await expect(page.getByTestId('learning-one-page')).toBeVisible();
  await address.fill('https://curl-corner.example/?utm_source=insta');
  await expect(page.getByTestId('learning-one-page')).toHaveCount(0);

  // over the one in their profile
  const add = page.getByTestId('learning-add');
  const tell = async (words: string) => {
    await add.getByLabel('What it’s about').selectOption('price');
    await add.getByLabel('Something about your business').fill(words);
    await add.getByRole('button', { name: 'Add' }).click();
  };
  const leftOut = page.getByTestId('learning-left-out');
  await expect(leftOut).toHaveCount(0);
  await tell('Our cut and blow dry costs £30');
  await expect(leftOut).toContainText('Cut and blow dry £25');

  // over the one they gave us here before
  await tell('A cut and blow dry is £32');
  await expect(page.getByText('instead of “Our cut and blow dry costs £30”')).toBeVisible();
  const confirmed = page.getByTestId('learning-confirmed');
  await expect(confirmed).toContainText('We can use 1 fact in your posts');

  // and the profile again, once they put it right there
  await page.goto('/business-profile');
  const services = page.getByTestId('profile-field-services');
  await services.getByRole('button', { name: 'Edit' }).click();
  await services.getByRole('textbox').fill('Cut and blow dry £35');
  await services.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Your posts no longer use “A cut and blow dry is £32”')).toBeVisible();
  await page.goto('/learned');
  await expect(add).toBeVisible();
  await expect(confirmed).toHaveCount(0);
  await expect(leftOut).toHaveCount(0);
});

test('a post the owner pasted is kept until they take it away', async ({ page }) => {
  await signUp(page);
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')!.value;
  const { on, voice } = await (await page.request.get(`${BACKEND}/ours/learning`, { headers: { auth } })).json();
  test.skip(!on || !voice, 'OURS_BUSINESS_LEARNING or OURS_BRAND_MEMORY is off');

  await page.goto('/learned');
  const samples = page.getByTestId('learning-samples');
  await samples.getByRole('button', { name: 'Add a post' }).click();
  await samples.getByLabel('One of your own posts').fill('Too short');
  await samples.getByRole('button', { name: 'Add this post' }).click();
  await expect(samples.getByRole('alert')).toContainText('Paste a whole post');
  await samples.getByLabel('One of your own posts').fill('Kettle’s on.\nCome in out of the rain and stay a while.');
  await samples.getByRole('button', { name: 'Add this post' }).click();
  await expect(samples.getByTestId('learning-sample')).toContainText('Come in out of the rain');
  await samples.getByRole('button', { name: 'Take away' }).click();
  await expect(samples.getByTestId('learning-sample')).toHaveCount(0);
});
