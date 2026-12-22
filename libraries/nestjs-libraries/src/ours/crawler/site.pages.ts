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

// A link as the address of a page on this site, without its query, or null
// when it leads elsewhere or to a file.
export const pageAddress = (link: string, home: URL): URL | null => {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(u.protocol) || siteKey(u.hostname) !== siteKey(home.hostname)) return null;
  if (SKIP_EXT.test(u.pathname.toLowerCase())) return null;
  u.search = '';
  return u;
};

// The most pages read from one site, and how many of them may be posts.
export const MAX_SITE_PAGES = 60;
export const MAX_SITE_POSTS = 40;
// A shop with hundreds of products shouldn't crowd out everything else.
const MAX_PER_FOLDER = 6;
// Addresses taken from sitemaps and links at most.
const MAX_KNOWN = 5000;
// After this many pages that don't exist, or that copy each other, the others
// like them are left alone.
const MAX_MISSING = 3;
const MAX_COPIES = 3;
// How often a part of the site may ask us to slow down
const MAX_TOLD = 3;

export type SitePageKind = 'page' | 'post';

export interface SiteAddress {
  url: string;
  kind: SitePageKind;
  // a post going by where it is linked from: the page itself has to agree
  likely?: boolean;
  // when the sitemap says it last changed (YYYY-MM-DD)
  changedOn?: string;
}

const BLOG_FOLDER = /^(blogs?|news|articles?|journal|stories|insights|advice|guides?|updates|tips|latest|press|magazine|posts?)$/;
const LISTING = /^(category|categories|tag|tags|tagged|topics?|author|page|archive)$/;

// A whole site has pages with all sorts of names, so here the rules above
// match whole words: "/range" but not "/plumber-newtongrange", "/legal" but
// not "/legal-advice".
const TELLING = [
  /\b(about|story|who-we-are|history|values|mission|sustainability)\b/,
  /\b(services?|what-we-do|treatments?|offers?|solutions?)\b/,
  /\b(products?|menus?|shop|ranges?|prices?|pricing)\b/,
  /\b(contact|contact-us|find-us|locations?|visit|areas?|where)\b/,
  /\b(team|people|meet)\b/,
  /\b(faqs?|reviews?|testimonials?)\b/,
];
const NOT_READ = [
  /^(log-?in|sign-?(in|up)|register|(my-)?account|basket|cart|checkout|search|feed|tags?|tagged|author|cdn-cgi|wp-(admin|json|login.*))$/,
  /^(privacy|cookies?|terms|legal)(-(policy|policies|notice|statement|information|settings|preferences|and|of|conditions?|use)\b.*)?$/,
];

const partsOf = (path: string) => path.toLowerCase().split('/').filter(Boolean);

// The page that lists the posts: /blog, or one of a shop's /blogs/our-journal.
export const isBlogFront = (path: string) => {
  const parts = partsOf(path);
  return BLOG_FOLDER.test(parts[parts.length - 1] || '') || (parts.length === 2 && parts[0] === 'blogs');
};

// A post lives in a blog-like folder (/blog/how-to-store-bread) or under a
// date (/2026/05/how-to-store-bread). Its listing pages don't count.
export const looksLikePost = (path: string) => {
  const parts = partsOf(path);
  if (parts.some((p) => LISTING.test(p)) || isBlogFront(path)) return false;
  return (
    parts.slice(0, -1).some((p) => BLOG_FOLDER.test(p)) ||
    (parts.length >= 3 && /^(19|20)\d\d$/.test(parts[0]) && /^\d{1,2}$/.test(parts[1]))
  );
};

// How much a main page is likely to say about the business. The blog's own
// front page counts, because it leads to the posts.
const worth = (path: string) => {
  const hit = TELLING.findIndex((p) => p.test(path));
  return Math.max(hit === -1 ? 0 : TELLING.length - hit, isBlogFront(path) ? 3 : 0);
};

interface KnownAddress extends SiteAddress {
  order: number;
  path: string;
  folder: string;
  // main pages: the higher the sooner
  worth: number;
  depth: number;
  onHome: boolean;
}

// How reading one part of a site is going
interface FolderSoFar {
  pages: number;
  opened: boolean;
  missing: number;
  told: number;
  restsUntil: number;
}

// Every address of one site found so far, and which to read next.
export class SiteAddresses {
  private _waiting = new Map<string, KnownAddress>();
  private _known = new Set<string>();
  private _folders = new Map<string, FolderSoFar>();
  private _copies = new Map<string, { start: string; end: string; count: number }>();
  private _versions: string[];

  // versions: where the same site for other countries or languages starts
  constructor(private _home: URL, versions: string[] = []) {
    this._known.add(canonical(_home));
    this._versions = versions
      .map((v) => pageAddress(v, _home)?.pathname.toLowerCase().replace(/\/*$/, '/') || '/')
      .filter((v) => v !== '/' && !_home.pathname.toLowerCase().startsWith(v));
  }

  otherVersion(path: string) {
    return this._versions.some((v) => `${path.toLowerCase()}/`.startsWith(v));
  }

  // from: a sitemap of posts lists posts, and what only the blog's front page
  // links to is probably one
  add(link: string, from: { changedOn?: string; posts?: 'listed' | 'linked'; onHome?: boolean } = {}) {
    const u = pageAddress(link, this._home);
    const path = u?.pathname.toLowerCase() || '';
    const parts = partsOf(path);
    if (!u || parts.some((p) => NOT_READ.some((r) => r.test(p))) || this.otherVersion(path)) return;
    const url = canonical(u);
    const listing = parts.some((p) => LISTING.test(p)) || isBlogFront(path);
    if (this._known.has(url)) {
      const waiting = this._waiting.get(url);
      if (!waiting) return;
      waiting.changedOn ??= from.changedOn;
      if (from.posts === 'linked' && !listing) this.likelyPost(waiting);
      return;
    }
    if (this._known.size >= MAX_KNOWN) return;
    this._known.add(url);
    const sure = !listing && (from.posts === 'listed' || looksLikePost(path));
    const added: KnownAddress = {
      url,
      kind: sure ? 'post' : 'page',
      changedOn: from.changedOn,
      order: this._known.size,
      path,
      folder: parts.length > 1 ? parts[0] : '',
      worth: worth(path),
      depth: parts.length,
      onHome: !!from.onHome,
    };
    this._waiting.set(url, added);
    if (from.posts === 'linked' && !listing) this.likelyPost(added);
  }

  private likelyPost(address: KnownAddress) {
    if (address.kind === 'post' || address.onHome) return;
    address.kind = 'post';
    address.likely = true;
  }

  private folder(url: string) {
    const parts = partsOf(new URL(url).pathname);
    const name = parts.length > 1 ? parts[0] : '';
    let so = this._folders.get(name);
    if (!so) this._folders.set(name, (so = { pages: 0, opened: false, missing: 0, told: 0, restsUntil: 0 }));
    return { name, so };
  }

  // The best page not read yet: main pages first, best first, or the newest
  // posts. Nothing when that kind has run out.
  next(kind: SitePageKind, fullFolders = false): SiteAddress | null {
    const now = Date.now();
    const copied = [...this._copies.values()].filter((c) => c.count >= MAX_COPIES);
    const [found] = [...this._waiting.values()]
      .filter((a) => {
        const so = this._folders.get(a.folder);
        return (
          a.kind === kind &&
          (so?.restsUntil || 0) <= now &&
          (kind === 'post' || fullFolders || !a.folder || (so?.pages || 0) < MAX_PER_FOLDER) &&
          !copied.some((c) => a.path.startsWith(c.start) && a.path.endsWith(c.end))
        );
      })
      .sort((a, b) =>
        kind === 'post'
          ? (b.changedOn || '').localeCompare(a.changedOn || '') || a.order - b.order
          : b.worth - a.worth || a.depth - b.depth || a.order - b.order
      );
    if (!found) return null;
    this._waiting.delete(found.url);
    return { url: found.url, kind, likely: found.likely, changedOn: found.changedOn };
  }

  waiting(kind: SitePageKind) {
    return [...this._waiting.values()].filter((a) => a.kind === kind).length;
  }

  // A page was read. When it turned out to be a post, so are its neighbours.
  read(url: string, kind: SitePageKind) {
    const { name, so } = this.folder(url);
    so.opened = true;
    if (kind === 'page') so.pages++;
    else if (name) [...this._waiting.values()].filter((a) => a.folder === name).forEach((a) => this.likelyPost(a));
  }

  // The site says there is no such page. A sitemap can list a whole folder
  // that was moved or taken away.
  missing(url: string) {
    const { name, so } = this.folder(url);
    if (name && ++so.missing >= MAX_MISSING && !so.opened) so.restsUntil = Infinity;
  }

  // The site asked us to slow down. Shops do that for one part, such as their
  // products, so the rest can still be read meanwhile.
  rest(address: SiteAddress, ms: number) {
    const { so } = this.folder(address.url);
    so.restsUntil = ++so.told >= MAX_TOLD ? Infinity : Date.now() + ms;
    const u = new URL(address.url);
    const parts = partsOf(u.pathname);
    this._waiting.set(address.url, {
      ...address,
      order: 0,
      path: u.pathname.toLowerCase(),
      folder: parts.length > 1 ? parts[0] : '',
      worth: worth(u.pathname.toLowerCase()),
      depth: parts.length,
      onHome: false,
    });
  }

  // When the next resting part may be read again, if there is one.
  restEnds() {
    const ends = [...this._waiting.values()]
      .map((a) => this._folders.get(a.folder)?.restsUntil || 0)
      .filter((t) => t > Date.now() && t !== Infinity);
    return ends.length ? Math.min(...ends) : null;
  }

  // Two pages say the same, such as one per town. What their addresses have
  // in common tells which others will.
  copies(a: string, b: string) {
    const x = new URL(a).pathname.toLowerCase();
    const y = new URL(b).pathname.toLowerCase();
    const most = Math.min(x.length, y.length);
    let from = 0;
    while (from < most && x[from] === y[from]) from++;
    let to = 0;
    while (to < most - from && x[x.length - 1 - to] === y[y.length - 1 - to]) to++;
    // whole words only
    const start = x.slice(0, from).replace(/[^/-]*$/, '');
    const end = to ? x.slice(-to).replace(/^[^/-]*/, '') : '';
    if (start.length < 2 && end.length < 2) return;
    const known = this._copies.get(`${start}*${end}`) || { start, end, count: 0 };
    known.count++;
    this._copies.set(`${start}*${end}`, known);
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

const sitemapName = (url: string) => url.replace(/^https?:\/\/[^/]*/i, '');

// The parts of a sitemap index worth opening, posts and pages first.
export const usefulSitemaps = (urls: string[], max: number) => {
  const first = (u: string) => Number(/post|page|blog|news|article/i.test(sitemapName(u)));
  return urls
    .filter((u) => !/(image|video|author|users?|tag|categor)/i.test(sitemapName(u)))
    .sort((a, b) => first(b) - first(a))
    .slice(0, max);
};

export const isPostSitemap = (url: string) => /(^|[^a-z])(posts?|blogs?|news|articles?)([^a-z]|$)/i.test(sitemapName(url));

const wordsIn = (lines: string[]) => new Set(lines.join(' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);

// Whether a page only says what another one already said, give or take a name
// (one page per town, say). Lines they share word for word are menus, footers
// and the like, so the rest decides.
export const saysTheSame = (text: string, other: string) => {
  const lines = new Set(text.split('\n'));
  const others = new Set(other.split('\n'));
  const mine = wordsIn([...lines].filter((l) => !others.has(l)));
  if (mine.size < wordsIn([...lines]).size / 10) return true;
  const theirs = wordsIn([...others].filter((l) => !lines.has(l)));
  return [...mine].filter((w) => theirs.has(w)).length / Math.max(mine.size, theirs.size) >= 0.8;
};

// Menus, footers and the same few lines about delivery repeat on many pages.
// Kept once, where they first appear, so the AI reads each page's own words.
export const dropRepeatedLines = <T extends { text: string }>(pages: T[]): T[] => {
  if (pages.length < 5) return pages;
  const counts = new Map<string, number>();
  for (const p of pages) {
    for (const line of new Set(p.text.split('\n'))) counts.set(line, (counts.get(line) || 0) + 1);
  }
  const repeated = Math.max(5, pages.length / 3);
  const kept = new Set<string>();
  return pages.map((p) => {
    const text = p.text.split('\n').filter((line) => (counts.get(line) || 0) < repeated || !kept.has(line)).join('\n');
    p.text.split('\n').forEach((line) => kept.add(line));
    return { ...p, text };
  });
};

// Shops often show visitors the site, prices and money of the country they
// come from, and our server isn't in the UK. This asks for our own country's.
const ourCountry = () => (process.env.NEXT_PUBLIC_DEFAULT_LOCALE || 'en-GB').split('-')[1]?.toUpperCase() || 'GB';
export const shownElsewhere = (country?: string) => !!country && country !== ourCountry();
export const forOurCountry = (url: URL) => {
  const u = new URL(url);
  u.searchParams.set('country', ourCountry());
  return u;
};
