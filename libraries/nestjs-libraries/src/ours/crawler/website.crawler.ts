// OURS: reads a small business website: the homepage plus up to 10 pages on
// the same site, respecting robots.txt. Pages come back as cleaned text.
import { Injectable, Logger } from '@nestjs/common';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { cleanHtml } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { parseRobots, Robots } from '@gitroom/nestjs-libraries/ours/crawler/robots';
import {
  canonical,
  dropRepeatedLines,
  isPostSitemap,
  MAX_SITE_PAGES,
  MAX_SITE_POSTS,
  parseSitemap,
  PRIORITY,
  SiteAddress,
  SiteAddresses,
  siteKey,
  SitePageKind,
  SKIP_EXT,
  SKIP_PATH,
  usefulSitemaps,
} from '@gitroom/nestjs-libraries/ours/crawler/site.pages';
import {
  assertPublicUrl,
  crawlerAllowsPrivate,
  UnsafeUrlError,
} from '@gitroom/nestjs-libraries/ours/crawler/url.safety';

export const MAX_EXTRA_PAGES = 10;
const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 10_000;
const BODY_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
// Reading a whole site: a pause between pages, at least this long and longer
// when the site's robots.txt asks for it, and a limit on the whole read
const PAUSE_MS = 250;
const MAX_PAUSE_MS = 10_000;
const SITE_TIME_MS = 5 * 60 * 1000;
const MAX_SITEMAPS = 10;
// fewer characters than this is a page we couldn't really read
export const MIN_PAGE_CHARS = 200;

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

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface CrawlOptions {
  maxExtraPages?: number;
  allowPrivate?: boolean;
  fetchImpl?: FetchLike;
  onProgress?: (p: CrawlProgress) => void | Promise<void>;
}

// Another way to open a page, for sites that only show their words once
// JavaScript has run (page.source.ts). Which pages to read, robots.txt and
// the cleaning stay ours.
export interface PageSource {
  readonly name: string;
  open(url: URL): Promise<{ finalUrl: string; html: string }>;
}

export interface SiteOptions extends CrawlOptions {
  maxPages?: number;
  source?: PageSource | null;
  // "all": every page goes through the source; "empty": only the pages we
  // couldn't read ourselves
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
    let u: URL;
    try {
      u = new URL(link);
    } catch {
      return;
    }
    if (!['http:', 'https:'].includes(u.protocol)) return;
    if (siteKey(u.hostname) !== siteKey(home.hostname)) return;
    const path = u.pathname.toLowerCase();
    if (SKIP_EXT.test(path) || SKIP_PATH.test(path)) return;
    u.search = '';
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

@Injectable()
export class WebsiteCrawler {
  private _logger = new Logger(WebsiteCrawler.name);

  async crawl(start: URL, options: CrawlOptions = {}): Promise<CrawlResult> {
    const maxExtra = options.maxExtraPages ?? MAX_EXTRA_PAGES;
    const allowPrivate = options.allowPrivate ?? crawlerAllowsPrivate();
    // Upstream's dispatcher checks the address each connection really uses,
    // so a DNS answer that changes after assertPublicUrl can't reach a
    // private address.
    const dispatcher = allowPrivate ? undefined : ssrfSafeDispatcher;
    const fetchImpl: FetchLike =
      options.fetchImpl || ((u, i) => fetch(u, { ...i, dispatcher } as RequestInit));
    const progress = async (p: CrawlProgress) => {
      await options.onProgress?.(p);
    };

    await progress({ stage: 'checking', done: 0, total: 1 });
    await assertPublicUrl(start, allowPrivate);

    const robots = await this.robots(start, fetchImpl, allowPrivate);
    const skipped: CrawlResult['skipped'] = [];
    if (!robots.isAllowed(start.pathname + start.search)) {
      throw new CrawlError(
        'This website asks automated readers like ours not to read its homepage (robots.txt), so we have left it alone.'
      );
    }

    const home = await this.fetchPage(start, fetchImpl, allowPrivate).catch(
      (e) => {
        throw e instanceof UnsafeUrlError || e instanceof CrawlError
          ? e
          : new CrawlError('We could not open your homepage. Please check the address and try again.');
      }
    );
    const homeUrl = new URL(home.finalUrl);
    const homeClean = cleanHtml(home.html, home.finalUrl);
    const pages: CrawledPage[] = [
      {
        url: canonical(homeUrl),
        title: homeClean.title,
        text: homeClean.text,
        truncated: homeClean.truncated,
        removedInstructions: homeClean.removedInstructions,
      },
    ];

    const targets = pickPages(homeUrl, homeClean.links, maxExtra * 2).filter(
      (u) => {
        const parsed = new URL(u);
        if (robots.isAllowed(parsed.pathname + parsed.search)) return true;
        skipped.push({ url: u, reason: 'robots.txt' });
        return false;
      }
    );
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
        const clean = cleanHtml(page.html, page.finalUrl);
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
  // pause between them. Reviews, comments and author details are left out.
  async crawlSite(start: URL, options: SiteOptions = {}): Promise<{ pages: SitePage[]; skipped: CrawlResult['skipped'] }> {
    const maxPages = options.maxPages ?? MAX_SITE_PAGES;
    const allowPrivate = options.allowPrivate ?? crawlerAllowsPrivate();
    const dispatcher = allowPrivate ? undefined : ssrfSafeDispatcher;
    const fetchImpl: FetchLike =
      options.fetchImpl || ((u, i) => fetch(u, { ...i, dispatcher } as RequestInit));
    const until = Date.now() + SITE_TIME_MS;

    await options.onProgress?.({ stage: 'checking', done: 0, total: 1 });
    await assertPublicUrl(start, allowPrivate);
    const robots = await this.robots(start, fetchImpl, allowPrivate);
    if (!robots.isAllowed(start.pathname + start.search)) {
      throw new CrawlError(
        'This website asks automated readers like ours not to read its homepage (robots.txt), so we have left it alone.'
      );
    }
    const pause = Math.min(MAX_PAUSE_MS, Math.max(options.pauseMs ?? PAUSE_MS, robots.crawlDelay * 1000));

    const open = async (url: URL) => {
      const clean = (page: { finalUrl: string; html: string }) => ({
        finalUrl: page.finalUrl,
        ...cleanHtml(page.html, page.finalUrl, { leaveOutPeople: true }),
      });
      if (options.source && options.sourceFor !== 'empty') {
        return clean(await options.source.open(url));
      }
      const own = clean(await this.fetchPage(url, fetchImpl, allowPrivate));
      if (!options.source || own.text.length >= MIN_PAGE_CHARS) return own;
      return clean(await options.source.open(new URL(own.finalUrl)));
    };

    const first = await open(start).catch((e) => {
      if (e instanceof UnsafeUrlError) throw e;
      throw new CrawlError(
        /^HTTP (401|403|429)$/.test((e as Error).message)
          ? 'Your website turned our reader away, which usually means it blocks automated visitors. You can tell us about your business yourself instead.'
          : 'We could not open your homepage. Please check the address and try again.'
      );
    });
    const homeUrl = new URL(first.finalUrl);
    const addresses = new SiteAddresses(homeUrl);
    first.links.forEach((l) => addresses.add(l));
    await this.sitemaps(homeUrl, robots, addresses, fetchImpl, allowPrivate);

    const { links: _links, finalUrl: _finalUrl, article: _article, ...home } = first;
    const pages: SitePage[] = [{ ...home, url: canonical(homeUrl), kind: 'page' }];
    const skipped: CrawlResult['skipped'] = [];
    const count = (kind: SitePageKind) => pages.filter((p) => p.kind === kind).length;
    const progress = (title?: string) =>
      options.onProgress?.({
        stage: 'reading',
        done: pages.length,
        total: Math.min(maxPages, pages.length + addresses.waiting('page') + addresses.waiting('post')),
        ...(title ? { title } : {}),
      });
    await progress(home.title);

    // main pages until only the posts' share is left, then posts, then
    // whatever main pages there is still room for
    const mainShare = maxPages - Math.min(MAX_SITE_POSTS, Math.floor((maxPages * 2) / 3));
    const next = (): SiteAddress | null =>
      (count('page') < mainShare ? addresses.next('page') : null) ||
      (count('post') < MAX_SITE_POSTS ? addresses.next('post') : null) ||
      addresses.next('page') ||
      addresses.next('page', true);

    while (pages.length < maxPages && Date.now() < until) {
      const target = next();
      if (!target) break;
      const url = new URL(target.url);
      if (!robots.isAllowed(url.pathname + url.search)) {
        skipped.push({ url: target.url, reason: 'robots.txt' });
        continue;
      }
      await new Promise((r) => setTimeout(r, pause));
      try {
        const { links, finalUrl, article, ...page } = await open(url);
        const at = new URL(finalUrl);
        if (siteKey(at.hostname) !== siteKey(homeUrl.hostname)) {
          skipped.push({ url: target.url, reason: 'left the site' });
          continue;
        }
        links.forEach((l) => addresses.add(l));
        const key = canonical(at);
        if (pages.some((p) => p.url === key || p.text === page.text)) continue;
        const kind = target.kind === 'post' || (article && !!page.publishedOn) ? 'post' : 'page';
        pages.push({
          ...page,
          url: key,
          kind,
          publishedOn: kind === 'post' ? page.publishedOn || target.changedOn : undefined,
        });
      } catch (e) {
        skipped.push({ url: target.url, reason: (e as Error).message });
        continue;
      }
      await progress(pages[pages.length - 1].title);
    }

    this._logger.log(
      `Read ${count('page')} pages and ${count('post')} posts from ${homeUrl.hostname}, skipped ${skipped.length}`
    );
    return {
      pages: dropRepeatedLines(pages).filter((p, i) => i === 0 || p.text.length >= MIN_PAGE_CHARS),
      skipped,
    };
  }

  // The addresses in the site's own sitemaps: the ones robots.txt names, or
  // the usual places. A site without one is read by following its links.
  private async sitemaps(
    home: URL,
    robots: Robots,
    addresses: SiteAddresses,
    fetchImpl: FetchLike,
    allowPrivate: boolean
  ) {
    const onSite = (link: string) => {
      try {
        return siteKey(new URL(link, home).hostname) === siteKey(home.hostname);
      } catch {
        return false;
      }
    };
    const read = async (link: string) => {
      try {
        const res = await this.request(new URL(link, home), fetchImpl, allowPrivate, 'application/xml');
        return res.ok ? parseSitemap(await this.readBody(res)) : null;
      } catch {
        return null;
      }
    };
    const named = robots.sitemaps.filter(onSite);
    let opened = 0;
    for (const link of named.length ? named : ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml']) {
      if (opened >= MAX_SITEMAPS) return;
      const found = await read(link);
      opened++;
      if (!found?.entries.length) continue;
      const parts = found.index
        ? usefulSitemaps(found.entries.map((e) => e.url).filter(onSite), MAX_SITEMAPS - opened)
        : [];
      for (const part of parts) {
        opened++;
        for (const e of (await read(part))?.entries || []) {
          addresses.add(e.url, { changedOn: e.changedOn, posts: isPostSitemap(part) });
        }
      }
      if (!found.index) {
        for (const e of found.entries) addresses.add(e.url, { changedOn: e.changedOn, posts: isPostSitemap(link) });
      }
      // the usual places hold the same list; robots.txt may name several
      if (!named.length) return;
    }
  }

  private async robots(
    start: URL,
    fetchImpl: FetchLike,
    allowPrivate: boolean
  ): Promise<Robots> {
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
    } catch {
      return parseRobots('', crawlerUserAgent());
    }
  }

  private async fetchPage(url: URL, fetchImpl: FetchLike, allowPrivate: boolean) {
    const res = await this.request(url, fetchImpl, allowPrivate, 'text/html');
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
    accept: string
  ) {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicUrl(current, allowPrivate);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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
    const timer = setTimeout(() => reader.cancel().catch(() => undefined), BODY_TIMEOUT_MS);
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
    } finally {
      clearTimeout(timer);
    }
    return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
  }
}
