// OURS: which pages of a website are worth reading, and in what order. The
// first rules serve every read; the rest serve reading a whole site (business
// learning, WebsiteCrawler.crawlSite): main pages first, then the newest posts.
import { MAX_ADDRESS_CHARS, MAX_VERSIONS, pageDate } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';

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

// "/about//" as "/about". An address is untrusted, so without a regular
// expression, which takes long over a thousand slashes in a row.
const withoutEndSlashes = (path: string) => {
  let end = path.length;
  while (path[end - 1] === '/') end--;
  return path.slice(0, end);
};

export const canonical = (u: URL) => {
  const c = new URL(u.toString());
  c.hash = '';
  if (c.pathname.length > 1) c.pathname = withoutEndSlashes(c.pathname);
  return c.toString();
};

const pageLink = (link: string) => {
  try {
    const u = new URL(link);
    return ['http:', 'https:'].includes(u.protocol) ? u : null;
  } catch {
    return null;
  }
};

// A link as the address of a page on this site, without its query, or null
// when it leads elsewhere or to a file.
export const pageAddress = (link: string, home: URL): URL | null => {
  const u = pageLink(link);
  if (!u || siteKey(u.hostname) !== siteKey(home.hostname)) return null;
  if (SKIP_EXT.test(u.pathname.toLowerCase()) || /\/(mailto|tel):/i.test(u.pathname)) return null;
  u.search = '';
  return u;
};

// The same page has one address here, with or without "www." or "https".
export const siteAddress = (u: URL, home: URL) => {
  const c = new URL(u);
  c.protocol = home.protocol;
  c.hostname = home.hostname;
  c.port = home.port;
  return canonical(c);
};

// The most pages read from one site, and how many of them may be posts.
export const MAX_SITE_PAGES = 60;
export const MAX_SITE_POSTS = 40;
// A shop with hundreds of products shouldn't crowd out everything else.
const MAX_PER_FOLDER = 6;
// Addresses taken from sitemaps and links at most.
const MAX_KNOWN = 5000;
// No page of a small business is this many folders deep
const MAX_PARTS = 20;
// After this many pages that don't exist, or that copy each other, the others
// like them are left alone.
const MAX_MISSING = 3;
const MAX_COPIES = 3;
// How many kinds of copies are kept count of
const MAX_COPIED = 50;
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
// the second and later pages of a list, which only lead to posts
const LATER_PAGE = /\/page\/\d+\/?$/;

// A whole site has pages with all sorts of names, so here the rules above
// match whole words: "/range" but not "/plumber-newtongrange", "/legal" but
// not "/legal-advice".
const TELLING = [
  /\b(about|story|who-we-are|history|values|mission|sustainability)\b/,
  /\b(services?|what-we-do|treatments?|offers?|solutions?)\b/,
  // not every page about one branch: /leeds-tea-shop
  /\b(products?|collections?|menus?|ranges?|prices?|pricing)\b|\/(our-|the-)?shop\b/,
  /\b(contact|contact-us|find-us|locations?|visit|areas?|where)\b/,
  /\b(team|people|meet)\b/,
  /\b(faqs?|frequently-asked-questions|how-it-works)\b/,
];
const NOT_READ = [
  /^(log-?in|sign-?(in|up)|register|(my-)?account|basket|cart|checkout|search|feed|(product-)?tags?|tagged|author|cdn-cgi|wp-(admin|json|login.*))$/,
  /^(privacy|cookies?|terms|legal)(-(policy|policies|notice|statement|information|settings|preferences|and|of|conditions?|use)\b.*)?$/,
  /-(privacy|cookies?)-(policy|notice|statement)$|-terms-((and-)?conditions|of-(use|sale|service|purchase))$|^thank(s|-?you)$|^product-recall/,
  // customers' words are left out, so there is nothing else on these
  /^((our|customer|client)-)?reviews$|(^|-)testimonials?(-\d+)?$/,
];
const SHOP_FOLDER = /^(products?|product-category|collections?|shop|store)$/;

// The parts of a path, without the country or language it may start with
// (/uk/en/about, /en-gb/about).
const COUNTRY_OR_LANGUAGE = /^[a-z]{2}([-_][a-z]{2})?$/;
const partsOf = (path: string) => {
  const parts = path.toLowerCase().split('/').filter(Boolean);
  const from = parts.findIndex((p) => !COUNTRY_OR_LANGUAGE.test(p));
  return from === -1 ? [] : parts.slice(from);
};

// Where this country's part of the site starts (/uk/en/), when the homepage is
// in one and most of its links stay there. Otherwise nothing.
export const ownPart = (home: URL, links: string[]) => {
  const parts = home.pathname.toLowerCase().split('/').filter(Boolean);
  if (!parts.length || !parts.every((p) => COUNTRY_OR_LANGUAGE.test(p))) return '';
  const start = `/${parts.join('/')}/`;
  const paths = links.map((l) => pageAddress(l, home)?.pathname.toLowerCase()).filter((p): p is string => !!p);
  return paths.filter((p) => `${p}/`.startsWith(start)).length > paths.length / 2 ? start : '';
};

// The front page of a site, or of its part for one country.
const FRONT_PAGE = /(?:^|\/+)(?:(?:index|home|homepage|default)(?:\.\w+)?)?$/;
const isFrontPage = (path: string) => !partsOf(path).join('/').replace(FRONT_PAGE, '');

// What an address can carry along that has nothing to do with which page it is
const NOT_THE_PAGE = /^(utm_\w+|\w*clk?id|\w*braid|srsltid|_\w+|(mc|mtm|pk|gad|hsa|fb|li|y|trk|ref)_\w+|mkt_tok|gclsrc|s_kwcid|ef_id|dm_i|rwg_token|igshid|igsh|mibextid|sfnsn|epik|si|trk|ref|referrer|source|campaign|hl|lang|language|locale|country|currency)$/i;

// Some sites name the page after a "?" or a "#": /?shop=joes-cafe, /#/joes-cafe
const namedAfterPath = (u: URL) => [...u.searchParams.keys()].some((k) => !NOT_THE_PAGE.test(k)) || /^#!?\/+[^/]/.test(u.hash);

// Whether an address is of a whole website, or of its part for one country.
export const isWholeSite = (u: URL) => isFrontPage(u.pathname) && !namedAfterPath(u);

// A business on somebody else's site, such as a directory, has a page there and
// maybe a few under it: /biz/joes-cafe. The rest is about others, so the owner
// can't speak for it. Nothing is under a page named after the "?" or the "#".
export const onlyUnder = (home: URL) => (namedAfterPath(home) ? null : `${home.pathname.toLowerCase().replace(FRONT_PAGE, '')}/`);

// Which part of the site a page is in. Shops keep all their main pages under
// /pages/, so that isn't one. Pages like /plumbers-in-leith and
// /plumbers-in-gorgie are, although they have no folder.
const placeOf = (path: string) => {
  const parts = partsOf(path);
  const own = parts[0] === 'pages' ? parts.slice(1) : parts;
  const words = own.length === 1 ? own[0].split('-') : [];
  return {
    folder: own.length > 1 ? own[0] : words.length > 2 ? `${words[0]}-${words[1]}-` : '',
    within: parts.slice(0, -1).join('/'),
    depth: own.length,
  };
};

// The page that lists the posts: /blog, or one of a shop's /blogs/our-journal.
export const isBlogFront = (path: string) => {
  const parts = partsOf(path);
  return BLOG_FOLDER.test(parts[parts.length - 1] || '') || (parts.length === 2 && parts[0] === 'blogs');
};

// The nth page of a list, when the list itself links to it.
export const laterPage = (front: URL, links: string[], n: number): URL | null => {
  const path = withoutEndSlashes(front.pathname);
  for (const link of links) {
    const u = pageLink(link);
    if (!u || siteKey(u.hostname) !== siteKey(front.hostname)) continue;
    const at = withoutEndSlashes(u.pathname);
    if (at === `${path}/page/${n}`) return u;
    if (at === path && u.searchParams.get('page') === String(n)) return u;
  }
  return null;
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

// Something for sale, or a page every website has (/about-us, /contact). Some
// site builders call these articles too, with a day.
export const neverPost = (path: string) => {
  const parts = partsOf(path);
  if (parts.slice(0, -1).some((p) => BLOG_FOLDER.test(p))) return false;
  return (
    parts.slice(0, -1).some((p) => SHOP_FOLDER.test(p)) ||
    (placeOf(path).depth === 1 && parts[parts.length - 1].split('-').length <= 3 && TELLING.some((p) => p.test(path)))
  );
};

// How much a main page is likely to say about the business. The blog's own
// front page counts, because it leads to the posts. So does what the homepage
// links to, and what isn't tucked away in a folder.
const worth = (path: string, onHome: boolean) => {
  const hit = TELLING.findIndex((p) => p.test(path));
  const named = Math.max(hit === -1 ? 0 : TELLING.length - hit, isBlogFront(path) ? 3 : 0);
  return named + (onHome ? 2 : 0) + (placeOf(path).depth === 1 ? 1 : 0);
};

interface KnownAddress extends SiteAddress {
  order: number;
  path: string;
  parts: string[];
  folder: string;
  within: string;
  // main pages: the higher the sooner
  worth: number;
  depth: number;
  onHome: boolean;
  // we have the page already, so it needn't wait for the site
  inHand: boolean;
}

// How reading one part of a site is going
interface FolderSoFar {
  pages: number;
  told: number;
  restsUntil: number;
}

// Every address of one site found so far, and which to read next.
export class SiteAddresses {
  private _waiting = new Map<string, KnownAddress>();
  private _known = new Set<string>();
  private _folders = new Map<string, FolderSoFar>();
  // how many pages a folder turned out not to have, while none opened
  private _missing = new Map<string, number>();
  // the parts of their paths
  private _read: string[][] = [];
  private _copies = new Map<string, { like: (parts: string[]) => boolean; count: number }>();
  private _versions: string[];

  // versions: where the same site for other countries or languages starts
  // part: the only part of the site to read, when it has one for each country
  // under: read nothing but what is under this path, unless it is empty
  constructor(private _home: URL, versions: string[] = [], private _part = '', private _under = '') {
    this._known.add(canonical(_home));
    // links are kept without what comes after the "?"
    this._known.add(siteAddress(pageAddress(_home.toString(), _home) || _home, _home));
    this._versions = versions
      .slice(0, MAX_VERSIONS)
      .map((v) => `${withoutEndSlashes(pageAddress(v, _home)?.pathname.toLowerCase() || '')}/`)
      .filter((v) => v !== '/' && !_home.pathname.toLowerCase().startsWith(v));
  }

  otherVersion(path: string) {
    const at = `${path.toLowerCase()}/`;
    return this._versions.some((v) => at.startsWith(v));
  }

  // Another country's part, by where it starts (/fr/fr/, /mena/en/). A page in
  // no country's part (/our-values) is for everyone.
  notOurs(path: string) {
    if (this.otherVersion(path) || !`${path.toLowerCase()}/`.startsWith(this._under)) return true;
    if (!this._part || `${path.toLowerCase()}/`.startsWith(this._part)) return false;
    return path.toLowerCase().split('/').filter(Boolean).slice(0, 2).some((p) => COUNTRY_OR_LANGUAGE.test(p));
  }

  // from: a sitemap of posts lists posts, and what only the blog's front page
  // links to is probably one
  add(link: string, from: { changedOn?: string; posts?: 'listed' | 'linked'; onHome?: boolean; inHand?: boolean } = {}) {
    const u = link.length > MAX_ADDRESS_CHARS ? null : pageAddress(link, this._home);
    const path = u?.pathname.toLowerCase() || '';
    const parts = partsOf(path);
    if (!u || parts.length > MAX_PARTS || parts.some((p) => NOT_READ.some((r) => r.test(p))) || LATER_PAGE.test(path) || this.notOurs(path)) return;
    const url = siteAddress(u, this._home);
    const listing = parts.some((p) => LISTING.test(p)) || isBlogFront(path);
    if (this._known.has(url)) {
      const waiting = this._waiting.get(url);
      if (!waiting) return;
      waiting.changedOn ??= from.changedOn;
      waiting.inHand ||= !!from.inHand;
      if (from.posts === 'listed' && !listing) Object.assign(waiting, { kind: 'post', likely: false });
      if (from.posts === 'linked' && !listing) this.likelyPost(waiting);
      return;
    }
    // letters like "é" make an address longer than it was typed
    if (this._known.size >= MAX_KNOWN || url.length > MAX_ADDRESS_CHARS) return;
    this._known.add(url);
    const sure = !listing && (from.posts === 'listed' || looksLikePost(path));
    const added: KnownAddress = {
      url,
      kind: sure ? 'post' : 'page',
      changedOn: from.changedOn,
      order: this._known.size,
      path,
      parts,
      ...placeOf(path),
      worth: worth(path, !!from.onHome),
      onHome: !!from.onHome,
      inHand: !!from.inHand,
    };
    this._waiting.set(url, added);
    if (from.posts === 'linked' && !listing) this.likelyPost(added);
  }

  private likelyPost(address: KnownAddress) {
    if (address.kind === 'post' || address.onHome || neverPost(address.path)) return;
    address.kind = 'post';
    address.likely = true;
  }

  private folder(url: string) {
    const { folder: name, within } = placeOf(new URL(url).pathname);
    let so = this._folders.get(name);
    if (!so) this._folders.set(name, (so = { pages: 0, told: 0, restsUntil: 0 }));
    return { name, within, so };
  }

  // The best page not read yet: main pages first, best first, or the newest
  // posts. Nothing when that kind has run out.
  next(kind: SitePageKind, fullFolders = false): KnownAddress | null {
    const now = Date.now();
    // most of the pages like it said nothing new
    const copied = [...this._copies.values()].filter(
      (c) => c.count >= MAX_COPIES && c.count > this._read.filter(c.like).length - c.count
    );
    const open = [...this._waiting.values()]
      .filter((a) => {
        const so = this._folders.get(a.folder);
        return (
          a.kind === kind &&
          (a.inHand || (so?.restsUntil || 0) <= now) &&
          (this._missing.get(a.within) || 0) < MAX_MISSING &&
          (kind === 'post' || fullFolders || !a.folder || (so?.pages || 0) < MAX_PER_FOLDER) &&
          !copied.some((c) => c.like(a.parts))
        );
      })
      .sort((a, b) =>
        kind === 'post'
          ? (b.changedOn || '').localeCompare(a.changedOn || '') || a.order - b.order
          : b.worth - a.worth || a.depth - b.depth || a.order - b.order
      );
    const [best] = open;
    if (!best) return null;
    // the front page of a part first: "What's on" before one of its events
    const found =
      (kind === 'page' && open.find((a) => a.depth > 0 && a.depth < best.depth && best.path.startsWith(`${withoutEndSlashes(a.path)}/`))) || best;
    this._waiting.delete(found.url);
    return found;
  }

  waiting(kind: SitePageKind) {
    return [...this._waiting.values()].filter((a) => a.kind === kind).length;
  }

  // A page was read. When it turned out to be a post, so are its neighbours.
  read(url: string, kind: SitePageKind) {
    const { name, within, so } = this.folder(url);
    this._read.push(partsOf(new URL(url).pathname));
    this._missing.set(within, -Infinity);
    if (kind === 'page') so.pages++;
    else if (name) [...this._waiting.values()].filter((a) => a.folder === name).forEach((a) => this.likelyPost(a));
  }

  // There is no such page, or it leads to another site. A sitemap can list a
  // whole folder that was moved or taken away.
  missing(url: string) {
    const { within } = this.folder(url);
    if (within) this._missing.set(within, (this._missing.get(within) || 0) + 1);
  }

  // The site asked us to slow down. Shops do that for one part, such as their
  // products, so the rest can still be read meanwhile.
  rest(address: KnownAddress, ms: number) {
    const { so } = this.folder(address.url);
    so.restsUntil = ++so.told >= MAX_TOLD ? Infinity : Date.now() + ms;
    this._waiting.set(address.url, address);
  }

  // When the next resting part may be read again, if there is one.
  restEnds() {
    const ends = [...this._waiting.values()]
      .map((a) => this._folders.get(a.folder)?.restsUntil || 0)
      .filter((t) => t > Date.now() && t !== Infinity);
    return ends.length ? Math.min(...ends) : null;
  }

  // Two pages say the same, such as one per town. When their addresses differ
  // in one place only, that tells which others may too.
  copies(a: string, b: string) {
    const x = partsOf(new URL(a).pathname);
    const y = partsOf(new URL(b).pathname);
    const at = x.findIndex((p, i) => p !== y[i]);
    if (at === -1 || x.length > MAX_PARTS || x.length !== y.length || x.some((p, i) => i !== at && p !== y[i])) return;
    const [one, other] = [x[at].split('-'), y[at].split('-')];
    const most = Math.min(one.length, other.length) - 1;
    let from = 0;
    while (from < most && one[from] === other[from]) from++;
    let to = 0;
    while (to < most - from && one[one.length - 1 - to] === other[other.length - 1 - to]) to++;
    if (x.length === 1 && !from && !to) return;
    const start = one.slice(0, from).map((w) => `${w}-`).join('');
    const end = one.slice(one.length - to).map((w) => `-${w}`).join('');
    const key = x.map((p, i) => (i === at ? `${start}*${end}` : p)).join('/');
    const like = (parts: string[]) =>
      parts.length === x.length && parts.every((p, i) => (i === at ? p.startsWith(start) && p.endsWith(end) : p === x[i]));
    if (!this._copies.has(key) && this._copies.size >= MAX_COPIED) return;
    const known = this._copies.get(key) || { like, count: 0 };
    known.count++;
    this._copies.set(key, known);
  }
}

// What calendars on a website say about an event once it is over
export const isOver = (text: string) => /\bthis event (has|is) (now )?(passed|finished|ended|over)\b/i.test(text);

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
      .filter((e) => e.url && e.url.length <= MAX_ADDRESS_CHARS),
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

const A_PRICE = /[£$€]\s?\d+(?:[.,]\d+)*/g;
const wordsIn = (lines: string[]) => new Set(lines.join(' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);

// Whether a page only says what another one already said, give or take a name
// (one page per town, say). Lines they share word for word are menus, footers
// and the like, so the rest decides. A price that the other one doesn't give is
// always something new.
export const saysTheSame = (text: string, other: string) => {
  const prices: string[] = other.match(A_PRICE) || [];
  if ((text.match(A_PRICE) || []).some((p) => !prices.includes(p))) return false;
  const lines = new Set(text.split('\n'));
  const others = new Set(other.split('\n'));
  const mine = wordsIn([...lines].filter((l) => !others.has(l)));
  if (mine.size < wordsIn([...lines]).size / 10) return true;
  const theirs = wordsIn([...others].filter((l) => !lines.has(l)));
  return [...mine].filter((w) => theirs.has(w)).length / Math.max(mine.size, theirs.size) >= 0.8;
};

// Menus, footers and the same few lines about delivery repeat on many pages.
// Kept once, where they first appear, so the AI reads each page's own words.
// A price or a number stays with the words around it: "500+" next to the wrong
// words is a wrong fact.
export const dropRepeatedLines = <T extends { text: string }>(pages: T[]): T[] => {
  if (pages.length < 5) return pages;
  const counts = new Map<string, number>();
  for (const p of pages) {
    for (const line of new Set(p.text.split('\n'))) counts.set(line, (counts.get(line) || 0) + 1);
  }
  // each line with the ones around it, which a bare price or number belongs to
  const around = (lines: string[], i: number) => [lines[i - 1] || '', lines[i], lines[i + 1] || ''].join('\n');
  const settings = new Map<string, number>();
  for (const p of pages) {
    const lines = p.text.split('\n');
    for (const s of new Set(lines.map((_, i) => around(lines, i)))) settings.set(s, (settings.get(s) || 0) + 1);
  }
  const repeated = Math.max(5, pages.length / 8);
  const most = (n?: number) => (n || 0) > pages.length / 2;
  const seen = new Set<string>();
  return pages.map((p) => {
    const lines = p.text.split('\n');
    const own = lines.map((line) => (counts.get(line) || 0) < repeated || !seen.has(line));
    const keep = [...own];
    for (let from = 0; from < lines.length; from++) {
      if (own[from]) continue;
      let to = from;
      while (to + 1 < lines.length && !own[to + 1]) to++;
      if (to - from < SHORT_RUN && lines.slice(from, to + 1).some(isFigure)) keep.fill(true, from, to + 1);
      if (from > 0 && (isFigure(lines[from]) || isFigure(lines[from - 1]))) keep[from] = true;
      if (to + 1 < lines.length && isFigure(lines[to + 1])) keep[to] = true;
      // the last price of a list, with what it is for: the next line isn't
      if (to + 1 < lines.length && isFigure(lines[to])) keep.fill(true, Math.max(from, to - 1), to + 1);
      from = to;
    }
    // on most pages it is a banner or the basket, also with a number in it
    const banner = lines.map(
      (line, i) =>
        !own[i] &&
        most(counts.get(line)) &&
        (!isFigure(line) || (line.match(/\p{L}{2,}/gu) || []).length >= 3 || most(settings.get(around(lines, i))))
    );
    const figureStays = (i: number) => i >= 0 && i < lines.length && keep[i] && !banner[i] && isFigure(lines[i]);
    banner.forEach((is, i) => {
      if (is && !figureStays(i - 1) && !figureStays(i + 1)) keep[i] = false;
    });
    lines.forEach((line) => seen.add(line));
    return { ...p, text: lines.filter((_, i) => keep[i]).join('\n') };
  });
};

// A list this long that repeats is a menu or other products, also when there
// are prices in it.
const SHORT_RUN = 5;
// a price, an amount or a time, but not a phone number
const isFigure = (line: string) => line.length <= 60 && /\d/.test(line) && line.replace(/\D/g, '').length < 9;

// Shops often show visitors the site, prices and money of the country they
// come from, and our server isn't in the UK. This asks for our own country's.
const ourCountry = () => (process.env.NEXT_PUBLIC_DEFAULT_LOCALE || 'en-GB').split('-')[1]?.toUpperCase() || 'GB';
export const shownElsewhere = (country?: string) => !!country && country !== ourCountry();
export const forOurCountry = (url: URL) => {
  const u = new URL(url);
  u.searchParams.set('country', ourCountry());
  return u;
};
