// @vitest-environment jsdom
// OURS (2026-12-27): the guides for people choosing a tool.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CALCULATOR_PATH, buyerGuides } from './buyers.mjs';
import { figures } from './buyers/social-media-tool-price-calculator.mjs';
import { site } from './site';

const root = site('open', 'all');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');

it.each(buyerGuides.map((guide) => [guide.path, guide] as const))('publishes %s with its own search details, date and sources', (path, { name, short }) => {
  const page = html(path);
  const url = 'https://kanosena.com' + path;
  expect(page.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
  expect(page.querySelectorAll('h1')).toHaveLength(1);
  expect(page.title.length).toBeLessThanOrEqual(60);
  const description = page.querySelector('meta[name=description]')!.getAttribute('content')!;
  expect(description.length).toBeGreaterThan(70);
  expect(description.length).toBeLessThanOrEqual(160);
  expect(read('sitemap.xml')).toContain(`<loc>${url}</loc>`);
  const card = html('/social-media-for/').querySelector(`main a[href="${path}"]`);
  expect(card?.querySelector('h3')?.textContent).toBe(name);
  expect(card?.textContent).toContain(short);

  const main = page.querySelector('main')!;
  expect(main.textContent).not.toMatch(/&lt;|undefined|NaN|\$\{|To be written/);
  expect(main.textContent).not.toMatch(/(at|then|it’s) £29 a month|one plan|No yearly plan/);
  expect(page.querySelector('.hero .small')!.textContent).toMatch(/\d\d\/\d\d\/20\d\d/);
  expect(page.querySelector('.hero .small')!.textContent).toMatch(/We make Kanosena/);
  for (const table of page.querySelectorAll('.table-wrap')) {
    expect(table.classList.contains('stacked'), 'hides columns on a phone').toBe(true);
    expect(table.closest('section')!.querySelector('.fine a[href^="https://"]')).toBeTruthy();
  }
  for (const link of page.querySelectorAll('main a[href^="#"]')) {
    expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
  }
  for (const link of page.querySelectorAll('main a[href^="/"]')) {
    const file = link.getAttribute('href')!.split(/[?#]/)[0];
    expect(() => read(file.endsWith('/') ? file + 'index.html' : file), file).not.toThrow();
  }
});

const calculator = () => {
  const page = html(CALCULATOR_PATH);
  const script = read('tool-prices.js');
  expect(script).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|cookie/);
  new Function('document', script)(page);
  const change = (element: Element) => element.dispatchEvent(new Event('change', { bubbles: true }));
  return {
    page,
    accounts: (counts: Record<string, number>) => {
      for (const select of page.querySelectorAll<HTMLSelectElement>('[data-network]')) select.value = String(counts[select.dataset.network!] ?? 0);
      change(page.getElementById('people')!);
    },
    people: (count: number) => {
      (page.getElementById('people') as HTMLSelectElement).value = String(count);
      change(page.getElementById('people')!);
    },
    choose: (name: string, value: string) => {
      const option = page.querySelector<HTMLInputElement>(`input[name=${name}][value=${JSON.stringify(value)}]`)!;
      option.checked = true;
      change(option);
    },
    prices: () => Object.fromEntries(Array.from(page.querySelectorAll('#result dl > div'), (row) => [row.querySelector('dt')!.textContent, row.querySelector('dd')!.textContent])),
    said: () => page.getElementById('result')!.textContent,
  };
};

it('works out each tool’s price for the accounts, people, payment and VAT chosen', () => {
  const { accounts, people, choose, prices, said, page } = calculator();
  expect(page.querySelector('script[src="/tool-prices.js"]')).toBeTruthy();
  expect(prices()).toEqual({ 'Buffer Essentials': '£11', 'Metricool Starter': '£17', 'Later Starter': '£24', 'Kanosena Standard': '£29', 'Hootsuite Essentials': '£93', 'Sprout Social Essentials': '£93' });
  expect(said()).toContain('Meta Business Suite would do this for free.');
  expect(said()).toContain('Metricool’s free plan covers this too, with up to 20 posts a month.');
  choose('vat', 'leave');
  expect(prices()).toMatchObject({ 'Buffer Essentials': '£9', 'Metricool Starter': '£17', 'Kanosena Standard': '£29' });
  choose('vat', 'add');
  choose('pay', '2');
  expect(prices()).toMatchObject({ 'Buffer Essentials': '£9', 'Metricool Starter': '£13', 'Kanosena Standard': '£23', 'Hootsuite Essentials': '£71' });
  choose('pay', '1');
  // Two Pages need two of Later's sets, which its smallest plan doesn't have.
  accounts({ 'Facebook Pages': 2 });
  expect(prices()).toHaveProperty('Later Growth');
  expect(said()).not.toContain('Metricool’s free plan');
  accounts({ 'Facebook Pages': 1, X: 1 });
  expect(prices()).toEqual({ 'Buffer Essentials': '£11', 'Metricool Starter': '£25', 'Sprout Social Essentials': '£93', 'Kanosena Standard': '£29', 'Hootsuite Essentials': '£93' });
  expect(said()).toContain('Later doesn’t post to X.');
  expect(said()).not.toContain('Metricool’s free plan');
  expect(said()).toContain('Kanosena sends up to 100 posts a month to X, counting replies, without links for now.');
  accounts({ 'Facebook Pages': 3, Instagram: 3 });
  people(2);
  expect(Object.entries(prices())[0]).toEqual(['Kanosena Team', '£39']);
  accounts({});
  expect(prices()).toEqual({});
  expect(said()).toContain('Choose at least one account');
  accounts({ 'Facebook Pages': 5, Instagram: 5, LinkedIn: 5, TikTok: 5, X: 5, Threads: 5, Pinterest: 5 });
  expect(prices()).toEqual({});
  expect(said()).toContain('more than 30 accounts');
});

it('only says Kanosena costs least where it does', () => {
  const tiers = [['Standard', 5, '£29', '£278'], ['Team', 10, '£39', '£374'], ['Pro', 30, '£49', '£470'], ['Ultimate', 100, '£99', '£950']];
  const { tools, vat } = figures(tiers);
  const cost = ({ sets, prices, vat: adds }: (typeof tools)[number], accounts: number) => {
    // The fewest sets those accounts could need, with four networks we post to.
    const price = prices[1][(sets ? Math.ceil(accounts / 4) : accounts) - 1];
    return price ? price[1] * (adds ? vat : 1) : Infinity;
  };
  for (let accounts = 4; accounts <= 10; accounts++) {
    const [ours, ...others] = [...tools].reverse().map((tool) => cost(tool, accounts));
    expect(ours, `${accounts} accounts`).toBeLessThan(Math.min(...others));
  }
});

it('says Kanosena reads the planner once many posts at once is on', () => {
  const on = /"OURS_MANY_POSTS": "true"/.test(readFileSync('ours/deploy/cloudflare/wrangler.jsonc', 'utf8'));
  const enough = html('/guides/social-media-planner-template/').querySelector('#enough')!.textContent;
  expect(enough).toContain(on ? 'It can read this planner too, as an Excel or .csv file.' : 'It can’t read this spreadsheet');
  // The columns its reader needs.
  expect(read('/guides/social-media-planner-template/uk-social-media-planner-2027.csv').split(/\r?\n/)[0]).toBe('\ufeffDate,Weekday,Time,Account,Post,Picture,Link,Status');
});
