// OURS: reading a whole site (business learning), against a made-up café with
// a sitemap, a blog, reviews and one page that needs JavaScript.
import { describe, expect, it, vi } from 'vitest';
import { cleanHtml, pageDate, writtenDay } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { PageCleaner } from '@gitroom/nestjs-libraries/ours/crawler/page.cleaner';
import { parseRobots } from '@gitroom/nestjs-libraries/ours/crawler/robots';
import {
  dropRepeatedLines,
  looksLikePost,
  MAX_SITE_POSTS,
  neverPost,
  ownPart,
  parseSitemap,
  saysTheSame,
  SiteAddresses,
  usefulSitemaps,
} from '@gitroom/nestjs-libraries/ours/crawler/site.pages';
import { productPages } from '@gitroom/nestjs-libraries/ours/crawler/shop.products';
import { CrawlError, CrawlProgress, PageSource, WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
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
    // some sites put the day on the page itself, and call every page an article
    expect(
      cleanHtml(
        '<html><head><meta property="og:type" content="article"><script type="application/ld+json">{"@graph":[{"@type":"WebPage","datePublished":"2011-12-07T12:36:06+00:00","dateModified":"2026-09-04T15:20:36+00:00"}]}</script></head><body>x</body></html>',
        'https://a.example/x'
      )
    ).toMatchObject({ article: false, publishedOn: '2011-12-07' });
    // the day of a review on it isn't the day of the page
    const review = '<script type="application/ld+json">{"@type":"Product","review":{"@type":"Review","datePublished":"2019-04-01"}}</script><script type="application/ld+json">{"@type":"Review","datePublished":"2019-04-01"}</script>';
    expect(cleanHtml(`<html><head>${review}</head><body><article><time datetime="2026-05-06">6 May</time></article></body></html>`, 'https://a.example/x').publishedOn).toBe('2026-05-06');
    expect(cleanHtml(`<html><head>${review}</head><body>x</body></html>`, 'https://a.example/x').publishedOn).toBeUndefined();
  });

  it('reads the day a post shows its readers, when it is written out in full', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(writtenDay('## Our title\nOctober 12, 2026 · Sam', now)).toBe('2026-10-12');
    expect(writtenDay('Posted on 3rd March 2024', now)).toBe('2024-03-03');
    expect(writtenDay('10/12/2026', now)).toBeUndefined();
    expect(writtenDay('12 novels 2024', now)).toBeUndefined();
    expect(writtenDay('We opened our doors on 4 May 2021 and have not looked back since that day.', now)).toBeUndefined();
    expect(writtenDay(`${'A line\n'.repeat(40)}1 May 2025`, now)).toBeUndefined();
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
    const text = cleanHtml(html, url, { ownWordsOnly: true }).text;
    expect(text).toContain('We grind every bag to order.');
    expect(text).not.toMatch(/Priya Example|Sam Example|Loved this/);
  });

  it("leaves out quotes with a customer's name, forms and share buttons, but not a preview", () => {
    const html = `<main><h1>Boilers</h1><p>We fit boilers.</p>
      <figure><blockquote>Lovely job</blockquote><figcaption>Jo Example</figcaption></figure>
      <p>“Turned up on time” – Sam E.</p>
      <div class="service-preview"><p>Annual service, £80.</p></div>
      <form><label>Step 1 of 3</label></form>
      <a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a> <a href="https://www.facebook.com/ourboilers">Facebook</a></main>`;
    const { text } = cleanHtml(html, 'https://a.example/', { ownWordsOnly: true });
    expect(text).toContain('Annual service, £80.');
    expect(text).toContain('https://www.facebook.com/ourboilers');
    expect(text).not.toMatch(/Lovely job|Jo Example|Sam E|Step 1|sharer/);
    // a class with brackets in it, as some themes have, is no reason to fail
    expect(cleanHtml(html.replace('<figure>', '<figure class="mt-[20px] md:w-[calc(50%-8px)]">'), 'https://a.example/', { ownWordsOnly: true }).text).not.toContain('Lovely job');
    // a page that is one big form keeps its words
    expect(cleanHtml(`<form>${html}</form>`, 'https://a.example/', { ownWordsOnly: true }).text).toContain('We fit boilers.');
  });

  it('leaves out what slides in, buttons and doubles, and keeps words apart', () => {
    const long = 'Every jacket is cut and sewn by hand in our own workshop.';
    const html = `<div class="cart-drawer"><h2>Your basket is empty</h2></div>
      <main><p>${long}</p><p>${long}</p><p>Mon</p><p>Closed</p><p>Tue</p><p>Closed</p>
      <p><a href="/s">Shipping</a><a href="/r">Returns</a></p><h2><span>W</span><span>elcome</span></h2>
      <p>Add to basket</p><p>★★★★★</p><p>Ελληνικά</p></main>`;
    expect(cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text).toBe(
      `${long}\nMon\nClosed\nTue\nClosed\nShipping Returns\n## Welcome\nΕλληνικά`
    );
  });

  it('leaves out the question about cookies, whoever asks it, but not a bakery\'s cookies', () => {
    const own = (html: string) => cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text;
    const asks = '<div><p>We use cookies to enhance your browsing experience.</p><p>_ga, 1 year</p></div>';
    for (const box of ['class="cky-consent-container"', 'class="fides-modal-container" aria-modal="true"', 'class="cmplz-cookiebanner"', 'id="cookieConsentBanner"', 'class="shop-cookies-popup"', 'id="cookie-law-info-bar"']) {
      expect(own(`<body class="cmplz-optin"><div ${box}>${asks}</div><p>We bake bread</p></body>`)).toBe('We bake bread');
    }
    expect(own('<li class="product_tag-sticky-toffee-pudding">Sticky toffee pudding, £4</li><div class="card sticky-top">Rocky road, £3</div>')).toBe('- Sticky toffee pudding, £4\nRocky road, £3');
    expect(own('<div class="product cat-cookies"><p>Box of six cookies, £9</p></div><ul class="cookie-box"><li>Oat cookie</li></ul>')).toBe('Box of six cookies, £9\n- Oat cookie');
    expect(own('<p>We mend chairs</p><ul><li>Choosing a selection results in a full page refresh.</li><li>Opens in a new window.</li></ul><p>protected by reCAPTCHA</p>')).toBe('We mend chairs');
  });

  it('keeps a price in one piece, and two links apart', () => {
    const own = (html: string) => cleanHtml(`<p>${html}</p>`, 'https://a.example/', { ownWordsOnly: true }).text;
    expect(own('<span>£19</span><span>.99</span>')).toBe('£19.99');
    expect(own('<b>£1</b><b>,250</b> a year')).toBe('£1,250 a year');
    // never one number that nobody gave
    expect(own('<span>£19</span><span>99</span>')).toBe('£19 99');
    expect(own('<a href="/a">Shipping</a><a href="/b">Returns</a>')).toBe('Shipping Returns');
  });

  it("leaves out the next product's price, crossed-out prices and an empty basket", () => {
    const html = `<header><a href="/cart"><span>£0.00</span></a><div>0</div><div>Cart</div></header>
      <div class="wd-product-nav"><a href="/x">Next product</a><p>Lead</p><p>£8.99</p></div>
      <main><h1>Calm dog workshop</h1><p><ins>£25.00</ins> <del>£35.00</del></p><p>Rated 5.00 out of 5</p><p>Copyright © 2026 A Shop</p></main>`;
    expect(cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text).toBe('## Calm dog workshop\n£25.00');
  });

  it('keeps the price people see in a shop that says it differently to screen readers', () => {
    const amount = (n: string, hidden = '') => `<span class="woocommerce-Price-amount amount"${hidden}><bdi><span class="woocommerce-Price-currencySymbol">&pound;</span>${n}</bdi></span>`;
    const hidden = ' aria-hidden="true"';
    const html = `<main><h1>Assessment</h1><p class="price">${amount('40.00', hidden)} <span${hidden}>&ndash;</span> ${amount('550.00', hidden)}<span class="screen-reader-text">Price range: £40.00 through £550.00</span></p>
      <h1>Workshop</h1><p class="price"><del${hidden}>${amount('35.00')}</del> <span class="screen-reader-text">Original price was: £35.00.</span><ins${hidden}>${amount('25.00')}</ins><span class="screen-reader-text">Current price is: £25.00.</span></p>
      <section class="related products"><h2>Related products</h2><p>Pack walk</p><p class="price">${amount('12.00')}</p></section></main>`;
    expect(cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text).toBe('## Assessment\n£40.00 – £550.00\n## Workshop\n£25.00');
  });

  it('reads the questions and answers that open when pressed', () => {
    const html = `<main><h1>Questions</h1><button aria-expanded="false" aria-controls="a1">Do you deliver?</button><div id="a1" hidden aria-hidden="true"><p>Yes, on Thursdays.</p></div>
      <button aria-controls="m">Menu</button><div id="m" hidden>Hidden menu</div><div hidden>Hidden words</div></main>`;
    expect(cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text).toBe('## Questions\nDo you deliver?\nYes, on Thursdays.');
    expect(cleanHtml(html, 'https://a.example/').text).toBe('## Questions');
  });

  it("keeps a product's name when only its link says it, for screen readers", () => {
    const html = `<ul><li><a href="/products/blue"><span class="visually-hidden">Blue album</span></a><span class="visually-hidden">Regular price</span> £12.00</li></ul><p class="visually-hidden">Ignored</p>`;
    const { text } = cleanHtml(html, 'https://a.example/', { ownWordsOnly: true });
    expect(text).toContain('Blue album');
    expect(text).toContain('£12.00');
    expect(text).not.toContain('Ignored');
  });

  it('copes with hostile pages: thousands of styles, names, buttons and menus, an endless title', () => {
    const own = (html: string) => cleanHtml(html, 'https://a.example/', { ownWordsOnly: true });
    const started = Date.now();
    expect(own(`<p>Hello</p>${'<style>.a{color:red}</style>'.repeat(20_000)}<p>there</p>`).text).toBe('Hello\nthere');
    expect(own(`<title>${'long '.repeat(50_000)}`).title.length).toBeLessThanOrEqual(200);
    own(`<a href="/x">${'<i class="sr-only">a</i>'.repeat(5_000)}</a>`);
    own('<span>aa</span><b>bb</b>'.repeat(5_000));
    own('<p>x</p><i class="mini-cart"></i>'.repeat(5_000));
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);

  it('cuts out styles only where there really is one', () => {
    const own = (html: string) => cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text;
    expect(own(`<p>${'İ'.repeat(20)}</p><STYLE media="all">.a{}</STYLE ><p>Words after it</p>`)).toMatch(/Words after it$/);
    expect(own(`<script>add('<style>' + css + '</' + 'style>')</script><p>One</p><style>.a{}</style><p>Two</p>`)).toBe('One\nTwo');
    expect(own('<!-- <style> --><p>One</p><style>.a{}</style><p>Two</p>')).toBe('One\nTwo');
    expect(own('<style-guide>One</style-guide><style>.a{}</style>')).toBe('One');
    // the profile's own reader is as it was
    expect(cleanHtml(`<p>${'İ'.repeat(20)}</p><style>.a{}</style><p>Two</p>`, 'https://a.example/').text).toMatch(/Two$/);
  });

  it('keeps a chest of drawers, a page that slides over, and what is sold out', () => {
    const own = (html: string) => cleanHtml(html, 'https://a.example/', { ownWordsOnly: true }).text;
    expect(own('<div class="product product_cat-chests-of-drawers"><p>Oak chest</p></div><article class="category-drawers"><p>Old pine</p></article>')).toBe('Oak chest\nOld pine');
    expect(own('<div class="is-moved-by-drawer"><main><p>We mend chairs</p></main></div><div class="menu-drawer"><p>Shop all</p></div>')).toBe('We mend chairs');
    expect(own('<h2>Bread class</h2><p>£45</p><p>Sold out</p>')).toBe('## Bread class\n£45\nSold out');
  });
});

describe('robots.txt for a whole site', () => {
  it('follows every rule, or reads nothing', () => {
    const rules = (n: number) => parseRobots(`User-agent: *\n${Array.from({ length: n }, (_, i) => `Disallow: /x${i}/`).join('\n')}`, 'KanosenaBot/1.0');
    expect(rules(5000).isAllowed('/about')).toBe(true);
    expect(rules(5000).isAllowed('/x4999/a')).toBe(false);
    expect(rules(5001).isAllowed('/about')).toBe(false);
  });

  it('knows a path however it is written', () => {
    ['/café/', '/caf%C3%A9/', '/caf%c3%a9/', '/c%61f%C3%A9/'].forEach((rule) => {
      const robots = parseRobots(`User-agent: *\nDisallow: ${rule}`, 'KanosenaBot/1.0');
      expect([rule, robots.isAllowed('/caf%C3%A9/menu'), robots.isAllowed('/cafe/menu')]).toEqual([rule, false, true]);
    });
    expect(parseRobots('User-agent: *\nDisallow: /a%2Fb', 'KanosenaBot/1.0').isAllowed('/a/b')).toBe(true);
  });

  it('passes on the sitemaps and the pause it asks for', () => {
    const robots = parseRobots(
      'Sitemap: https://a.example/one.xml\nUser-agent: *\nCrawl-delay: 2\nDisallow: /x\nSitemap: https://a.example/two.xml',
      'OurReader/1.0'
    );
    expect(robots.sitemaps).toEqual(['https://a.example/one.xml', 'https://a.example/two.xml']);
    expect(robots.crawlDelay).toBe(2);
    expect(robots.isAllowed('/x')).toBe(false);
    expect(parseRobots('', 'x')).toMatchObject({ sitemaps: [], crawlDelay: 0 });
    // as before: a Sitemap line ends the list of readers above it
    const split = parseRobots('User-agent: *\nSitemap: https://a.example/s.xml\nUser-agent: OtherBot\nDisallow: /', 'OurReader/1.0');
    expect(split.isAllowed('/')).toBe(true);
  });

  it('follows the rules for readers called what we are called, and no other', () => {
    const ours = 'KanosenaBot/1.0 (+https://github.com/calvin22580/postiz-app)';
    const forName = (name: string) => parseRobots(`User-agent: ${name}\nDisallow: /\n\nUser-agent: *\nAllow: /`, ours).isAllowed('/');
    expect(['kanosenabot', 'KanosenaBot/1.0'].map(forName)).toEqual([false, false]);
    expect(['bot', 'app', 'http', ''].map(forName)).toEqual([true, true, true, true]);
    // lines can end in the old way
    expect(parseRobots('User-agent: *\rDisallow: /staff/\r', ours).isAllowed('/staff/rota')).toBe(false);
  });
});

describe('choosing pages', () => {
  it('knows a post from its address', () => {
    expect(looksLikePost('/blog/slow-coffee')).toBe(true);
    expect(looksLikePost('/en/news/new-shop')).toBe(true);
    expect(looksLikePost('/2026/05/slow-coffee')).toBe(true);
    expect(looksLikePost('/blog')).toBe(false);
    expect(looksLikePost('/blogs/our-journal')).toBe(false);
    expect(looksLikePost('/blogs/our-journal/new-shop')).toBe(true);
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

  it('goes by whole words, so a place name or a trade is not mistaken for something else', () => {
    const addresses = new SiteAddresses(home);
    ['/plumbers-newtongrange', '/workshop-wisdom', '/our-range', '/legal-advice', '/accountancy', '/feedback', '/privacy-policy', '/terms-and-conditions', '/my-account'].forEach(
      (p) => addresses.add(`${BLOG_ORIGIN}${p}`)
    );
    const order = Array.from({ length: 7 }, () => addresses.next('page')?.url.replace(BLOG_ORIGIN, ''));
    expect(order[0]).toBe('/our-range');
    expect(order.slice(1, 6).sort()).toEqual(['/accountancy', '/feedback', '/legal-advice', '/plumbers-newtongrange', '/workshop-wisdom']);
    expect(order[6]).toBeUndefined();
  });

  it('leaves out the same site for other countries', () => {
    const addresses = new SiteAddresses(home, [`${BLOG_ORIGIN}/au/`, `${BLOG_ORIGIN}/ca-fr`, `${BLOG_ORIGIN}/`, 'https://elsewhere.example/us/']);
    ['/au/about', '/au', '/ca-fr/about', '/about', '/auction'].forEach((p) => addresses.add(`${BLOG_ORIGIN}${p}`));
    expect([1, 2, 3].map(() => addresses.next('page')?.url)).toEqual([`${BLOG_ORIGIN}/about`, `${BLOG_ORIGIN}/auction`, undefined]);
  });

  it('knows a page that only repeats another one with a different name in it', () => {
    const area = (town: string) =>
      `Open every day\nBoiler repairs in ${town}\nWe have been repairing boilers across ${town} for many years, from small flats to large family houses.\nCall us today for a free quote on your ${town} boiler.`;
    expect(saysTheSame(area('Leith'), area('Morningside'))).toBe(true);
    expect(saysTheSame('Open every day\nFlat white £3.40, made with beans we roast ourselves', area('Leith'))).toBe(false);
    // nothing of its own beyond the menu and the footer
    expect(saysTheSame('Open every day', area('Leith'))).toBe(true);
    // but a price of its own is
    expect(saysTheSame(`${area('Leith')}\nFrom £95`, `${area('Morningside')}\nFrom £80`)).toBe(false);
    expect(saysTheSame(`${area('Leith')}\nFrom £80`, `${area('Morningside')}\nFrom £80`)).toBe(true);
  });

  it("doesn't let one big folder crowd out the rest", () => {
    const addresses = new SiteAddresses(home);
    for (let i = 0; i < 50; i++) addresses.add(`${BLOG_ORIGIN}/products/item-${i}`);
    addresses.add(`${BLOG_ORIGIN}/gallery/room`);
    const first = Array.from({ length: 8 }, () => {
      const url = addresses.next('page')?.url;
      if (url) addresses.read(url, 'page');
      return url;
    });
    expect(first.filter((u) => u?.includes('/products/'))).toHaveLength(6);
    expect(first[6]).toBe(`${BLOG_ORIGIN}/gallery/room`);
    expect(first[7]).toBeUndefined();
    expect(addresses.next('page', true)?.url).toContain('/products/');
  });

  it("treats pages for one town each as a folder, and a shop's /pages/ as none", () => {
    const addresses = new SiteAddresses(home);
    for (let i = 0; i < 20; i++) addresses.add(`${BLOG_ORIGIN}/plumbers-in-town${i}`);
    ['charity', 'tours', 'trade', 'wholesale', 'delivery', 'workshops', 'gifts', 'club'].forEach((p) => addresses.add(`${BLOG_ORIGIN}/pages/${p}`));
    const order: string[] = [];
    for (let a = addresses.next('page'); a; a = addresses.next('page')) {
      addresses.read(a.url, 'page');
      order.push(a.url);
    }
    expect(order.filter((u) => u.includes('/plumbers-in-'))).toHaveLength(6);
    expect(order.filter((u) => u.includes('/pages/'))).toHaveLength(8);
  });

  it("doesn't take a country or a language for a folder", () => {
    const addresses = new SiteAddresses(new URL(`${BLOG_ORIGIN}/uk/en`));
    for (let i = 0; i < 8; i++) addresses.add(`${BLOG_ORIGIN}/uk/en/page${i}`);
    let opened = 0;
    for (let a = addresses.next('page'); a; a = addresses.next('page')) addresses.read(a.url, (opened++, 'page'));
    expect(opened).toBe(8);
    expect(looksLikePost('/en-gb/blogs/journal')).toBe(false);
  });

  it('learns from copies which others to leave, and never more than those', () => {
    const at = (p: string) => `${BLOG_ORIGIN}${p}`;
    const left = (paths: string[], copies: [string, string][], opened: string[]) => {
      const addresses = new SiteAddresses(home);
      paths.forEach((p) => addresses.add(at(p)));
      opened.forEach((p) => addresses.read(at(p), 'page'));
      copies.forEach(([a, b]) => addresses.copies(at(a), at(b)));
      const found: string[] = [];
      for (let a = addresses.next('page', true); a; a = addresses.next('page', true)) found.push(a.url.replace(BLOG_ORIGIN, ''));
      return found;
    };
    expect(left(['/areas/leith', '/areas/gorgie/map'], [['/areas/a', '/areas/b'], ['/areas/a', '/areas/c'], ['/areas/a', '/areas/d']], ['/areas/a', '/areas/b', '/areas/c', '/areas/d'])).toEqual(['/areas/gorgie/map']);
    // most products say something of their own
    const products = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((p) => `/products/${p}`);
    expect(left(['/products/z'], [['/products/a', '/products/b'], ['/products/a', '/products/c'], ['/products/a', '/products/d']], products)).toEqual(['/products/z']);
    // addresses that differ in more than one place say nothing about others
    expect(left(['/boiler-care/tips'], [1, 2, 3].map((n) => [`/boiler-care/${n}`, `/boiler-repair/${n}/x`]), [])).toEqual(['/boiler-care/tips']);
  });

  it('knows one page by one address, with or without www', () => {
    const addresses = new SiteAddresses(new URL('https://www.a.example/'));
    addresses.add('http://a.example/about');
    addresses.add('https://www.a.example/about/');
    expect(addresses.next('page')?.url).toBe('https://www.a.example/about');
    expect(addresses.next('page')).toBeNull();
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
    const names = ['Tea', 'Coffee', 'Cakes', 'Bread', 'Soup', 'Pies'];
    const pages = names.map((n) => ({ text: `Open every day\n${n}` }));
    expect(dropRepeatedLines(pages).map((p) => p.text)).toEqual(['Open every day\nTea', ...names.slice(1)]);
    expect(dropRepeatedLines(pages.slice(0, 3))).toEqual(pages.slice(0, 3));
  });

  it('keeps a price or a number with its own words, but not a whole menu of them', () => {
    const menu = ['Our jeans', 'The Jo', '£240.00', 'The Al', '£240.00', 'The Sam', '£260.00'];
    const pages = ['Jo', 'Al', 'Sam', 'Kit', 'Bo', 'Max'].map((n) => ({ text: ['Jeans', `The ${n} is cut high`, '£240.00', 'In our own workshop', `Made for ${n}`, ...menu].join('\n') }));
    const [, second] = dropRepeatedLines(pages);
    expect(second.text).toBe('The Al is cut high\n£240.00\nIn our own workshop\nMade for Al');
    // "500+" must not end up next to "Boilers fitted"
    const stats = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ text: `Menu\nAbout\nPrices\nAreas\nBlog\nHelp\n15,000+\n${n === 'e' ? 'Boilers fitted' : `Boilers fitted by ${n}`}\n500+\nBathrooms ${n}` }));
    expect(dropRepeatedLines(stats)[4].text).toBe('Help\n15,000+\nBoilers fitted\n500+\nBathrooms e');
    // nor a child's ticket next to "The Castle tour"
    const tours = ['Castle', 'Harbour', 'Garden', 'Market', 'Museum', 'Ghost'].map((n) => ({ text: `The ${n} tour\nAdult\n£12\nStudent\n£10\nChild\n£6\nA walk round the ${n}` }));
    expect(dropRepeatedLines(tours)[1].text).toBe('The Harbour tour\nChild\n£6\nA walk round the Harbour');
  });

  it('drops a banner from every page but the first, also with a price or a date in it', () => {
    const pages = ['Tea', 'Coffee', 'Cakes', 'Bread', 'Soup', 'Pies'].map((n) => ({
      text: `Closed for Christmas (24 Dec to 4 Jan)\nFree UK delivery over £40\n${n}\nFrom £3.50\nMade by hand`,
    }));
    const [first, second] = dropRepeatedLines(pages);
    expect(first.text).toBe(pages[0].text);
    expect(second.text).toBe('Coffee\nFrom £3.50\nMade by hand');
  });

  it("stays in this country's part of a site that has one for each", () => {
    const home = new URL('https://a.example/uk/en');
    const links = ['/uk/en/about', '/uk/en/c/soap', '/fr/fr/c/savon', 'https://b.example/'].map((l) => new URL(l, home).toString());
    expect(ownPart(home, links)).toBe('/uk/en/');
    expect(ownPart(new URL('https://a.example/'), links)).toBe('');
    // the homepage is in English, everything else isn't in a part at all
    expect(ownPart(new URL('https://a.example/en'), links)).toBe('');
    const addresses = new SiteAddresses(home, [], '/uk/en/');
    ['/fr/fr/about', '/mena/en_ae/about', '/uk/en/mailto:hello@a.example', '/uk/en/about', '/our-life/ethics'].forEach((p) => addresses.add(new URL(p, home).toString()));
    expect([1, 2, 3].map(() => addresses.next('page')?.url)).toEqual(['https://a.example/uk/en/about', 'https://a.example/our-life/ethics', undefined]);
    // sitemaps are kept outside it
    expect(addresses.otherVersion('/sitemap.xml')).toBe(false);
  });

  it('never takes a product or an about page for a post', () => {
    ['/about-us', '/contact', '/how-it-works', '/frequently-asked-questions', '/product/a-year-of-books', '/shop/tea/earl-grey', '/en/pages/our-story'].forEach((p) => expect([p, neverPost(p)]).toEqual([p, true]));
    ['/why-our-menu-changes-every-week', '/blog/about-us', '/shop/blog/earl-grey', '/upcoming-books', '/2026/05/new-shop'].forEach((p) => expect([p, neverPost(p)]).toEqual([p, false]));
  });

  it('opens the front page of a part before the pages in it', () => {
    const addresses = new SiteAddresses(new URL(BLOG_ORIGIN));
    ['/whats-on/a-visit-with-stories', '/whats-on/', '/whats-on-saturday'].forEach((p) => addresses.add(`${BLOG_ORIGIN}${p}`));
    expect([1, 2].map(() => addresses.next('page')?.url)).toEqual([`${BLOG_ORIGIN}/whats-on`, `${BLOG_ORIGIN}/whats-on/a-visit-with-stories`]);
  });

  it('puts what the homepage links to before what it does not', () => {
    const addresses = new SiteAddresses(new URL(BLOG_ORIGIN));
    ['/pages/size-guide', '/pages/leith-tea-shop', '/products/a', '/collections/teas'].forEach((p) => addresses.add(`${BLOG_ORIGIN}${p}`));
    ['/pages/wholesale', '/collections/matcha'].forEach((p) => addresses.add(`${BLOG_ORIGIN}${p}`, { onHome: true }));
    const order = Array.from({ length: 6 }, () => addresses.next('page')?.url.replace(BLOG_ORIGIN, ''));
    expect(order).toEqual(['/collections/matcha', '/products/a', '/collections/teas', '/pages/wholesale', '/pages/size-guide', '/pages/leith-tea-shop']);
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
    // no day on the page: when the sitemap says it last changed isn't one
    expect(byPath['/blog/winter-menu'].kind).toBe('post');
    expect(byPath['/blog/winter-menu'].publishedOn).toBeUndefined();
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
    const unread = vi.spyOn(PageCleaner.prototype, 'clean').mockRejectedValue(new Error('too much to read'));
    await expect(read()).rejects.toThrow(/opened, but we could not read it/);
    unread.mockRestore();
    const refused = async (url: string) => (url.endsWith('.txt') ? blogFetch()(url) : new Response('no', { status: 403 }));
    await expect(read({ fetchImpl: refused })).rejects.toThrow(/turned our reader away/);
  });

  // a site of nothing but these pages, by path (or path and query)
  const site =
    (pages: Record<string, string | Response | (() => Response)>, origin = 'https://a.example') =>
    async (url: string) => {
      const u = new URL(url);
      const found = pages[u.origin === origin ? u.pathname + u.search : url];
      if (!found) return new Response('no', { status: 404 });
      if (typeof found === 'function') return found();
      return typeof found === 'string' ? new Response(found, { headers: { 'content-type': 'text/html' } }) : found.clone();
    };
  // enough words to be worth reading, none of them on another page
  const text = (about: string) => `<p>${Array.from({ length: 40 }, (_, i) => `${about}${i}`).join(' ')}.</p>`;
  const paths = (pages: { url: string }[]) => pages.map((p) => new URL(p.url).pathname);
  const to = (location: string) => new Response(null, { status: 302, headers: { location } });
  const start = (pages: Parameters<typeof site>[0], address = 'https://a.example/') =>
    crawler.crawlSite(new URL(address), { fetchImpl: site(pages), allowPrivate: true, pauseMs: 0 });

  it('leaves the pause a site asks for between its lists of pages too', async () => {
    const asked: number[] = [];
    const answers = site({
      '/robots.txt': 'User-agent: *\nCrawl-delay: 0.05\nSitemap: https://a.example/one.xml\nSitemap: https://a.example/two.xml',
      '/': `<script>Shopify.country = "GB"; Shopify.currency = {"active":"GBP","rate":"1.0"};</script>${text('home')}<a href="/about">About</a>`,
      '/one.xml': '<urlset><url><loc>https://a.example/about</loc></url></urlset>',
      '/two.xml': '<urlset><url><loc>https://a.example/about</loc></url></urlset>',
      '/products.json?limit=100': '{"products":[]}',
      '/about': text('about'),
    });
    const fetchImpl = (url: string) => (asked.push(performance.now()), answers(url));
    const { pages } = await crawler.crawlSite(new URL('https://a.example/'), { fetchImpl, allowPrivate: true, pauseMs: 0 });
    expect(paths(pages)).toEqual(['/', '/about']);
    // robots.txt, the homepage, two sitemaps, the products and one page
    expect(asked).toHaveLength(6);
    asked.slice(2).forEach((at, i) => expect(at - asked[i + 1]).toBeGreaterThan(45));
  });

  it('leaves most of the time for the pages of a site that asks for long pauses', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const linked = ['/about', '/prices', '/contact', '/services', '/hours'];
      const lists = ['page', 'post', 'product', 'service', 'project', 'team'].map((n) => `/${n}-sitemap.xml`);
      const listed = lists.flatMap((l) => [1, 2, 3, 4].map((n) => l.replace('-sitemap.xml', `-x${n}`)));
      const read = async (seconds: number) => {
        const asked: string[] = [];
        const answers = site({
          '/robots.txt': `User-agent: *\nCrawl-delay: ${seconds}\nSitemap: https://a.example/all.xml`,
          '/': `${text('home')}${linked.map((p) => `<a href="${p}">${p}</a>`).join('')}`,
          '/all.xml': `<sitemapindex>${lists.map((l) => `<sitemap><loc>https://a.example${l}</loc></sitemap>`).join('')}</sitemapindex>`,
          ...Object.fromEntries(lists.map((l, i) => [l, `<urlset>${listed.slice(i * 4, i * 4 + 4).map((p) => `<url><loc>https://a.example${p}</loc></url>`).join('')}</urlset>`])),
          ...Object.fromEntries([...linked, ...listed].map((p) => [p, text(p.slice(1).replace('-', 'x') + 'x')])),
        });
        const fetchImpl = (url: string) => (asked.push(new URL(url).pathname), answers(url));
        let found: { pages: { url: string }[] } | undefined;
        const reading = crawler.crawlSite(new URL('https://a.example/'), { fetchImpl, allowPrivate: true, pauseMs: 0 }).then((r) => (found = r));
        while (!found) {
          await vi.advanceTimersByTimeAsync(1000);
          await new Promise((next) => setImmediate(next));
        }
        await reading;
        return { found: paths(found.pages), lists: asked.filter((p) => p.endsWith('.xml')).length };
      };
      const ten = await read(10);
      expect(ten.lists).toBe(7);
      expect(ten.found.length).toBeGreaterThan(20);
      const thirty = await read(30);
      expect(thirty.lists).toBe(2);
      expect(thirty.found.slice(0, 6).sort()).toEqual(['/', ...linked].sort());
      // the pages its homepage leads to fill the time
      const sixty = await read(60);
      expect(sixty.lists).toBe(0);
      expect(sixty.found.length).toBeGreaterThan(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still opens the lists of a shop with very many links on its homepage', async () => {
    const list = vi.fn(() => new Response('<urlset></urlset>', { headers: { 'content-type': 'application/xml' } }));
    const things = Array.from({ length: 1300 }, (_, i) => `/thing-${i}`);
    const fetchImpl = site({
      '/': `${text('home')}${things.map((t) => `<a href="${t}">${t}</a>`).join('')}`,
      '/sitemap.xml': list,
      ...Object.fromEntries(things.map((t) => [t, text('thing')])),
    });
    await crawler.crawlSite(new URL('https://a.example/'), { fetchImpl, allowPrivate: true, maxPages: 2 });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('finds posts kept outside a blog folder through the page that lists them', async () => {
    const posted = (day: string) => `<h4>${day} · Sam</h4>`;
    const { pages } = await start({
      '/': `${text('home')}<a href="/blog">Blog</a><a href="/heating">Heating</a>`,
      '/blog': `${text('blog')}<a href="/heating">Heating</a><a href="/heating/cut-your-bills">Bills</a><a href="/quote">Quote</a>`,
      '/heating': text('heating'),
      '/heating/cut-your-bills': `${posted('12 October 2026')}${text('bills')}`,
      '/quote': text('quote'),
    });
    expect(Object.fromEntries(pages.map((p) => [new URL(p.url).pathname, [p.kind, p.publishedOn]]))).toEqual({
      '/': ['page', undefined],
      '/blog': ['page', undefined],
      '/heating': ['page', undefined],
      '/heating/cut-your-bills': ['post', '2026-10-12'],
      // linked from the blog, but not a post by its own account
      '/quote': ['page', undefined],
    });
  });

  it('reads a few of the pages that copy each other and leaves the rest', async () => {
    const towns = ['leith', 'morningside', 'bonnyrigg', 'liberton', 'lasswade', 'portobello', 'newington', 'gorgie'];
    const { pages, skipped } = await start({
      '/': `${text('home')}${towns.map((t) => `<a href="/boiler-repair-${t}">${t}</a>`).join('')}<a href="/gallery">Gallery</a>`,
      '/gallery': text('gallery'),
      ...Object.fromEntries(
        towns.map((t) => [`/boiler-repair-${t}`, `<p>We have been repairing boilers across ${t} for many years, from small flats to large family houses with several bathrooms.</p><p>Call today for a free quote on your ${t} boiler, or book a yearly service with one of our friendly engineers.</p>`])
      ),
    });
    expect(paths(pages).filter((p) => p.startsWith('/boiler'))).toHaveLength(1);
    expect(paths(pages)).toContain('/gallery');
    expect(skipped.filter((s) => s.reason === 'says the same as another page')).toHaveLength(3);
  });

  it('gives a part of the site a rest when asked to slow down, and reads the others meanwhile', async () => {
    let asked = 0;
    const { pages } = await start({
      '/': `${text('home')}<a href="/products/one">1</a><a href="/products/two">2</a><a href="/gallery/room">Room</a>`,
      '/gallery/room': text('room'),
      '/products/one': () =>
        asked++ ? new Response(text('one'), { headers: { 'content-type': 'text/html' } }) : new Response('slow', { status: 429, headers: { 'retry-after': '0.2' } }),
      '/products/two': text('two'),
    });
    expect(paths(pages)).toEqual(['/', '/gallery/room', '/products/one', '/products/two']);
    expect(asked).toBe(2);
  });

  it('waits as long between pages as the site asks, and stops when there is no time left for that', async () => {
    const pages = { '/': `${text('home')}<a href="/about">About</a><a href="/gallery">Gallery</a>`, '/about': text('about'), '/gallery': text('gallery') };
    const read = async (seconds: number) => {
      const from = Date.now();
      const found = await start({ ...pages, '/robots.txt': `User-agent: *\nCrawl-delay: ${seconds}` });
      return [paths(found.pages), Date.now() - from] as const;
    };
    const [two, took] = await read(0.3);
    expect(two).toHaveLength(3);
    expect(took).toBeGreaterThan(550);
    expect((await read(3600))[0]).toEqual(['/']);
  });

  it('takes no more posts than it may, also when it only sees that they are posts once open', async () => {
    const names = Array.from({ length: MAX_SITE_POSTS + 3 }, (_, i) => `/story-${i}`);
    const { pages, skipped } = await start({
      '/': `${text('home')}<a href="/blog">Blog</a>`,
      '/blog': `${text('blog')}${names.map((n) => `<a href="${n}">${n}</a>`).join('')}`,
      ...Object.fromEntries(names.map((n) => [n, `<h4>12 October 2026 · Sam</h4>${text(n.slice(1).replace('-', 'x') + 'x')}`])),
    });
    expect(pages.filter((p) => p.kind === 'post').length).toBeLessThanOrEqual(MAX_SITE_POSTS);
    expect(pages.length + skipped.length).toBeGreaterThan(MAX_SITE_POSTS);
  });

  it('says so when a page sends nothing in time, and reads the others', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const silent = () => new Response(new ReadableStream(), { headers: { 'content-type': 'text/html' } });
      const read = start({ '/': `${text('home')}<a href="/about">About</a><a href="/gallery">Gallery</a>`, '/about': silent, '/gallery': text('gallery') });
      for (let n = 0; n < 60; n++) await vi.advanceTimersByTimeAsync(1000);
      const { pages, skipped } = await read;
      expect(paths(pages)).toEqual(['/', '/gallery']);
      expect(skipped).toContainEqual({ url: 'https://a.example/about', reason: 'sent nothing in time' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a part alone when it asks for longer than we have', async () => {
    const slow = vi.fn(() => new Response('slow', { status: 429, headers: { 'retry-after': '3600' } }));
    const { pages } = await start({ '/': `${text('home')}<a href="/products/one">1</a><a href="/gallery/room">Room</a>`, '/gallery/room': text('room'), '/products/one': slow });
    expect(paths(pages)).toEqual(['/', '/gallery/room']);
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("doesn't follow an address to a part robots.txt keeps to itself", async () => {
    const hidden = vi.fn(() => new Response(text('hidden'), { headers: { 'content-type': 'text/html' } }));
    const pages = { '/': `${text('home')}<a href="/about">About</a>`, '/about': to('/private/about'), '/private/about': hidden, '/robots.txt': 'User-agent: *\nDisallow: /private' };
    expect((await start(pages)).skipped).toEqual([{ url: 'https://a.example/about', reason: 'robots.txt' }]);
    expect(hidden).not.toHaveBeenCalled();
    await expect(start({ ...pages, '/': to('/private/about') })).rejects.toThrow(/robots\.txt/);
  });

  it('knows an old post by its sitemap or its day, also when the homepage links to it', async () => {
    const { pages } = await start({
      '/': `${text('home')}<a href="/twenty-off-cakes">Cakes</a><a href="/our-open-day">Open day</a><a href="/weddings">Weddings</a>`,
      '/sitemap.xml': '<sitemapindex><sitemap><loc>https://a.example/post-sitemap.xml</loc></sitemap></sitemapindex>',
      '/post-sitemap.xml': '<urlset><url><loc>https://a.example/twenty-off-cakes</loc></url></urlset>',
      '/twenty-off-cakes': text('cakes'),
      '/our-open-day': `<p>5 February 2024</p>${text('open')}`,
      '/weddings': text('weddings'),
    });
    expect(Object.fromEntries(pages.map((p) => [new URL(p.url).pathname, [p.kind, p.publishedOn]]))).toEqual({
      '/': ['page', undefined],
      '/twenty-off-cakes': ['post', undefined],
      '/our-open-day': ['post', '2024-02-05'],
      '/weddings': ['page', undefined],
    });
  });

  it('takes no notice of articles on a site that calls every page one, but still finds its posts', async () => {
    const article = (about: string) => `<script type="application/ld+json">{"@type":"Article","datePublished":"2019-02-13"}</script>${text(about)}`;
    const { pages } = await start({
      '/': `${text('home')}<a href="/about">About</a><a href="/product/a-year-of-books">Year</a><a href="/lates">Lates</a><a href="/blog">Blog</a>`,
      '/about': article('about'),
      '/product/a-year-of-books': `${article('year')}<a href="/product/one-book">One</a>`,
      '/product/one-book': article('one'),
      '/lates': article('lates'),
      '/blog': `${text('blog')}<a href="/our-summer-reads-this-year">Summer</a>`,
      '/our-summer-reads-this-year': article('summer'),
    });
    expect(pages.filter((p) => p.kind === 'post').map((p) => new URL(p.url).pathname)).toEqual(['/our-summer-reads-this-year']);
    expect(pages).toHaveLength(7);
  });

  it("reads a shop's products from the list it publishes, with prices in the shop's own money", async () => {
    const seen: string[] = [];
    const list = {
      products: [
        { title: 'Leith Lager <b>', handle: 'leith-lager', body_html: '<p>A crisp lager with a lemon finish.</p><script>x()</script>', variants: [{ price: '3.20' }, { price: '36.00' }] },
        { title: 'Café au lait', handle: 'Café-au-lait', body_html: '<p>Beans for a milky coffee at home.</p>', variants: [{ price: '8.00' }] },
        { title: 'Tour', handle: 'tour', body_html: '<p>An hour round the brewery with four tastings.</p>', variants: [{ price: '25.00' }] },
        { title: 'Odd', handle: '../admin' },
        null,
      ],
    };
    const shop = (currency: string) =>
      site({
        '/': `<script>Shopify.country = "GB"; Shopify.currency = {"active":"GBP","rate":"${currency}"};</script>${text('home')}<a href="/products/leith-lager">Lager</a><a href="/products/café-au-lait">Coffee</a><a href="/products/unlisted">New</a>`,
        '/products.json?limit=100': () => new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } }),
        '/products/leith-lager': () => new Response('slow', { status: 429 }),
        '/products/unlisted': () => new Response('slow', { status: 429, headers: { 'retry-after': '0.01' } }),
      });
    const read = (currency: string) =>
      crawler.crawlSite(new URL('https://a.example/'), { fetchImpl: (url) => (seen.push(url), shop(currency)(url)), allowPrivate: true, pauseMs: 0 });
    const { pages, skipped } = await read('1.0');
    expect(paths(pages)).toEqual(['/', '/products/leith-lager', '/products/caf%C3%A9-au-lait', '/products/tour']);
    expect(pages[1].title).toBe('Leith Lager <b>');
    expect(pages[1].text).toContain('£3.20 to £36.00\nA crisp lager with a lemon finish.');
    expect(pages[3].text).toContain('£25.00');
    // the list is in hand, so the others don't wait for the one it left out
    expect(skipped.filter((s) => !s.url.endsWith('/products/unlisted'))).toEqual([]);
    expect(seen.filter((u) => u.includes('/products/') && !u.includes('unlisted'))).toEqual([]);
    // shown in another country's money: the list's own prices would be wrong
    expect((await read('1.17')).pages[1].text).not.toMatch(/£|3\.20/);
  });

  it('reads the English part of a site in two languages', async () => {
    const links = (...to: string[]) => to.map((t) => `<a href="${t}">${t}</a>`).join('');
    const inOther = (...languages: string[]) => languages.map((l) => `<link rel="alternate" hreflang="${l.split(' ')[0]}" href="${l.split(' ')[1]}">`).join('');
    const read = async (languages: string[]) =>
      paths(
        (
          await start({
            '/': `${inOther(...languages)}${text('home')}${links('/en/about', '/en-gb/about', '/cy/about')}`,
            '/en/about': text('about'),
            '/en-gb/about': text('here'),
            '/cy/about': text('amdanom'),
          })
        ).pages
      );
    expect(await read(['en /en/', 'en-us /en/', 'cy /cy/', 'en-ie /en-gb/'])).toEqual(['/', '/en/about']);
    expect(await read(['en /en/', 'x-default /en', 'cy /cy/', 'en-ie /en-gb'])).toEqual(['/', '/en/about']);
    // a version for the UK goes first
    expect(await read(['en /en/', 'EN-GB /en-gb/', 'x-default /en-gb/', 'cy /cy/'])).toEqual(['/', '/en-gb/about']);
  });

  it("isn't kept short by other sites' pages, and leaves a site alone that keeps ours waiting", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const site = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`/page${i}`, text(`page${i}`)]));
    const home = { '/': `${text('home')}${Object.keys(site).map((p) => `<a href="${p}">${p}</a>`).join('')}` };
    const clean = vi.spyOn(PageCleaner.prototype, 'clean');
    try {
      // two minutes for each page
      clean.mockImplementation(async (html, url, options, waited) => {
        vi.setSystemTime(Date.now() + 120_000);
        waited?.(120_000);
        return cleanHtml(html, url, options);
      });
      expect((await start({ ...home, ...site })).pages).toHaveLength(9);
      clean.mockImplementation(async (html, url, options) => {
        vi.setSystemTime(Date.now() + 120_000);
        return cleanHtml(html, url, options);
      });
      expect((await start({ ...home, ...site })).pages).toHaveLength(3);
      clean.mockImplementation(async (html, url, options) => {
        if (url.includes('page')) throw new Error('too much to read');
        return cleanHtml(html, url, options);
      });
      expect((await start({ ...home, ...site })).skipped).toHaveLength(3);
    } finally {
      clean.mockRestore();
      vi.useRealTimers();
    }
  });

  it('tries an empty homepage once more, and says when a page says too little', async () => {
    let asked = 0;
    const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } });
    const { pages, skipped } = await start({
      '/': () => html(asked++ ? `${text('home')}<a href="/contact">Contact</a><a href="/trade">Trade</a>` : ''),
      '/contact': '<p>Call in</p>',
      '/trade': '<p>Shops and bars can order from trade@a.example, and we deliver every Thursday.</p>',
    });
    expect(asked).toBe(2);
    expect(paths(pages)).toEqual(['/', '/trade']);
    expect(skipped).toEqual([{ url: 'https://a.example/contact', reason: 'says too little' }]);
  });

  it("finds older posts on the later pages of the blog's own list", async () => {
    const list = (posts: string[], more = '') => `${posts.map((p) => `<h2>${p}</h2><a href="/${p}">${p}</a>`).join('')}${more}`;
    const post = (n: string) => `<p>3 March 2025</p>${text(n)}`;
    const { pages } = await start({
      '/': `${text('home')}<a href="/blog">Blog</a>`,
      '/blog': list(['one'], '<a href="/blog?page=2">Older</a>'),
      '/blog?page=2': list(['two'], '<a href="/blog/page/3/">Older</a>'),
      '/blog/page/3/': list(['three']),
      '/one': post('one'),
      '/two': post('two'),
      '/three': post('three'),
    });
    expect(pages.filter((p) => p.kind === 'post').map((p) => new URL(p.url).pathname).sort()).toEqual(['/one', '/three', '/two']);
    expect(paths(pages).filter((p) => p.includes('page'))).toEqual([]);
  });

  it("keeps what a page sent when it is not as long as the site said", async () => {
    const short = () => {
      let sent = false;
      return new Response(
        new ReadableStream({
          pull(c) {
            if (sent) return c.error(new Error('Response body length does not match content-length header'));
            sent = true;
            c.enqueue(new TextEncoder().encode(text('home')));
          },
        }),
        { headers: { 'content-type': 'text/html' } }
      );
    };
    expect((await start({ '/': short })).pages).toHaveLength(1);
  });

  it('leaves out events that are over', async () => {
    const { pages, skipped } = await start({
      '/': `${text('home')}<a href="/events/fair">Fair</a><a href="/events/talk">Talk</a>`,
      '/events/fair': `<p>This event has passed.</p>${text('fair')}`,
      '/events/talk': text('talk'),
    });
    expect(paths(pages)).toEqual(['/', '/events/talk']);
    expect(skipped).toEqual([{ url: 'https://a.example/events/fair', reason: 'over' }]);
  });

  it('gives up on a folder the site no longer has', async () => {
    const seen: string[] = [];
    const fetchImpl = site({ '/': `${text('home')}${[1, 2, 3, 4, 5, 6].map((n) => `<a href="/articles/${n}">${n}</a>`).join('')}` });
    await crawler.crawlSite(new URL('https://a.example/'), {
      fetchImpl: (url) => (seen.push(url), fetchImpl(url)),
      allowPrivate: true,
      pauseMs: 0,
    });
    expect(seen.filter((u) => u.includes('/articles/'))).toHaveLength(3);
  });

  it("asks for our own country's site when a shop sends us to another one", async () => {
    const uk = `${text('home')}<p>Tea, £4.50</p><a href="/shop">Shop</a>`;
    const { pages } = await start({
      '/': to('https://a.other/'),
      'https://a.other/': `${text('home')}<p>Tea, €6.00</p>`,
      '/?country=GB': uk,
      '/shop': to('https://a.other/shop'),
      '/shop?country=GB': text('shop'),
    });
    expect(pages.map((p) => p.url)).toEqual(['https://a.example/', 'https://a.example/shop']);
    expect(pages[0].text).toContain('£4.50');
    const shown = await start({
      '/': `<script>Shopify.country = "IT";</script>${text('home')}<p>Tea, €6.00</p>`,
      '/?country=GB': `<script>Shopify.country = "GB";</script>${uk}`,
    });
    expect(shown.pages[0].text).toContain('£4.50');
  });

  it("follows the owner's own name to another ending, by that site's rules, and nowhere else", async () => {
    const moved = { '/': to('https://a.other/'), 'https://a.other/': `${text('home')}<a href="/secret/x">x</a>`, 'https://a.other/secret/x': text('secret') };
    const { pages, skipped } = await start({ ...moved, 'https://a.other/robots.txt': 'User-agent: *\nDisallow: /secret' });
    expect(pages.map((p) => p.url)).toEqual(['https://a.other/']);
    expect(skipped).toEqual([{ url: 'https://a.other/secret/x', reason: 'robots.txt' }]);
    await expect(start({ ...moved, 'https://a.other/robots.txt': 'User-agent: *\nDisallow: /' })).rejects.toThrow(/robots\.txt/);
    await expect(start({ '/': to('https://someone-else.example/'), 'https://someone-else.example/': text('x') })).rejects.toThrow(/someone-else\.example/);
    await expect(start({}, 'https://www.facebook.com/ourcafe')).rejects.toThrow(/social network/);
    await expect(start({ '/': to('https://www.facebook.com/ourcafe'), 'https://www.facebook.com/ourcafe': text('x') })).rejects.toThrow(/social network/);
    // the name is all of it, not only how it starts
    const from = (there: string, here: string) => start({ [`https://${there}/`]: to(`https://${here}/`), [`https://${here}/`]: text('home') }, `https://${there}/`);
    for (const [there, here] of [['ourcafe.co.uk', 'www.ourcafe.com'], ['ourcafe.com', 'ourcafe.org.uk'], ['book.ourcafe.co.uk', 'book.ourcafe.com']]) {
      expect((await from(there, here)).pages.map((p) => p.url)).toEqual([`https://${here}/`]);
    }
    for (const [there, here] of [['book.ourcafe.co.uk', 'book.someone-else.com'], ['shop.ourcafe.com', 'shop.ourcafe-leeds.com'], ['ourcafe.wixsite.com', 'ourcafe.github.io.example']]) {
      await expect(from(there, here)).rejects.toThrow(`takes visitors to ${here}`);
    }
  });

  it('reads only what is under the address of one page, and the whole site from its front page', async () => {
    const all = {
      '/': `${text('front')}<a href="/biz/joes-cafe">Joe’s</a>`,
      '/biz/joes-cafe': `${text('joe')}<a href="/biz/joes-cafe/menu">Menu</a><a href="/biz/joes-cafe-leeds">Another</a><a href="/">All</a>`,
      '/biz/joes-cafe/menu': text('menu'),
      '/biz/joes-cafe-leeds': text('leeds'),
      '/biz/mill-lane-bakery': text('bakery'),
      '/sitemap.xml': `<urlset>${['joes-cafe', 'mill-lane-bakery'].map((n) => `<url><loc>https://a.example/biz/${n}</loc></url>`).join('')}</urlset>`,
    };
    for (const address of ['/biz/joes-cafe', '/biz/joes-cafe/']) {
      const { pages } = await start({ ...all, '/biz/joes-cafe/': all['/biz/joes-cafe'] }, `https://a.example${address}`);
      expect(paths(pages).map((p) => p.replace(/\/$/, ''))).toEqual(['/biz/joes-cafe', '/biz/joes-cafe/menu']);
    }
    expect((await start(all)).pages).toHaveLength(5);
    // its own front page there: /view/joes-cafe/home
    const view = { '/view/joes-cafe/home': `${text('front')}<a href="/view/joes-cafe/menu">Menu</a><a href="/view/other/home">x</a>`, '/view/joes-cafe/menu': text('menu'), '/view/other/home': text('other') };
    expect(paths((await start(view, 'https://a.example/view/joes-cafe/home')).pages)).toEqual(['/view/joes-cafe/home', '/view/joes-cafe/menu']);
    // the business has left, and what is there now isn't theirs
    await expect(start({ ...all, '/biz/gone': to('/') }, 'https://a.example/biz/gone')).rejects.toThrow(/front page of a\.example/);
    // a front page has many addresses
    const about = { '/about': text('about') };
    const front = `${text('front')}<a href="/about">About</a>`;
    for (const address of ['/en-gb/', '/index.html', '/home', '/en/home']) {
      expect([address, (await start({ ...about, [address]: front }, `https://a.example${address}`)).pages.length]).toEqual([address, 2]);
      expect([address, (await start({ ...about, '/': to(address), [address]: front })).pages.length]).toEqual([address, 2]);
    }
    expect((await start({ ...about, '/': to('/welcome'), '/welcome': front })).pages).toHaveLength(2);
  });

  it('reads one page when it is named after the "?" or the "#"', async () => {
    const about = { '/about': text('about'), '/sitemap.xml': '<urlset><url><loc>https://a.example/biz/mill-lane-bakery</loc></url></urlset>', '/biz/mill-lane-bakery': text('bakery') };
    const joe = `${text('joe')}<a href="/about">About</a><a href="/biz.php?id=5">Another</a>`;
    for (const address of ['/?shop=joes-cafe', '/index.php?biz=joes-cafe', '/biz.php?id=4', '/#/joes-cafe', '/#!/joes-cafe']) {
      const { pages } = await start({ ...about, [address.split('#')[0]]: joe }, `https://a.example${address}`);
      expect([address, pages.map((p) => p.text.includes('joe1'))]).toEqual([address, [true]]);
    }
    // unless that says something else
    for (const address of ['/?utm_source=insta&fbclid=1', '/?gad_source=1&gbraid=x', '/?msclkid=x', '/?gclid=1&gclsrc=aw.ds', '/?s_kwcid=AL!1&ef_id=x', '/?lang=en', '/#contact', '/#/']) {
      expect([address, (await start({ ...about, [address.split('#')[0]]: joe }, `https://a.example${address}`)).pages.length]).toEqual([address, 3]);
    }
    await expect(start({ ...about, '/?shop=gone': to('/en/'), '/en/': joe }, 'https://a.example/?shop=gone')).rejects.toThrow(/front page of a\.example/);
  });

  it('reads long lists of rules and addresses quickly', async () => {
    const from = Date.now();
    const long = 'a'.repeat(1900);
    const rules = parseRobots(`User-agent: *\n${`Disallow: /*${long}b\n`.repeat(250)}Allow:${' '.repeat(100_000)}x\rx`, 'KanosenaBot');
    expect(rules.isAllowed(`/${long}`)).toBe(true);
    expect(rules.isAllowed(`/x${long}b`)).toBe(false);
    const links = Array.from({ length: 12_000 }, (_, i) => `<a href="/${'/'.repeat(i < 200 ? 1900 : 0)}p${i}">x</a>`).join('');
    const versions = Array.from({ length: 5000 }, (_, i) => `<link rel="alternate" hreflang="fr" href="/v${i}/">`).join('');
    const page = cleanHtml(`${versions}<p>hi</p><a href="/${'a'.repeat(2000)}">x</a>${links}`, 'https://a.example/');
    expect([page.links.length, page.versions.length]).toEqual([5000, 200]);
    expect(page.links.every((l) => l.length <= 2000)).toBe(true);
    const addresses = new SiteAddresses(new URL('https://a.example/'), page.versions);
    page.links.forEach((l) => addresses.add(l));
    for (let i = 0; i < 60; i++) addresses.next('page');
    // however an address reached us
    const endless = 'a'.repeat(1_900_000);
    const before = addresses.waiting('page');
    addresses.add(`https://a.example/${endless}`);
    addresses.add(`https://a.example/${'é'.repeat(1900)}`);
    addresses.add(`https://a.example/${'a/'.repeat(30)}`);
    expect(addresses.waiting('page')).toBe(before);
    expect(rules.isAllowed(`/${endless}`)).toBe(false);
    const listed = ['a'.repeat(255), 'a'.repeat(256), endless].map((handle) => ({ title: 'Loaf', handle }));
    expect(productPages(JSON.stringify({ products: listed })).size).toBe(1);
    const many = parseRobots(`User-agent: *\n${Array.from({ length: 40_000 }, (_, i) => `allow:*a${i}`).join('\n')}`, 'KanosenaBot');
    for (let i = 0; i < 10; i++) many.isAllowed(`/${long}`);
    expect(Date.now() - from).toBeLessThan(5000);
    // an address nobody would type isn't followed
    await expect(start({ '/': to(`/${long}${long}`) })).rejects.toThrow(/could not open/);
  });

  it("doesn't count a site without words as read", async () => {
    const empty = '<html><head><title>Our café</title></head><body><div id="root"></div></body></html>';
    await expect(start({ '/': empty })).rejects.toThrow(/hardly any words/);
    await expect(start({ '/': `${empty}<a href="/menu">Menu</a>`, '/menu': empty })).rejects.toThrow(/hardly any words/);
    // one page that says something is enough, and a small site says little
    expect((await start({ '/': '<p>Boilers fitted and serviced in Leeds since 1987. Gas Safe registered.</p>' })).pages).toHaveLength(1);
    expect(paths((await start({ '/': `${empty}<a href="/menu">Menu</a>`, '/menu': text('menu') })).pages)).toContain('/menu');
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

  it('keeps the little a page says when the other source finds no more on it', async () => {
    const short = '<p>Ring the bell at the side door, we are open from Tuesday to Saturday.</p>';
    const go = async (open: PageSource['open']) =>
      (
        await crawler.crawlSite(new URL('https://a.example/'), {
          fetchImpl: site({ '/': `${text('home')}<a href="/visit">Visit</a>`, '/visit': short }),
          allowPrivate: true,
          pauseMs: 0,
          source: { name: 'test', open },
          sourceFor: 'empty',
        })
      ).pages[1].text;
    expect(await go(async () => { throw new CrawlError('HTTP 500'); })).toContain('Ring the bell');
    expect(await go(async (url) => ({ finalUrl: url.toString(), html: '<p></p>' }))).toContain('Ring the bell');
    expect(await go(async (url) => ({ finalUrl: url.toString(), html: `${short}${text('visit')}` }))).toContain('visit39');
  });

  it('opens a site our own connection fails on through the other source, by its robots.txt', async () => {
    const lost = vi.fn(async (): Promise<Response> => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'HPE_INVALID_HEADER_TOKEN' } });
    });
    const theirs: Record<string, string> = {
      '/robots.txt': '<html><head></head><body><pre style="white-space: pre-wrap;">User-agent: *\nDisallow: /secret</pre></body></html>',
      '/': `${text('home')}<a href="/repairs">Repairs</a><a href="/secret/x">x</a>`,
      '/repairs': text('repairs'),
    };
    const through = (pages: Record<string, string>, no = 'HTTP 404') => ({
      name: 'test',
      open: vi.fn(async (url: URL) => {
        if (!(url.pathname in pages)) throw new CrawlError(no);
        return { finalUrl: url.toString(), html: pages[url.pathname] };
      }),
    });
    const go = (source: PageSource, fetchImpl: () => Promise<Response> = lost) =>
      crawler.crawlSite(new URL('https://a.example/'), { fetchImpl, allowPrivate: true, pauseMs: 0, source, sourceFor: 'empty' });

    const { pages, skipped } = await go(through(theirs));
    expect(paths(pages)).toEqual(['/', '/repairs']);
    expect(skipped).toEqual([{ url: 'https://a.example/secret/x', reason: 'robots.txt' }]);
    const moved = { ...through(theirs), open: vi.fn(async (url: URL) => ({ finalUrl: url.pathname === '/' ? 'https://a.example/secret/home' : url.toString(), html: theirs[url.pathname] })) };
    await expect(go(moved)).rejects.toThrow(/robots\.txt/);
    // a robots.txt that breaks means "do not read", whoever asks
    await expect(go(through({ '/': theirs['/'] }, 'HTTP 503'))).rejects.toThrow(/robots\.txt/);

    // a site that turns us away isn't tried another way
    const refused = through(theirs);
    await expect(go(refused, async () => new Response('', { status: 403 }))).rejects.toThrow(/turned our reader away/);
    const dropped = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } });
    await expect(go(refused, () => Promise.reject(dropped))).rejects.toThrow(/could not open your homepage/);
    expect(refused.open.mock.calls.map(([u]) => u.pathname)).toEqual(['/robots.txt']);
  });

  it("doesn't hand the other source a page on someone else's site", async () => {
    const open = vi.fn();
    const { skipped } = await crawler.crawlSite(new URL('https://a.example/'), {
      fetchImpl: site({ '/': `${text('home')}<a href="/fb">Us</a>`, '/fb': to('https://social.example/us'), 'https://social.example/us': '<p>hi</p>' }),
      allowPrivate: true,
      pauseMs: 0,
      source: { name: 'test', open },
      sourceFor: 'empty',
    });
    expect(open).not.toHaveBeenCalled();
    expect(skipped).toEqual([{ url: 'https://a.example/fb', reason: 'left the site' }]);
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
    // the site itself asks for a rest, so that part of it gets one
    const slow = vi.fn(async () => answer({ success: true, data: { rawHtml: 'x', metadata: { statusCode: 429 } } }));
    await expect(new FirecrawlPageSource('fc-test', slow).open(page)).rejects.toMatchObject({ message: 'HTTP 429', waitMs: 60_000 });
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
