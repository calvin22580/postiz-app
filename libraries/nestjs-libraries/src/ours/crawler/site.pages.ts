// OURS: which pages of a website are worth reading, and in what order. The
// first rules serve every read; the rest serve reading a whole site (business
// learning, WebsiteCrawler.crawlSite): main pages first, then the newest posts.
import { pageDate } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';

export const PRIORITY = [
  /about|our-story|who-we-are|story|history/,
  /service|what-we-do|treatment|offer|solution/,
  /product|menu|shop|range|price|pricing/,
  /contact|find-us|location|visit|area|where/,
  /team|people|meet/,
  /faq|review|testimonial/,
];

export const SKIP_PATH =
  /(login|log-in|signin|sign-in|register|account|basket|cart|checkout|wp-admin|wp-login|privacy|cookie|terms|legal|feed|\/tag\/|\/author\/|search)/;
export const SKIP_EXT =
  /\.(pdf|jpe?g|png|gif|webp|svg|ico|zip|docx?|xlsx?|pptx?|mp4|mp3|xml|json|css|js|txt)$/;

export const siteKey = (host: string) => host.toLowerCase().replace(/^www\./, '');

export const canonical = (u: URL) => {
  const c = new URL(u.toString());
  c.hash = '';
  if (c.pathname.length > 1) c.pathname = c.pathname.replace(/\/+$/, '');
  return c.toString();
};

// The most pages read from one site, and how many of them may be posts.
export const MAX_SITE_PAGES = 60;
export const MAX_SITE_POSTS = 40;
// A shop with hundreds of products shouldn't crowd out everything else.
const MAX_PER_FOLDER = 6;
// Addresses taken from sitemaps and links at most.
const MAX_KNOWN = 5000;

export type SitePageKind = 'page' | 'post';

export interface SiteAddress {
  url: string;
  kind: SitePageKind;
  // when the sitemap says it last changed (YYYY-MM-DD)
  changedOn?: string;
}

const BLOG_FOLDER = /^(blogs?|news|articles?|journal|stories|insights|advice|guides?|updates|tips|latest|press|magazine|posts?)$/;
const LISTING = /^(category|categories|tag|tags|topics?|author|page|archive)$/;

// A post lives in a blog-like folder (/blog/how-to-store-bread) or under a
// date (/2026/05/how-to-store-bread). Its listing pages don't count.
export const looksLikePost = (path: string) => {
  const parts = path.toLowerCase().split('/').filter(Boolean);
  if (parts.some((p) => LISTING.test(p))) return false;
  return (
    parts.slice(0, -1).some((p) => BLOG_FOLDER.test(p)) ||
    (parts.length >= 3 && /^(19|20)\d\d$/.test(parts[0]) && /^\d{1,2}$/.test(parts[1]))
  );
};

// How much a main page is likely to say about the business. The blog's own
// front page counts, because it leads to the posts.
const worth = (path: string) => {
  const hit = PRIORITY.findIndex((p) => p.test(path));
  return Math.max(hit === -1 ? 0 : PRIORITY.length - hit, BLOG_FOLDER.test(path.replace(/\//g, '')) ? 3 : 0);
};

interface KnownAddress extends SiteAddress {
  order: number;
  folder: string;
  // main pages: the higher the sooner
  worth: number;
  depth: number;
}

// Every address of one site found so far, and which to read next.
export class SiteAddresses {
  private _waiting = new Map<string, KnownAddress>();
  private _known = new Set<string>();
  private _folders = new Map<string, number>();

  constructor(private _home: URL) {
    this._known.add(canonical(_home));
  }

  add(link: string, from: { changedOn?: string; posts?: boolean } = {}) {
    let u: URL;
    try {
      u = new URL(link);
    } catch {
      return;
    }
    if (!['http:', 'https:'].includes(u.protocol) || siteKey(u.hostname) !== siteKey(this._home.hostname)) return;
    const path = u.pathname.toLowerCase();
    if (SKIP_EXT.test(path) || SKIP_PATH.test(path)) return;
    u.search = '';
    const url = canonical(u);
    if (this._known.has(url)) {
      const waiting = this._waiting.get(url);
      if (waiting) waiting.changedOn ??= from.changedOn;
      return;
    }
    if (this._known.size >= MAX_KNOWN) return;
    const parts = path.split('/').filter(Boolean);
    this._known.add(url);
    this._waiting.set(url, {
      url,
      kind: !parts.some((p) => LISTING.test(p)) && (from.posts || looksLikePost(path)) ? 'post' : 'page',
      changedOn: from.changedOn,
      order: this._known.size,
      folder: parts.length > 1 ? parts[0] : '',
      worth: worth(path),
      depth: parts.length,
    });
  }

  // The best page not read yet: main pages first, best first, or the newest
  // posts. Nothing when that kind has run out.
  next(kind: SitePageKind, fullFolders = false): SiteAddress | null {
    const [found] = [...this._waiting.values()]
      .filter(
        (a) =>
          a.kind === kind &&
          (kind === 'post' || fullFolders || !a.folder || (this._folders.get(a.folder) || 0) < MAX_PER_FOLDER)
      )
      .sort((a, b) =>
        kind === 'post'
          ? (b.changedOn || '').localeCompare(a.changedOn || '') || a.order - b.order
          : b.worth - a.worth || a.depth - b.depth || a.order - b.order
      );
    if (!found) return null;
    this._waiting.delete(found.url);
    if (kind === 'page') this._folders.set(found.folder, (this._folders.get(found.folder) || 0) + 1);
    return { url: found.url, kind, changedOn: found.changedOn };
  }

  waiting(kind: SitePageKind) {
    return [...this._waiting.values()].filter((a) => a.kind === kind).length;
  }
}

// What a sitemap file lists. A sitemap is untrusted, so it is cut up without
// regular expressions that could run away on a hostile file.
export const parseSitemap = (xml: string) => {
  const inside = (chunk: string, tag: string) => {
    const from = chunk.indexOf(`<${tag}>`);
    const to = from === -1 ? -1 : chunk.indexOf(`</${tag}>`, from);
    if (to === -1) return '';
    return chunk
      .slice(from + tag.length + 2, to)
      .replace('<![CDATA[', '')
      .replace(']]>', '')
      .trim()
      .replace(/&amp;/g, '&');
  };
  const index = xml.includes('<sitemapindex');
  return {
    index,
    entries: xml
      .split(index ? '</sitemap>' : '</url>')
      .slice(0, MAX_KNOWN)
      .map((chunk) => ({ url: inside(chunk, 'loc'), changedOn: pageDate(inside(chunk, 'lastmod')) }))
      .filter((e) => e.url),
  };
};

// The parts of a sitemap index worth opening, posts and pages first.
export const usefulSitemaps = (urls: string[], max: number) =>
  urls
    .filter((u) => !/(image|video|author|users?|tag|categor)/i.test(u.split('/').pop() || ''))
    .sort((a, b) => Number(/post|page|blog|news|article/i.test(b)) - Number(/post|page|blog|news|article/i.test(a)))
    .slice(0, max);

export const isPostSitemap = (url: string) => /(^|[^a-z])(posts?|blogs?|news|articles?)([^a-z]|$)/i.test(url.split('/').pop() || '');

// Menus, footers and cookie notices repeat on every page. Kept once, on the
// first page (the homepage), so the AI reads each page's own words.
export const dropRepeatedLines = <T extends { text: string }>(pages: T[]): T[] => {
  if (pages.length < 5) return pages;
  const counts = new Map<string, number>();
  for (const p of pages) {
    for (const line of new Set(p.text.split('\n'))) counts.set(line, (counts.get(line) || 0) + 1);
  }
  const repeated = pages.length / 2;
  return pages.map((p, i) =>
    i === 0 ? p : { ...p, text: p.text.split('\n').filter((line) => (counts.get(line) || 0) < repeated).join('\n') }
  );
};
