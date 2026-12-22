// OURS: reading a whole site (business learning), against a made-up café with
// a sitemap, a blog, reviews and one page that needs JavaScript.
import { describe, expect, it, vi } from 'vitest';
import { cleanHtml, pageDate } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { parseRobots } from '@gitroom/nestjs-libraries/ours/crawler/robots';
import {
  dropRepeatedLines,
  looksLikePost,
  parseSitemap,
  SiteAddresses,
  usefulSitemaps,
} from '@gitroom/nestjs-libraries/ours/crawler/site.pages';
import { CrawlProgress, PageSource, WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { FirecrawlPageSource, firecrawlSource } from '@gitroom/nestjs-libraries/ours/crawler/firecrawl.page.source';
import {
  BLOG_ORIGIN,
  BLOG_SITE,
  blogFetch,
} from '@gitroom/nestjs-libraries/ours/crawler/__fixtures__/blog.site';

const crawler = new WebsiteCrawler();
const home = new URL(BLOG_ORIGIN);
const read = (options = {}) =>
  crawler.crawlSite(home, { fetchImpl: blogFetch(), allowPrivate: true, pauseMs: 0, ...options });

describe('what a page says about itself', () => {
  it('reads the publishing day from structured data, Open Graph tags or the article', () => {
    expect(cleanHtml(BLOG_SITE['/blog/slow-coffee'], `${BLOG_ORIGIN}/blog/slow-coffee`)).toMatchObject({
      article: true,
      publishedOn: '2026-11-20',
    });
    expect(
      cleanHtml('<html><head><meta property="og:type" content="article"><meta property="article:published_time" content="2025-02-03T09:00:00Z"></head><body>x</body></html>', 'https://a.example/x')
    ).toMatchObject({ article: true, publishedOn: '2025-02-03' });
    expect(
      cleanHtml('<article><time datetime="2024-05-06">6 May</time><p>x</p></article>', 'https://a.example/x')
    ).toMatchObject({ article: false, publishedOn: '2024-05-06' });
  });

  it('ignores days that cannot be right', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(pageDate('2027-06-01', now)).toBeUndefined();
    expect(pageDate('1970-01-01', now)).toBeUndefined();
    expect(pageDate('2026-02-31', now)).toBeUndefined();
    expect(pageDate({ day: 1 }, now)).toBeUndefined();
    expect(pageDate('2026-12-01T10:00:00+00:00', now)).toBe('2026-12-01');
  });

  it('leaves out reviews, comments and author details only when asked', () => {
    const html = BLOG_SITE['/blog/slow-coffee'];
    const url = `${BLOG_ORIGIN}/blog/slow-coffee`;
    expect(cleanHtml(html, url).text).toContain('Priya Example');
    const text = cleanHtml(html, url, { leaveOutPeople: true }).text;
    expect(text).toContain('We grind every bag to order.');
    expect(text).not.toMatch(/Priya Example|Sam Example|Loved this/);
  });
});

describe('robots.txt for a whole site', () => {
  it('passes on the sitemaps and the pause it asks for', () => {
    const robots = parseRobots(
      'Sitemap: https://a.example/one.xml\nUser-agent: *\nCrawl-delay: 2\nDisallow: /x\nSitemap: https://a.example/two.xml',
      'OurReader/1.0'
    );
    expect(robots.sitemaps).toEqual(['https://a.example/one.xml', 'https://a.example/two.xml']);
    expect(robots.crawlDelay).toBe(2);
    expect(robots.isAllowed('/x')).toBe(false);
    expect(parseRobots('', 'x')).toMatchObject({ sitemaps: [], crawlDelay: 0 });
  });
});

describe('choosing pages', () => {
  it('knows a post from its address', () => {
    expect(looksLikePost('/blog/slow-coffee')).toBe(true);
    expect(looksLikePost('/en/news/new-shop')).toBe(true);
    expect(looksLikePost('/2026/05/slow-coffee')).toBe(true);
    expect(looksLikePost('/blog')).toBe(false);
    expect(looksLikePost('/blog/category/coffee')).toBe(false);
    expect(looksLikePost('/services/latte-art-class')).toBe(false);
  });

  it('takes the best main pages first and the newest posts first', () => {
    const addresses = new SiteAddresses(home);
    addresses.add(`${BLOG_ORIGIN}/gallery`);
    addresses.add(`${BLOG_ORIGIN}/contact`);
    addresses.add(`${BLOG_ORIGIN}/about/`);
    addresses.add(`${BLOG_ORIGIN}/about#team`);
    addresses.add(`${BLOG_ORIGIN}/cart`);
    addresses.add(`${BLOG_ORIGIN}/menu.pdf`);
    addresses.add('https://elsewhere.example/about');
    addresses.add('javascript:alert(1)');
    addresses.add(`${BLOG_ORIGIN}/blog/old`, { changedOn: '2020-01-01' });
    addresses.add(`${BLOG_ORIGIN}/blog/new`, { changedOn: '2026-01-01' });
    const pages = [1, 2, 3, 4].map(() => addresses.next('page')?.url);
    expect(pages).toEqual([`${BLOG_ORIGIN}/about`, `${BLOG_ORIGIN}/contact`, `${BLOG_ORIGIN}/gallery`, undefined]);
    expect(addresses.next('post')?.url).toBe(`${BLOG_ORIGIN}/blog/new`);
    expect(addresses.waiting('post')).toBe(1);
  });

  it("doesn't let one big folder crowd out the rest", () => {
    const addresses = new SiteAddresses(home);
    for (let i = 0; i < 50; i++) addresses.add(`${BLOG_ORIGIN}/products/item-${i}`);
    addresses.add(`${BLOG_ORIGIN}/gallery/room`);
    const first = Array.from({ length: 8 }, () => addresses.next('page')?.url);
    expect(first.filter((u) => u?.includes('/products/'))).toHaveLength(6);
    expect(first[6]).toBe(`${BLOG_ORIGIN}/gallery/room`);
    expect(first[7]).toBeUndefined();
    expect(addresses.next('page', true)?.url).toContain('/products/');
  });

  it('reads sitemaps and sitemap indexes, and copes with broken ones', () => {
    expect(
      parseSitemap('<urlset><url><loc> https://a.example/x?a=1&amp;b=2 </loc><lastmod>2026-01-02T10:00:00Z</lastmod></url><url><loc><![CDATA[https://a.example/y]]></loc></url></urlset>')
    ).toEqual({
      index: false,
      entries: [
        { url: 'https://a.example/x?a=1&b=2', changedOn: '2026-01-02' },
        { url: 'https://a.example/y', changedOn: undefined },
      ],
    });
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://a.example/post-sitemap.xml</loc></sitemap></sitemapindex>').index).toBe(true);
    expect(parseSitemap('<html>not found</html>').entries).toEqual([]);
    const hostile = Date.now();
    parseSitemap(`<urlset>${'<url><loc>'.repeat(200_000)}`);
    expect(Date.now() - hostile).toBeLessThan(2000);
    expect(
      usefulSitemaps(['https://a.example/author-sitemap.xml', 'https://a.example/misc.xml', 'https://a.example/post-sitemap.xml'], 5)
    ).toEqual(['https://a.example/post-sitemap.xml', 'https://a.example/misc.xml']);
  });

  it('keeps lines every page repeats only once', () => {
    const pages = [1, 2, 3, 4, 5, 6].map((n) => ({ text: `Open every day\nPage ${n}` }));
    expect(dropRepeatedLines(pages).map((p) => p.text)).toEqual([
      'Open every day\nPage 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5', 'Page 6',
    ]);
    expect(dropRepeatedLines(pages.slice(0, 3))).toEqual(pages.slice(0, 3));
  });
});

describe('reading a whole site', () => {
  it('reads the main pages and the posts, with their days', async () => {
    const seen: CrawlProgress[] = [];
    const { pages, skipped } = await read({ onProgress: (p: CrawlProgress) => void seen.push(p) });
    const byPath = Object.fromEntries(pages.map((p) => [new URL(p.url).pathname, p]));
    expect(pages[0].url).toBe(`${BLOG_ORIGIN}/`);
    expect(byPath['/about'].kind).toBe('page');
    expect(byPath['/blog/slow-coffee']).toMatchObject({ kind: 'post', publishedOn: '2026-11-20' });
    // no day on the page: the sitemap's own
    expect(byPath['/blog/winter-menu']).toMatchObject({ kind: 'post', publishedOn: '2026-10-01' });
    // only linked from another page, not in the sitemap or the menu
    expect(byPath['/classes/latte-art'].kind).toBe('page');
    expect(pages.map((p) => p.text).join('\n')).not.toMatch(/Priya Example|Sam Example|Jo Example/);
    // needs JavaScript, so there was nothing to read
    expect(byPath['/prices']).toBeUndefined();
    expect(skipped).toContainEqual({ url: `${BLOG_ORIGIN}/private-events`, reason: 'robots.txt' });
    expect(seen[0].stage).toBe('checking');
    expect(seen.some((p) => p.title === 'Slow coffee, explained')).toBe(true);
  });

  it('stops at the number of pages it was given, posts included', async () => {
    const { pages } = await read({ maxPages: 4 });
    expect(pages).toHaveLength(4);
    expect(pages.filter((p) => p.kind === 'post')).toHaveLength(2);
  });

  it('works without a sitemap, by following links', async () => {
    const { pages } = await read({ fetchImpl: blogFetch({ '/sitemap.xml': null, '/sitemap-posts.xml': null }) });
    expect(pages.map((p) => new URL(p.url).pathname)).toContain('/blog/slow-coffee');
  });

  it("leaves a site alone when its robots.txt says so, and says when the homepage won't open", async () => {
    await expect(read({ fetchImpl: blogFetch({ '/robots.txt': 'User-agent: *\nDisallow: /' }) })).rejects.toThrow(/robots\.txt/);
    await expect(read({ fetchImpl: blogFetch({ '/': null }) })).rejects.toThrow(/could not open your homepage/);
    const refused = async (url: string) => (url.endsWith('.txt') ? blogFetch()(url) : new Response('no', { status: 403 }));
    await expect(read({ fetchImpl: refused })).rejects.toThrow(/turned our reader away/);
  });

  it('refuses private addresses', async () => {
    await expect(
      crawler.crawlSite(new URL('http://127.0.0.1/'), { fetchImpl: blogFetch(), allowPrivate: false })
    ).rejects.toThrow();
  });

  it('opens only the pages it could not read through the other source', async () => {
    const open = vi.fn(async (url: URL) => ({
      finalUrl: url.toString(),
      html: `<html><head><title>Prices</title></head><body><p>Flat white £3.40. ${'Beans by the bag. '.repeat(20)}</p></body></html>`,
    }));
    const source: PageSource = { name: 'test', open };
    const { pages } = await read({ source, sourceFor: 'empty' });
    expect(open.mock.calls.map(([u]) => u.pathname)).toEqual(['/prices']);
    expect(pages.find((p) => p.url.endsWith('/prices'))?.text).toContain('Flat white £3.40.');
  });

  it('opens every page through the other source when told to, still ours to choose and clean', async () => {
    const open = vi.fn(async (url: URL) => ({ finalUrl: url.toString(), html: BLOG_SITE[url.pathname] || '' }));
    const { pages } = await read({ source: { name: 'test', open }, sourceFor: 'all' });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/' }));
    expect(open.mock.calls.map(([u]) => u.pathname)).not.toContain('/private-events');
    expect(pages.map((p) => p.text).join('\n')).not.toContain('Priya Example');
  });
});

describe('Firecrawl as the page source', () => {
  const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers });
  const page = new URL(`${BLOG_ORIGIN}/prices`);

  it('asks for the page as it is, fresh and out of the shared cache', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) =>
      answer({ success: true, data: { rawHtml: '<p>hi</p>', metadata: { url: `${BLOG_ORIGIN}/prices/`, statusCode: 200 } } })
    );
    const source = new FirecrawlPageSource('fc-test', fetchImpl);
    expect(await source.open(page)).toEqual({ finalUrl: `${BLOG_ORIGIN}/prices/`, html: '<p>hi</p>' });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.firecrawl.dev/v2/scrape');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer fc-test' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      url: page.toString(), formats: ['rawHtml'], onlyMainContent: false, storeInCache: false, maxAge: 0, proxy: 'basic',
    });
    expect(source.costUsd()).toBe(0.002);
  });

  it('waits and tries again when told to slow down, then gives up', async () => {
    const wait = vi.fn(async () => undefined);
    const busy = vi.fn(async () => answer({ error: 'slow down fc-test' }, 429, { 'retry-after': '7' }));
    const source = new FirecrawlPageSource('fc-test', busy, wait);
    await expect(source.open(page)).rejects.toThrow('Firecrawl answered HTTP 429');
    expect(busy).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledWith(7000);
    expect(source.costUsd()).toBe(0);
  });

  it("doesn't try again when the account is out of credits", async () => {
    const empty = vi.fn(async () => answer({ error: 'Payment required' }, 402));
    await expect(new FirecrawlPageSource('fc-test', empty).open(page)).rejects.toThrow('HTTP 402');
    expect(empty).toHaveBeenCalledTimes(1);
  });

  it("passes on the page's own error", async () => {
    const gone = vi.fn(async () => answer({ success: true, data: { rawHtml: 'x', metadata: { statusCode: 404 } } }));
    await expect(new FirecrawlPageSource('fc-test', gone).open(page)).rejects.toThrow('HTTP 404');
  });

  it('is off without both a key and a choice of pages', () => {
    const env = (e: Record<string, string>) => firecrawlSource(e as unknown as NodeJS.ProcessEnv);
    expect(env({})).toBeNull();
    expect(env({ OURS_FIRECRAWL: 'all' })).toBeNull();
    expect(env({ OURS_FIRECRAWL_API_KEY: 'k' })).toBeNull();
    expect(env({ OURS_FIRECRAWL: 'when-empty', OURS_FIRECRAWL_API_KEY: 'k' })?.sourceFor).toBe('empty');
    expect(env({ OURS_FIRECRAWL: 'all', OURS_FIRECRAWL_API_KEY: 'k' })?.sourceFor).toBe('all');
  });
});
