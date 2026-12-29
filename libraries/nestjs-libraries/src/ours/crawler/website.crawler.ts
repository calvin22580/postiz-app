// OURS: reads a small business website: the homepage plus up to 10 pages on
// the same site, respecting robots.txt. Pages come back as cleaned text.
import { Injectable, Logger } from '@nestjs/common';
import { parse } from 'tldts';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { CleanOptions, MAX_ADDRESS_CHARS, SOCIAL_HOSTS, writtenDay } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { PageCleaner, TOO_MUCH } from '@gitroom/nestjs-libraries/ours/crawler/page.cleaner';
import { parseRobots, Robots } from '@gitroom/nestjs-libraries/ours/crawler/robots';
import {
  canonical,
  dropRepeatedLines,
  forOurCountry,
  isBlogFront,
  isOver,
  isPostSitemap,
  laterPage,
  MAX_SITE_PAGES,
  MAX_SITE_POSTS,
  neverPost,
  isWholeSite,
  onlyUnder,
  ownPart,
  pageAddress,
  parseSitemap,
  PRIORITY,
  saysTheSame,
  shownElsewhere,
  siteAddress,
  SiteAddresses,
  siteKey,
  SitePageKind,
  SKIP_PATH,
  usefulSitemaps,
} from '@gitroom/nestjs-libraries/ours/crawler/site.pages';
import { productPages, SHOP_PRODUCTS } from '@gitroom/nestjs-libraries/ours/crawler/shop.products';
import {
  assertPublicUrl,
  crawlerAllowsPrivate,
  otherAddresses,
  UnknownSiteError,
  UnsafeUrlError,
} from '@gitroom/nestjs-libraries/ours/crawler/url.safety';

export const MAX_EXTRA_PAGES = 10;
export const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 10_000;
const BODY_TIMEOUT_MS = 20_000;
// Small businesses' websites can be slow, and a whole read has the time
const SITE_TIMEOUT_MS = 25_000;
const MAX_REDIRECTS = 5;
// Reading a whole site: a pause between pages, at least this long and longer
// when the site's robots.txt asks for it or when it says that it is too busy (at
// most ten seconds then), and a limit on the whole read
const PAUSE_MS = 250;
const MAX_PAUSE_MS = 10_000;
const SITE_TIME_MS = 5 * 60 * 1000;
const MAX_SITEMAPS = 10;
// How long a part of the site is left alone when it asks us to slow down
// without saying for how long
export const REST_MS = 60_000;
// A site that keeps this many of its pages to itself isn't read much further
const MAX_REFUSED = 500;
// fewer characters than this is a page we couldn't really read
export const MIN_PAGE_CHARS = 200;
// A contact page can be shorter than that and still say something
const MIN_OWN_CHARS = 40;
// The site answered, in a way Node can't read and a browser can (one header
// split over two lines, for example). The code depends on Node's version. Any
// other failure, such as a dropped connection, may be the site saying no.
const UNREADABLE = /^(HPE_\w+|UND_ERR_RES_CONTENT_LENGTH_MISMATCH)$/;
// After this many pages that take the reader too long, the site is left alone
const MAX_TOO_MUCH = 3;
// How many pages of a blog's own list are opened to find older posts
const MAX_LIST_PAGES = 4;

export interface CrawledPage {
  url: string;
  title: string;
  text: string;
  truncated: boolean;
  removedInstructions: number;
}

// A page read for business learning: a main page or a post, and when the post
// was published (YYYY-MM-DD)
export interface SitePage extends CrawledPage {
  kind: SitePageKind;
  publishedOn?: string;
}

export interface CrawlProgress {
  stage: 'checking' | 'reading';
  done: number;
  total: number;
  // the page just read (whole-site reads)
  title?: string;
}

export interface CrawlResult {
  pages: CrawledPage[];
  skipped: { url: string; reason: string }[];
}

export class CrawlError extends Error {}

// The site asked us to slow down (HTTP 429), and for how long.
export class SlowDownError extends CrawlError {
  constructor(readonly waitMs: number) {
    super('HTTP 429');
  }
}

// The page takes more reading than we give one.
class TooMuchError extends CrawlError {}

const NOT_ALLOWED =
  'This website asks automated readers like ours not to read its homepage (robots.txt), so we have left it alone.';
// why a page was skipped
const ROBOTS = 'robots.txt';
const NOT_OPENED = 'We could not open your homepage. Please check the address and try again.';
const NO_WORDS =
  'We opened your website but found hardly any words on it. Some websites only show them once a browser has run the page, and our reader can’t see those. You can tell us about your business yourself instead.';
const NOT_READ = 'Your homepage opened, but we could not read it. You can tell us about your business yourself instead.';
const TURNED_AWAY =
  'Your website turned our reader away, which usually means it blocks automated visitors. You can tell us about your business yourself instead.';
const SOCIAL = 'That’s a page on a social network. Give us the address of your own website, or tell us about your business yourself.';
const movedTo = (url: URL) => `That address takes visitors to ${siteKey(url.hostname)}. If that’s your website too, give us that address instead.`;

// What the owner is told when their homepage can't be read
const homeProblem = (e: Error) => {
  if (e instanceof UnsafeUrlError || e.message === NOT_READ) return e;
  return new CrawlError(/^HTTP (401|403|429)$/.test(e.message) ? TURNED_AWAY : NOT_OPENED);
};

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface CrawlOptions {
  maxExtraPages?: number;
  allowPrivate?: boolean;
  fetchImpl?: FetchLike;
  onProgress?: (p: CrawlProgress) => void | Promise<void>;
}

// Another way to open a page, for sites that only show their words once
// JavaScript has run (firecrawl.page.source.ts). Which pages to read,
// robots.txt and the cleaning stay ours.
export interface PageSource {
  readonly name: string;
  open(url: URL): Promise<{ finalUrl: string; html: string }>;
}

export interface SiteOptions extends CrawlOptions {
  maxPages?: number;
  source?: PageSource | null;
  // "all": every page goes through the source; "empty": only the pages our
  // own reader couldn't make sense of or found nothing on
  sourceFor?: 'all' | 'empty';
  pauseMs?: number;
}

export const crawlerUserAgent = () => {
  const brand = (process.env.NEXT_PUBLIC_BRAND_NAME || 'Kanosena').replace(
    /[^a-z0-9]/gi,
    ''
  );
  return `${brand}Bot/1.0 (+${
    process.env.NEXT_PUBLIC_SOURCE_CODE_URL ||
    'https://github.com/calvin22580/postiz-app'
  })`;
};

export const pickPages = (home: URL, links: string[], max: number) => {
  const seen = new Set<string>([canonical(home)]);
  const candidates: { url: string; score: number; depth: number; order: number }[] = [];
  links.forEach((link, order) => {
    const u = pageAddress(link, home);
    const path = u?.pathname.toLowerCase() || '';
    if (!u || SKIP_PATH.test(path)) return;
    const key = canonical(u);
    if (seen.has(key)) return;
    seen.add(key);
    const hit = PRIORITY.findIndex((p) => p.test(path));
    candidates.push({
      url: key,
      score: hit === -1 ? 0 : PRIORITY.length - hit,
      depth: path.split('/').filter(Boolean).length,
      order,
    });
  });
  return candidates
    .sort((a, b) => b.score - a.score || a.depth - b.depth || a.order - b.order)
    .slice(0, max)
    .map((c) => c.url);
};

const sameSite = (a: URL, b: URL) => siteKey(a.hostname) === siteKey(b.hostname);
// "ourcafe.co.uk" and "ourcafe.com", but not "book.ourcafe.com" and "book.other.com"
const nameOf = (u: URL) => {
  const host = siteKey(u.hostname);
  const ending = parse(host, { allowPrivateDomains: true }).publicSuffix || '';
  return host.slice(0, host.length - ending.length);
};
// Older sites aren't in UTF-8, and what the server or the page says about it is
// often out of date. So it is UTF-8 when it can be read as that, and only then
// what they say it is. A letter that was cut in half doesn't change it.
const CHARSET = /charset\s*=[\s"']*([\w-]+)/i;
const CHARSET_IN_PAGE = /<meta\s[^>]{0,200}?charset\s*=[\s"']*([\w-]+)/i;
const COMMENTS = /<!--[\s\S]*?(?:-->|$)/g;
// a page says it near its start
const LOOKED_AT = 100_000;
const MARKS: [string, string][] = [
  ['efbbbf', 'utf-8'],
  ['fffe', 'utf-16le'],
  ['feff', 'utf-16be'],
];
const decode = (body: Buffer, type: string) => {
  // a page that was cut off can end halfway a letter
  const as = (charset: string, fatal = false) => new TextDecoder(charset, { fatal }).decode(body, { stream: true });
  const served = type.match(CHARSET)?.[1] || '';
  const start = body.toString('hex', 0, 3);
  const mark = MARKS.find(([bytes]) => start.startsWith(bytes))?.[1] || served.match(/^utf-16(le|be)?$/i)?.[0];
  if (mark) return as(mark);
  try {
    return as('utf-8', true);
  } catch {
    // read on
  }
  const utf8 = as('utf-8');
  let [letters, wrong] = [0, 0];
  for (let i = 0; i < utf8.length; i++) {
    const code = utf8.charCodeAt(i);
    if (code > 0x7f) letters++;
    if (code === 0xfffd) wrong++;
  }
  if (letters >= 2 * wrong) return utf8;
  const said = served || body.toString('latin1', 0, LOOKED_AT).replace(COMMENTS, '').match(CHARSET_IN_PAGE)?.[1] || '';
  try {
    return as(/^utf-?(8|16)/i.test(said) ? 'windows-1252' : said);
  } catch {
    return as('windows-1252');
  }
};
// a browser shows a text file inside a page of its own
const fileInPage = (html: string) => {
  const from = /^\s*<html/i.test(html) ? html.indexOf('<pre') : -1;
  const start = html.indexOf('>', from) + 1;
  const end = html.lastIndexOf('</pre>');
  return from >= 0 && start && end >= start ? html.slice(start, end) : html;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// A page or a sitemap can list thousands of addresses: the rest of the app gets
// its turn in between.
const inParts = async <T>(all: T[], size: number, each: (one: T) => void) => {
  for (let i = 0; i < all.length; i += size) {
    all.slice(i, i + size).forEach(each);
    if (i + size < all.length) await sleep(0);
  }
};
const pageOnly = ({ title, text, truncated, removedInstructions }: Omit<CrawledPage, 'url'>) => ({
  title,
  text,
  truncated,
  removedInstructions,
});

@Injectable()
export class WebsiteCrawler {
  private _logger = new Logger(WebsiteCrawler.name);
  private _cleaner = new PageCleaner();

  // What every read starts with: how to fetch, and the site's own say in it.
  private async begin(given: URL, options: SiteOptions) {
    const allowPrivate = options.allowPrivate ?? crawlerAllowsPrivate();
    // Upstream's dispatcher checks the address each connection really uses,
    // so a DNS answer that changes after assertPublicUrl can't reach a
    // private address.
    const dispatcher = allowPrivate ? undefined : ssrfSafeDispatcher;
    const fetchImpl: FetchLike =
      options.fetchImpl || ((u, i) => fetch(u, { ...i, dispatcher } as RequestInit));

    await options.onProgress?.({ stage: 'checking', done: 0, total: 1 });
    const { start, robots } = await this.firstToAnswer(given, fetchImpl, allowPrivate, options.source);
    if (!robots.isAllowed(start.pathname + start.search)) throw new CrawlError(NOT_ALLOWED);
    return { start, allowPrivate, fetchImpl, robots };
  }

  // The address they gave, or else another one that the same site has.
  private async firstToAnswer(given: URL, fetchImpl: FetchLike, allowPrivate: boolean, source?: PageSource | null) {
    const ask = async (start: URL) => {
      await assertPublicUrl(start, allowPrivate);
      const robots = await this.askRobots(start, fetchImpl, allowPrivate);
      return robots && { start, robots };
    };
    const answer = await ask(given).catch((e) => {
      if (e instanceof UnknownSiteError) return e;
      throw e;
    });
    if (answer && !(answer instanceof UnknownSiteError)) return answer;
    // together, so that nobody waits for each of them. It can also be only the
    // robots.txt of the address they gave that doesn't answer.
    const addresses = otherAddresses(given);
    const [answers, ...others] = await Promise.all([
      !answer && !!addresses.length && this.answers(given, fetchImpl, allowPrivate),
      ...addresses.map((address) => ask(address).catch(() => null)),
    ]);
    const other = others.find((o) => !!o);
    if (other && !answers) return other;
    if (answer) throw answer;
    return { start: given, robots: await this.robotsFrom(source, given) };
  }

  // Whether anything answers there, also when it is a no.
  private async answers(url: URL, fetchImpl: FetchLike, allowPrivate: boolean) {
    try {
      const res = await this.request(url, fetchImpl, allowPrivate, 'text/html');
      await res.body?.cancel();
      return true;
    } catch (e) {
      return e instanceof CrawlError || e instanceof UnsafeUrlError;
    }
  }

  private async clean(html: string, url: string, options?: CleanOptions, waited?: (ms: number) => void) {
    try {
      return await this._cleaner.clean(html, url, options, waited);
    } catch (e) {
      const { host, pathname } = new URL(url);
      this._logger.warn(`Could not read ${host}${pathname} (${html.length} characters): ${(e as Error).message}`);
      throw (e as Error).message === TOO_MUCH ? new TooMuchError(NOT_READ) : new CrawlError(NOT_READ);
    }
  }

  async crawl(given: URL, options: CrawlOptions = {}): Promise<CrawlResult> {
    const maxExtra = options.maxExtraPages ?? MAX_EXTRA_PAGES;
    const { start, allowPrivate, fetchImpl, robots } = await this.begin(given, options);
    const progress = async (p: CrawlProgress) => {
      await options.onProgress?.(p);
    };
    const skipped: CrawlResult['skipped'] = [];

    const home = await this.fetchPage(start, fetchImpl, allowPrivate).catch(
      (e) => {
        throw homeProblem(e);
      }
    );
    const homeUrl = new URL(home.finalUrl);
    // their website only takes visitors there
    if (SOCIAL_HOSTS.test(homeUrl.hostname) && !SOCIAL_HOSTS.test(given.hostname)) throw new CrawlError(SOCIAL);
    // the address they gave didn't answer, and another we tried is somebody
    // else's: a seller of names, for example
    if (start !== given && !sameSite(homeUrl, start) && nameOf(homeUrl) !== nameOf(start)) throw new CrawlError(movedTo(homeUrl));
    const homeClean = await this.clean(home.html, home.finalUrl);
    const pages: CrawledPage[] = [
      {
        url: canonical(homeUrl),
        title: homeClean.title,
        text: homeClean.text,
        truncated: homeClean.truncated,
        removedInstructions: homeClean.removedInstructions,
      },
    ];

    const targets: string[] = [];
    await inParts(pickPages(homeUrl, homeClean.links, maxExtra * 2), 1, (u) => {
      const parsed = new URL(u);
      if (robots.isAllowed(parsed.pathname + parsed.search)) targets.push(u);
      else skipped.push({ url: u, reason: 'robots.txt' });
    });
    const total = 1 + Math.min(maxExtra, targets.length);
    await progress({ stage: 'reading', done: 1, total });

    for (const target of targets) {
      if (pages.length >= 1 + maxExtra) break;
      try {
        const page = await this.fetchPage(new URL(target), fetchImpl, allowPrivate);
        const finalUrl = new URL(page.finalUrl);
        if (siteKey(finalUrl.hostname) !== siteKey(homeUrl.hostname)) {
          skipped.push({ url: target, reason: 'left the site' });
          continue;
        }
        const key = canonical(finalUrl);
        if (pages.some((p) => p.url === key)) continue;
        const clean = await this.clean(page.html, page.finalUrl);
        pages.push({
          url: key,
          title: clean.title,
          text: clean.text,
          truncated: clean.truncated,
          removedInstructions: clean.removedInstructions,
        });
      } catch (e) {
        skipped.push({ url: target, reason: (e as Error).message });
      }
      await progress({ stage: 'reading', done: pages.length, total });
    }

    this._logger.log(
      `Crawled ${pages.length} pages from ${homeUrl.hostname}, skipped ${skipped.length}`
    );
    return { pages, skipped };
  }

  // Reads a whole site for business learning: the pages its sitemap and links
  // lead to, main pages first and then the newest posts, one at a time with a
  // pause between them. Reviews, comments and author details are left out, and
  // so are pages that only copy another one.
  async crawlSite(given: URL, options: SiteOptions = {}): Promise<{ pages: SitePage[]; skipped: CrawlResult['skipped'] }> {
    // later when we had to wait: that isn't time spent on this site
    let until = Date.now() + SITE_TIME_MS;
    let tooMuch = 0;
    if (SOCIAL_HOSTS.test(given.hostname)) throw new CrawlError(SOCIAL);
    const { start, allowPrivate, fetchImpl, ...begun } = await this.begin(given, options);
    let { robots } = begun;
    let country = false;
    let products = new Map<string, string>();

    // another site's robots.txt is its own, and we don't read those anyway
    let site = start;
    const mayRead = (url: URL) => !sameSite(url, site) || robots.isAllowed(url.pathname + url.search);

    const open = async (address: URL) => {
      const url = country ? forOurCountry(address) : address;
      const clean = async (page: { finalUrl: string; html: string }) => {
        const finalUrl = new URL(page.finalUrl);
        if (country) finalUrl.searchParams.delete('country');
        const cleaned = await this.clean(page.html, page.finalUrl, { ownWordsOnly: true }, (ms) => (until += ms)).catch((e) => {
          if (e instanceof TooMuchError) tooMuch++;
          throw e;
        });
        return { ...cleaned, finalUrl };
      };
      const product = products.get(address.pathname.toLowerCase());
      if (product) return clean({ finalUrl: url.toString(), html: product });
      const ours = () => this.fetchPage(url, fetchImpl, allowPrivate, SITE_TIMEOUT_MS, mayRead);
      const { source } = options;
      if (!source) return clean(await ours());
      if (options.sourceFor === 'empty') {
        const page = await ours().catch((e) => {
          if (UNREADABLE.test(e.cause?.code)) return null;
          throw e;
        });
        const own = page && (await clean(page));
        if (own && (own.text.length >= MIN_PAGE_CHARS || !sameSite(own.finalUrl, url))) return own;
        if (own?.text) {
          // the little that it says is better than nothing
          const theirs = await source.open(new URL(page!.finalUrl)).then(clean).catch((): null => null);
          return theirs && theirs.text.length > own.text.length ? theirs : own;
        }
        if (page) return clean(await source.open(new URL(page.finalUrl)));
      }
      return clean(await source.open(url));
    };

    let first = await open(start).catch((e) => {
      throw (e as Error).message === ROBOTS ? new CrawlError(NOT_ALLOWED) : homeProblem(e);
    });
    if (!first.title && !first.text) {
      // seen once on a site that was fine a moment later, and everything else
      // is found from here
      await sleep(options.pauseMs ?? 1000);
      first = await open(start).catch(() => first);
    }
    if (!sameSite(first.finalUrl, start) || shownElsewhere(first.country)) {
      country = true;
      const ours = await open(start).catch(() => null);
      if (ours && sameSite(ours.finalUrl, start)) first = ours;
      else country = false;
    }
    const homeUrl = first.finalUrl;
    if (!sameSite(homeUrl, start)) {
      // The owner spoke for the address they gave. The same name with another
      // ending is still theirs; anything else they have to give us themselves.
      if (SOCIAL_HOSTS.test(homeUrl.hostname)) throw new CrawlError(SOCIAL);
      if (nameOf(homeUrl) !== nameOf(start)) {
        throw new CrawlError(movedTo(homeUrl));
      }
      robots = await this.robots(homeUrl, fetchImpl, allowPrivate, options.source);
      site = homeUrl;
    }
    if (!robots.isAllowed(homeUrl.pathname + homeUrl.search)) throw new CrawlError(NOT_ALLOWED);
    // they spoke for one page, and may not have the rest
    const wholeSite = isWholeSite(start);
    // a redirect doesn't say what comes after the "#", and a browser keeps it
    if (!homeUrl.hash) homeUrl.hash = start.hash;
    if (isWholeSite(homeUrl) && !wholeSite) {
      throw new CrawlError(`That address takes visitors to the front page of ${siteKey(homeUrl.hostname)}. If that whole website is yours, give us that address instead.`);
    }
    let pause = Math.max(options.pauseMs ?? PAUSE_MS, robots.crawlDelay * 1000);
    // whether there was still time for it
    const paused = async (before = until) => {
      if (Date.now() + pause > before) return false;
      await sleep(pause);
      return true;
    };

    // a front page can also be kept elsewhere: / takes visitors to /welcome
    const under = wholeSite ? '' : onlyUnder(homeUrl);
    const maxPages = under === null ? 1 : options.maxPages ?? MAX_SITE_PAGES;
    const addresses = new SiteAddresses(homeUrl, first.versions, ownPart(homeUrl, first.links), under || '');
    if (maxPages > 1) {
      await inParts(first.links, 50, (l) => addresses.add(l, { onHome: true }));
      // a quarter of the time at most, and none that the pages we already know need
      const known = addresses.waiting('page') + addresses.waiting('post');
      const listsUntil = until - Math.max(SITE_TIME_MS * 0.75, Math.min(known, maxPages) * pause);
      await this.sitemaps(homeUrl, robots, addresses, fetchImpl, allowPrivate, () => paused(listsUntil));
    }
    if (maxPages > 1 && first.country && robots.isAllowed(SHOP_PRODUCTS) && (await paused())) {
      const list = new URL(SHOP_PRODUCTS, homeUrl);
      products = await this.request(country ? forOurCountry(list) : list, fetchImpl, allowPrivate, 'application/json')
        .then(async (res) => (res.ok ? productPages(await this.readBody(res), first.currency) : products))
        .catch(() => products);
      products.forEach((_, path) => addresses.add(new URL(decodeURI(path), homeUrl).toString(), { inHand: true }));
    }

    const pages: SitePage[] = [{ ...pageOnly(first), url: canonical(homeUrl), kind: 'page' }];
    const skipped: CrawlResult['skipped'] = [];
    const count = (kind: SitePageKind) => pages.filter((p) => p.kind === kind).length;
    const progress = (title?: string) =>
      options.onProgress?.({
        stage: 'reading',
        done: pages.length,
        total: Math.min(maxPages, pages.length + addresses.waiting('page') + addresses.waiting('post')),
        ...(title ? { title } : {}),
      });
    await progress(first.title);

    // half for main pages, then posts, then whatever main pages there is
    // still room for
    const mainShare = Math.ceil(maxPages / 2);
    const next = () =>
      (count('page') < mainShare ? addresses.next('page') : null) ||
      (count('post') < MAX_SITE_POSTS ? addresses.next('post') : null) ||
      addresses.next('page') ||
      addresses.next('page', true);

    let refused = 0;
    // a site that calls its contact page an article calls every page one
    let knowsArticles = !first.article;
    while (pages.length < maxPages && refused < MAX_REFUSED && tooMuch < MAX_TOO_MUCH && Date.now() < until) {
      const target = next();
      if (!target) {
        // everything left is in a part that asked us to wait
        const ends = addresses.restEnds();
        if (!ends || ends > until) break;
        await sleep(ends - Date.now());
        continue;
      }
      const url = new URL(target.url);
      if (!robots.isAllowed(url.pathname + url.search)) {
        skipped.push({ url: target.url, reason: ROBOTS });
        refused++;
        // the rest of the app gets its turn between checks
        await sleep(0);
        continue;
      }
      if (!products.has(url.pathname.toLowerCase()) && !(await paused())) break;
      try {
        const page = await open(url);
        if (!sameSite(page.finalUrl, homeUrl)) {
          addresses.missing(target.url);
          skipped.push({ url: target.url, reason: 'left the site' });
          continue;
        }
        if (!mayRead(page.finalUrl)) throw new CrawlError(ROBOTS);
        if (isBlogFront(page.finalUrl.pathname)) {
          await inParts(page.links, 50, (l) => addresses.add(l, { posts: 'linked' }));
          // older posts are on the list's next pages
          let links = page.links;
          for (let n = 2; n <= MAX_LIST_PAGES && Date.now() < until; n++) {
            const more = laterPage(page.finalUrl, links, n);
            if (!more || !robots.isAllowed(more.pathname + more.search) || !(await paused())) break;
            links = await open(more).then((p) => p.links, () => []);
            await inParts(links, 50, (l) => addresses.add(l, { posts: 'linked' }));
          }
        } else {
          await inParts(page.links, 50, (l) => addresses.add(l));
        }
        const key = siteAddress(page.finalUrl, homeUrl);
        if (addresses.notOurs(page.finalUrl.pathname) || pages.some((p) => p.url === key)) continue;
        const day = page.publishedOn || writtenDay(page.text);
        const never = neverPost(page.finalUrl.pathname);
        if (page.article && never) knowsArticles = false;
        const listed = target.kind === 'post' && !target.likely;
        // a page the homepage links to may be a post too, when it shows its day
        const seemsPost = (page.article && knowsArticles) || (target.kind === 'post' && !!day) || (target.onHome && !!writtenDay(page.text));
        const kind = listed || (seemsPost && !never) ? 'post' : 'page';
        addresses.read(target.url, kind);
        if (kind === 'page' && isOver(page.text)) {
          skipped.push({ url: target.url, reason: 'over' });
          continue;
        }
        // it didn't look like one before it was opened
        if (kind === 'post' && count('post') >= MAX_SITE_POSTS) {
          skipped.push({ url: target.url, reason: 'enough posts' });
          continue;
        }
        const same = pages.find((p) => saysTheSame(page.text, p.text));
        if (same) {
          addresses.copies(same.url, key);
          skipped.push({ url: target.url, reason: 'says the same as another page' });
          continue;
        }
        pages.push({ ...pageOnly(page), url: key, kind, ...(kind === 'post' && day ? { publishedOn: day } : {}) });
      } catch (e) {
        if (e instanceof SlowDownError) {
          addresses.rest(target, e.waitMs);
          pause = Math.max(pause, Math.min(MAX_PAUSE_MS, pause * 2));
        }
        if (/^HTTP (404|410)$/.test((e as Error).message)) addresses.missing(target.url);
        skipped.push({ url: target.url, reason: (e as Error).message });
        continue;
      }
      await progress(pages[pages.length - 1].title);
    }

    this._logger.log(
      `Read ${count('page')} pages and ${count('post')} posts from ${homeUrl.hostname}, skipped ${skipped.length}`
    );
    const told = dropRepeatedLines(pages).filter((p, i) => {
      if (i === 0 || p.text.length >= MIN_OWN_CHARS) return true;
      skipped.push({ url: p.url, reason: 'says too little' });
      return false;
    });
    // nothing to learn from, so it isn't paid for and doesn't count as a read
    if (told.reduce((sum, p) => sum + p.text.length, 0) < MIN_OWN_CHARS) throw new CrawlError(NO_WORDS);
    return { pages: told, skipped };
  }

  // The addresses in the site's own sitemaps: the ones robots.txt names, or
  // the usual places. A site without one is read by following its links.
  private async sitemaps(
    home: URL,
    robots: Robots,
    addresses: SiteAddresses,
    fetchImpl: FetchLike,
    allowPrivate: boolean,
    paused: () => Promise<boolean>
  ) {
    const onSite = (link: string) => {
      try {
        const url = new URL(link, home);
        return sameSite(url, home) && !addresses.otherVersion(url.pathname);
      } catch {
        return false;
      }
    };
    const read = async (link: string) => {
      if (!(await paused())) return null;
      try {
        const res = await this.request(new URL(link, home), fetchImpl, allowPrivate, 'application/xml');
        return res.ok ? parseSitemap(await this.readBody(res)) : null;
      } catch {
        return null;
      }
    };
    const add = (from: string, entries: { url: string; changedOn?: string }[]) => {
      const posts = isPostSitemap(from) ? ('listed' as const) : undefined;
      return inParts(entries, 50, (e) => addresses.add(e.url, { changedOn: e.changedOn, posts }));
    };
    const named = robots.sitemaps.filter(onSite);
    let opened = 0;
    for (const link of named.length ? named : ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml']) {
      if (opened >= MAX_SITEMAPS) return;
      const found = await read(link);
      opened++;
      if (!found?.entries.length) continue;
      if (found.index) {
        for (const part of usefulSitemaps(found.entries.map((e) => e.url).filter(onSite), MAX_SITEMAPS - opened)) {
          opened++;
          await add(part, (await read(part))?.entries || []);
        }
      } else {
        await add(link, found.entries);
      }
      // the usual places hold the same list; robots.txt may name several
      if (!named.length) return;
    }
  }

  private async robots(
    start: URL,
    fetchImpl: FetchLike,
    allowPrivate: boolean,
    source?: PageSource | null
  ): Promise<Robots> {
    return (await this.askRobots(start, fetchImpl, allowPrivate)) || this.robotsFrom(source, start);
  }

  // Nothing when the site doesn't answer.
  private async askRobots(start: URL, fetchImpl: FetchLike, allowPrivate: boolean): Promise<Robots | null> {
    try {
      const res = await this.request(
        new URL('/robots.txt', start),
        fetchImpl,
        allowPrivate,
        'text/plain'
      );
      if (res.status >= 400 && res.status < 500) {
        return parseRobots('', crawlerUserAgent());
      }
      if (!res.ok) {
        // a server error on robots.txt means "do not crawl" by convention
        return parseRobots('User-agent: *\nDisallow: /', crawlerUserAgent());
      }
      return parseRobots(await this.readBody(res), crawlerUserAgent());
    } catch (e) {
      return e instanceof UnsafeUrlError ? parseRobots('', crawlerUserAgent()) : null;
    }
  }

  private async robotsFrom(source: PageSource | null | undefined, start: URL): Promise<Robots> {
    // the source may still open the site, so it has to ask first too
    const said = await source?.open(new URL('/robots.txt', start)).then(
      (r) => fileInPage(r.html).replace(/&amp;/g, '&'),
      (no: Error) => (/^HTTP 5/.test(no.message) ? 'User-agent: *\nDisallow: /' : '')
    );
    return parseRobots(said || '', crawlerUserAgent());
  }

  private async fetchPage(
    url: URL,
    fetchImpl: FetchLike,
    allowPrivate: boolean,
    timeoutMs = TIMEOUT_MS,
    mayRead?: (url: URL) => boolean
  ) {
    const res = await this.request(url, fetchImpl, allowPrivate, 'text/html', timeoutMs, mayRead);
    if (res.status === 429) {
      const after = res.headers.get('retry-after') || '';
      // in seconds, or until when
      const asked = Number(after) * 1000 || Date.parse(after) - Date.now();
      throw new SlowDownError(asked > 0 ? asked : REST_MS);
    }
    if (!res.ok) {
      throw new CrawlError(`HTTP ${res.status}`);
    }
    const type = res.headers.get('content-type') || '';
    if (type && !/html|xml/i.test(type)) {
      throw new CrawlError('not a web page');
    }
    return { finalUrl: res.url || url.toString(), html: await this.readBody(res) };
  }

  // follows redirects by hand so every hop is checked for safety
  private async request(
    url: URL,
    fetchImpl: FetchLike,
    allowPrivate: boolean,
    accept: string,
    timeoutMs = TIMEOUT_MS,
    // whether robots.txt lets us follow a redirect there
    mayRead?: (url: URL) => boolean
  ) {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicUrl(current, allowPrivate);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(current.toString(), {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'user-agent': crawlerUserAgent(),
            accept,
            'accept-language': 'en-GB,en;q=0.8',
          },
        });
        const location = res.headers.get('location');
        if (res.status >= 300 && res.status < 400 && location) {
          current = new URL(location, current);
          if (!['http:', 'https:'].includes(current.protocol)) {
            throw new CrawlError('redirected away from the web');
          }
          if (current.toString().length > MAX_ADDRESS_CHARS) throw new CrawlError('redirected to an address that is too long');
          if (mayRead && !mayRead(current)) throw new CrawlError(ROBOTS);
          continue;
        }
        Object.defineProperty(res, 'url', { value: current.toString() });
        return res;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new CrawlError('too many redirects');
  }

  private async readBody(res: Response) {
    if (!res.body) return '';
    const reader = res.body.getReader();
    // a page that trickles in for ever is cut off with what it sent so far
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reader.cancel().catch(() => undefined);
    }, BODY_TIMEOUT_MS);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    } catch (e) {
      // some servers send less or more than they say, and browsers show that
      if (!chunks.length) throw e;
    } finally {
      clearTimeout(timer);
    }
    // not the same as an empty page
    if (late && !chunks.length) throw new CrawlError('sent nothing in time');
    return decode(Buffer.concat(chunks), res.headers.get('content-type') || '');
  }
}
