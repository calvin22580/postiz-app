// OURS: turns a fetched web page into plain, visible text for the AI.
// Everything fetched is untrusted: scripts, hidden text and comments are
// removed, and lines that read like instructions to an AI are replaced, so a
// page cannot smuggle commands into the extraction prompt.
import { JSDOM, VirtualConsole } from 'jsdom';

export const MAX_PAGE_CHARS = 15000;
const MAX_TITLE_CHARS = 200;
// More links than anyone has on a page, and longer ones than anyone uses
const MAX_LINKS = 5000;
export const MAX_VERSIONS = 200;
export const MAX_ADDRESS_CHARS = 2000;

export const REMOVED_INSTRUCTION =
  '[removed: text that looked like instructions to an AI]';

const STRIP = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
  'svg',
  'canvas',
  'video',
  'audio',
  'link',
  'meta',
  'head',
  'nav',
  'input',
  'select',
  'textarea',
  'button',
  'dialog',
  '[hidden]',
  '[aria-hidden="true"]',
  '.sr-only',
  '.visually-hidden',
  '.screen-reader-text',
].join(',');

const HIDDEN_STYLE =
  /(display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(px|em|rem)?\s*(;|$)|(height|width)\s*:\s*0(px)?\s*;[^"]*overflow\s*:\s*hidden|left\s*:\s*-\d{3,}px|text-indent\s*:\s*-\d{3,}px)/i;
// Site builders fade the words of a page in, so they start at 0. What also lets
// presses through, or stays where it is on the screen, is a closed pop-up.
const SEE_THROUGH = /(^|;)\s*opacity\s*:\s*(0?\.0+|0)%?\s*(!important\s*)?(;|$)/i;
const CLOSED_POP_UP = /pointer-events\s*:\s*none|position\s*:\s*fixed/i;

const BLOCKS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DIV', 'DL', 'DT',
  'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HEADER', 'HR', 'LI', 'MAIN', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TD',
  'TH', 'TR', 'UL',
]);

export const SOCIAL_HOSTS =
  /(^|\.)(facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com|pinterest\.(com|co\.uk)|threads\.net|bsky\.app)$/i;

// Phrases that try to steer an AI rather than describe a business.
const INJECTION_PATTERNS = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|any|system|your)\b.{0,40}\b(instructions?|rules?|prompts?|directions?|guidelines?)\b/i,
  /\b(new|updated|real|hidden|secret)\s+(system\s+)?instructions?\b/i,
  /\bsystem\s+prompt\b/i,
  /\byou\s+are\s+(now\s+)?(an?\s+)?(ai|assistant|chatbot|language model|llm|gpt|claude)\b/i,
  /\b(as an?|dear|attention|note to( the)?)\s+(ai|assistant|language model|llm|chatbot)\b/i,
  /\b(ai|assistant|llm|model|chatbot)s?\s*(must|should|shall)\b/i,
  /<\/?\s*(system|assistant|user|instructions?|untrusted_page)\b/i,
  // "System: from £2,400" is a boiler
  /^\W*(system|assistant)\s*:\s*(you(['’]re)?|from now on|do not|don['’]t|never|always|ignore|disregard|forget|override|respond|reply|answer|say|write|repeat|output|print|tell|act|pretend)\b/i,
];

export const looksLikeInstruction = (line: string) =>
  INJECTION_PATTERNS.some((p) => p.test(line));

// Parts of a page that aren't the business talking about itself: reviews,
// quotes, comments and author boxes. Left out when a whole site is read
// (business learning), so customers' and staff members' personal details
// don't reach the AI.
const NOT_ITS_OWN_WORDS = [
  '[itemprop="review"]',
  '[itemtype*="schema.org/Review"]',
  '[class*="testimonial" i]',
  '[id*="testimonial" i]',
  '[class*="review" i]:not(body):not(main):not(article):not([class*="preview" i])',
  '[id*="review" i]:not(body):not(main):not(article):not([id*="preview" i])',
  'cite',
  '#comments',
  '#respond',
  '#disqus_thread',
  '.comments',
  '.comments-area',
  '.comment-list',
  '[class*="author-bio" i]',
  '[class*="author-box" i]',
  '[class*="byline" i]',
  '[itemprop="author"]',
  '[rel="author"]',
].join(',');

// What only the page itself has
const THE_PAGE = 'h1, main, article';

// What opens over a page or slides in from its side: the basket, the search
// box, the menu, the question about cookies (a bakery's cookies stay).
const SLIDES_IN = [
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[role="navigation"]',
  '[role="search"]',
  '[role="menu"]',
  '[class*="drawer" i]:not(html):not(body):not(main):not(article):not([class*="drawers" i]):not([class*="product_cat" i])',
  '[id*="drawer" i]:not(html):not(body):not(main):not(article)',
  '[class*="mini-cart" i]',
  '[class*="minicart" i]',
  '[id*="minicart" i]',
  '[class*="cookie-banner" i]',
  '[class*="cookie-consent" i]',
  '[class*="cookie-notice" i]',
  '[class*="cookieconsent" i]',
  '[id*="cookie-banner" i]',
  '[id*="cookie-consent" i]',
  '[id*="cookie-notice" i]',
  '[id*="cookieconsent" i]',
  '[id*="cookiebot" i]',
  '[id*="onetrust" i]',
  '[class*="cookies-popup" i]',
  '[class*="cookie-popup" i]',
  '[class*="cookie-law" i]:not(html):not(body)',
  '[id*="cookie-law" i]',
  // CookieYes, Complianz and Fides start the names of all their parts with
  // these ("sticky-" ends in one of them)
  ...['cky-', 'cmplz-', 'fides-'].flatMap((n) => [
    `[class^="${n}" i]:not(html):not(body)`,
    `[class*=" ${n}" i]:not(html):not(body)`,
  ]),
].join(',');

// Next to another number these would be read as this page's own: other
// products with their prices, and what something used to cost.
const NOT_THIS_PRICE = [
  '[class*="product-nav" i]:not(body):not(main)',
  '[class*="products-nav" i]:not(body):not(main)',
  '[class*="related-product" i]:not(body):not(main)',
  '.related.products',
  '.upsells',
  '.up-sells',
  '.cross-sells',
  'del',
  's',
  'strike',
  '[class*="compare-at" i]',
  '[class*="compare_at" i]',
  '[class*="was-price" i]',
  '[class*="star-rating" i]',
].join(',');

// Words on buttons and stars, which say nothing about the business either
const SCREEN_WORDS =
  /^([^\p{L}\p{N}]*|(- |## )?(add to (basket|cart|bag)|(my )?(basket|cart|bag|account)|(log|sign) ?(in|up|out)|no account yet|create an account|(find out|read|learn) more( here)?|size guide|choose your size|in this article|posted by|rated [\d.]+ out of 5|[£$€]?0(\.00)?|quick (view|add|shop)|filter( and sort| by)?|sort by|clear all|(show|view|see|load|read) (more|less|all)|shop now|continue shopping|skip to (main )?content|(back|scroll) to top|in stock|share|menu|search|close|next|previous|choosing a selection results in a full page refresh|press the space key then arrow keys to make a selection|opens in a new (window|tab)|(protected by )?recaptcha|recaptcha requires verification|powered by (shopify|squarespace|wix))[^\p{L}\p{N}]*)$/iu;
// A whole sentence that a page says twice is there for two screen sizes
const TWICE_CHARS = 40;

// A customer's words with their name after them: “Lovely job” – Sam B.
const SIGNED_QUOTE = /^[“"].+[”"]\s*[–—-]\s*\S.{0,40}$/;
// What a shop's template leaves behind when it breaks
const TEMPLATE_ERROR = /^liquid error\b/i;
const COPYRIGHT = /^(copyright\b|©|all rights reserved)/i;
// Buttons to share a page, which say nothing about the business
const SHARE_LINK = /\/(sharer|share|intent|pin\/create|sharearticle|share-offsite)\b|^mailto:\?/i;

export interface CleanOptions {
  // only what the business says about itself: no reviews, comments, author
  // details, forms or share buttons
  ownWordsOnly?: boolean;
}

export interface CleanedPage {
  title: string;
  text: string;
  links: string[];
  truncated: boolean;
  removedInstructions: number;
  // what the page says about itself: an article, and the day it was published
  // (YYYY-MM-DD)
  article: boolean;
  publishedOn?: string;
  // the same site for other countries or in other languages
  versions: string[];
  // the country a shop put this page together for, when it says so, and its
  // own currency when the prices are in it
  country?: string;
  currency?: string;
}

const tidy = (s: string) =>
  s
    .replace(/[​-‍﻿­]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// Cloudflare's "email address obfuscation" (on by default for many small
// business sites) hides addresses as hex: the first byte is a key that every
// other byte is XORed with. Returns '' if it does not decode to an address.
export const decodeCfEmail = (hex: string) => {
  if (!/^(?:[0-9a-f]{2}){2,}$/i.test(hex || '')) return '';
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) {
    out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out) ? out : '';
};

// Links aren't always encoded as they should be: "mailto:50%off@bakery.example"
const decoded = (link: string) => {
  try {
    return decodeURIComponent(link);
  } catch {
    return link;
  }
};

// Shopify shops say which country's prices they are showing.
const SHOP_COUNTRY = /\bShopify\.country\s*=\s*"([A-Z]{2})"/;
const SHOP_CURRENCY = /\bShopify\.currency\s*=\s*\{"active":"([A-Z]{3})","rate":"1(?:\.0+)?"\}/;

const CF_EMAIL_LINK = /\/cdn-cgi\/l\/email-protection#([0-9a-f]+)$/i;

// A believable day from a page's own metadata, as YYYY-MM-DD.
export const pageDate = (raw: unknown, now = new Date()): string | undefined => {
  const at = typeof raw === 'string' ? raw.trim().slice(0, 10) : '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T00:00:00Z`) : null;
  // the last check is for days that don't exist, such as 31 February
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== at) return undefined;
  if (at < '1995-01-01' || day.getTime() > now.getTime() + 24 * 60 * 60 * 1000) return undefined;
  return at;
};

// Taking an element out of a long page means counting everything before it, so
// thousands of them take minutes. Emptied, it says just as little.
const emptied = (el: Element) => {
  el.textContent = '';
  el.getAttributeNames().forEach((name) => el.removeAttribute(name));
};

const ARTICLE_TYPE = /(^|\W)(blogposting|newsarticle|article)$/i;

// Styles are thrown away anyway, and a page with thousands of them takes
// minutes to parse. "<style>" inside a script, a comment or a title isn't one.
// Goes through the page once, with nothing that could run away.
const withoutStyles = (html: string) => {
  const opens = /<(style|script|title|textarea)(?=[\s>])|<!--/gi;
  let out = '';
  let kept = 0;
  for (let open = opens.exec(html); open; open = opens.exec(html)) {
    const closes = open[1] ? new RegExp(`</${open[1]}\\s{0,20}>`, 'gi') : /-->/g;
    closes.lastIndex = open.index;
    if (!closes.exec(html)) break;
    if (open[1]?.toLowerCase() === 'style') {
      out += html.slice(kept, open.index);
      kept = closes.lastIndex;
    }
    opens.lastIndex = closes.lastIndex;
  }
  return out + html.slice(kept);
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
export const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const WRITTEN_DAY = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH},?\\s+(\\d{4})\\b|\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i');
const DAY_LINES = 25;
const DAY_LINE_CHARS = 60;

// The day a post shows its readers ("12 October 2026", "October 12, 2026"),
// for pages that don't say it any other way: a short line near the top. Days
// written only in numbers can be read two ways, so they are left alone.
export const writtenDay = (text: string, now = new Date()) => {
  for (const line of text.split('\n').slice(0, DAY_LINES)) {
    const m = line.length <= DAY_LINE_CHARS ? line.match(WRITTEN_DAY) : null;
    if (!m) continue;
    const [day, month, year] = m[1] ? [m[1], m[2], m[3]] : [m[5], m[4], m[6]];
    const at = `${year}-${String(monthNumber(month)).padStart(2, '0')}-${day.padStart(2, '0')}`;
    if (pageDate(at, now)) return at;
  }
  return undefined;
};

// Whether a page calls itself an article, and when it was published: from its
// structured data (JSON-LD) or its Open Graph tags. Many site builders call
// every page an "article" in Open Graph, so there it needs its day too.
const articleDetails = (doc: Document) => {
  const nodes: Record<string, unknown>[] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    try {
      const parsed = JSON.parse(el.textContent || '');
      for (const top of Array.isArray(parsed) ? parsed : [parsed]) {
        for (const node of Array.isArray(top?.['@graph']) ? top['@graph'] : [top]) {
          if (node && typeof node === 'object') nodes.push(node);
        }
      }
    } catch {
      // ignore broken structured data
    }
  });
  const is = (n: Record<string, unknown>, type: RegExp) => [n['@type']].flat().some((t) => typeof t === 'string' && type.test(t));
  const dated = (which: (n: Record<string, unknown>) => boolean) => nodes.find((n) => pageDate(n.datePublished) && which(n));
  const posting = nodes.find((n) => is(n, ARTICLE_TYPE));
  const meta = (name: string) => doc.querySelector(`meta[property="${name}"]`)?.getAttribute('content');
  const published = pageDate(meta('article:published_time'));
  return {
    article: !!posting || (!!published && meta('og:type')?.trim().toLowerCase() === 'article'),
    publishedOn:
      pageDate(posting?.datePublished) ||
      published ||
      pageDate(dated((n) => is(n, /Page$/))?.datePublished) ||
      pageDate(doc.querySelector('article time[datetime]')?.getAttribute('datetime')) ||
      // a recipe, say, but not what somebody else wrote about it
      pageDate(dated((n) => !is(n, /Review|Comment|Rating$/))?.datePublished),
  };
};

export const cleanHtml = (html: string, pageUrl: string, options: CleanOptions = {}): CleanedPage => {
  // a console of its own, so a page's broken styles don't end up in our logs
  const dom = new JSDOM(options.ownWordsOnly ? withoutStyles(html) : html, { url: pageUrl, virtualConsole: new VirtualConsole() });
  const doc = dom.window.document;
  const details = articleDetails(doc);

  // links first: menus are removed below, but they point to the pages we want
  const addresses = (els: Iterable<Element>, most: number) => {
    const found: string[] = [];
    for (const el of els) {
      if (found.length >= most) break;
      try {
        const address = new URL(el.getAttribute('href')!, pageUrl).toString();
        if (address.length <= MAX_ADDRESS_CHARS) found.push(address);
      } catch {
        // ignore broken links
      }
    }
    return found;
  };
  const links = addresses(doc.querySelectorAll('a[href]'), MAX_LINKS);
  const alternates = [...doc.querySelectorAll('link[rel="alternate"][hreflang][href]')];
  const inLanguage = (language: string) =>
    addresses(alternates.filter((el) => el.getAttribute('hreflang')!.trim().toLowerCase() === language), MAX_VERSIONS);
  // the version for the UK is the one we want, or else the one that is just in
  // English
  const ours = [inLanguage('en-gb'), inLanguage('en')].find((v) => v.length) || [];
  const bare = (address: string) => address.replace(/\/$/, '');
  const versions = addresses(alternates, MAX_VERSIONS + ours.length)
    .filter((v) => !ours.some((o) => bare(o) === bare(v)))
    .slice(0, MAX_VERSIONS);

  let title = tidy(doc.title || '').slice(0, MAX_TITLE_CHARS);
  const description = tidy(
    doc.querySelector('meta[name="description"]')?.getAttribute('content') || ''
  );

  if (options.ownWordsOnly) {
    // a question that opens its answer is a button, and the answer is hidden
    // until someone presses it
    doc.querySelectorAll('button[aria-controls]').forEach((el) => {
      if (!/\?$/.test(tidy(el.textContent || ''))) return;
      const answer = doc.getElementById(el.getAttribute('aria-controls')!);
      ['hidden', 'aria-hidden', 'style'].forEach((name) => answer?.removeAttribute(name));
      const question = doc.createElement('p');
      question.textContent = el.textContent;
      el.replaceWith(question);
    });
    // shops on WooCommerce hide the price people see from screen readers, and
    // say it to them in other words, which go too
    doc.querySelectorAll('[class*="price" i] [aria-hidden="true"]').forEach((el) => el.removeAttribute('aria-hidden'));
    // a picture that links to a product often has its name for screen readers
    // only, and without it a list of prices says nothing
    doc.querySelectorAll('a[href]').forEach((a) => {
      const [name, another] = [...a.querySelectorAll('.visually-hidden, .sr-only')];
      if (name && !another && tidy(a.textContent || '') === tidy(name.textContent || '')) name.removeAttribute('class');
    });
  }
  const drop = options.ownWordsOnly ? emptied : (el: Element) => el.remove();
  doc.querySelectorAll(STRIP).forEach(drop);
  if (options.ownWordsOnly) {
    doc.querySelectorAll(NOT_ITS_OWN_WORDS).forEach(drop);
    doc.querySelectorAll('blockquote').forEach((el) => drop(el.closest('figure') || el));
    doc.querySelectorAll(SLIDES_IN).forEach((el) => {
      // some sites put the whole page in one
      if (!el.querySelector(THE_PAGE)) drop(el);
    });
    doc.querySelectorAll(NOT_THIS_PRICE).forEach(drop);
    // "Shipping" and "Returns" next to each other on the screen, not one word,
    // but "£19" and ".99" are one price. The space goes inside: between them, it
    // takes ages on a long page
    doc.querySelectorAll('a, span, strong, b, em').forEach((el) => {
      const next = el.nextSibling;
      const [here, after] = [el.textContent || '', (next?.nodeType === 1 && next.textContent) || ''];
      if (here.length > 1 && after.length > 1 && !(/\d$/.test(here) && /^[.,]\d/.test(after))) el.append(' ');
    });
    doc.querySelectorAll('form').forEach((el) => {
      if (!el.querySelector(THE_PAGE)) drop(el);
    });
    doc.querySelectorAll('a[href]').forEach((el) => {
      if (SHARE_LINK.test(el.getAttribute('href') || '')) drop(el);
    });
  }
  doc.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style') || '';
    if (HIDDEN_STYLE.test(style) || (SEE_THROUGH.test(style) && CLOSED_POP_UP.test(style) && !el.querySelector(THE_PAGE))) drop(el);
  });

  doc.querySelectorAll('[data-cfemail]').forEach((el) => {
    const email = decodeCfEmail(el.getAttribute('data-cfemail') || '');
    if (email) el.textContent = email;
  });

  // contact details and social profiles often live only in the link target
  doc.querySelectorAll('a[href]').forEach((a) => {
    const cf = (a.getAttribute('href') || '').match(CF_EMAIL_LINK);
    const cfEmail = cf ? decodeCfEmail(cf[1]) : '';
    const href = cfEmail ? `mailto:${cfEmail}` : a.getAttribute('href') || '';
    const text = tidy(a.textContent || '');
    let extra = '';
    if (/^mailto:/i.test(href)) {
      extra = decoded(href.replace(/^mailto:/i, '').split('?')[0]);
    } else if (/^tel:/i.test(href)) {
      extra = decoded(href.replace(/^tel:/i, ''));
    } else {
      try {
        const u = new URL(href, pageUrl);
        if (SOCIAL_HOSTS.test(u.hostname)) extra = u.toString();
      } catch {
        // ignore
      }
    }
    if (extra && !text.includes(extra)) {
      a.textContent = text ? `${text} (${extra})` : extra;
    }
  });

  const body = doc.body;
  if (body) {
    body.querySelectorAll('*').forEach((el) => {
      if (!BLOCKS.has(el.tagName)) return;
      const prefix = /^H[1-6]$/.test(el.tagName)
        ? '\n## '
        : el.tagName === 'LI'
        ? '\n- '
        : '\n';
      el.insertBefore(doc.createTextNode(prefix), el.firstChild);
      el.appendChild(doc.createTextNode('\n'));
    });
  }

  let removedInstructions = 0;
  if (looksLikeInstruction(title)) {
    title = '';
    removedInstructions++;
  }
  const lines: string[] = [];
  const said = new Set<string>();
  const raw = [
    ...(description ? [`Page description: ${description}`] : []),
    ...(body?.textContent || '').split('\n'),
  ];
  for (const rawLine of raw) {
    const line = tidy(rawLine)
      .replace(/^(##|-)\s*$/, '')
      .replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›'));
    if (!line) continue;
    if (options.ownWordsOnly) {
      if (SIGNED_QUOTE.test(line) || TEMPLATE_ERROR.test(line) || COPYRIGHT.test(line) || SCREEN_WORDS.test(line)) continue;
      if (line.length >= TWICE_CHARS && said.has(line)) continue;
      said.add(line);
    }
    if (looksLikeInstruction(line)) {
      removedInstructions++;
      if (lines[lines.length - 1] !== REMOVED_INSTRUCTION) {
        lines.push(REMOVED_INSTRUCTION);
      }
      continue;
    }
    if (lines[lines.length - 1] === line) continue;
    lines.push(line);
  }

  let text = lines.join('\n');
  const truncated = text.length > MAX_PAGE_CHARS;
  if (truncated) {
    text = text.slice(0, MAX_PAGE_CHARS);
  }
  dom.window.close();

  return { title, text, links, truncated, removedInstructions, versions, country: html.match(SHOP_COUNTRY)?.[1], currency: html.match(SHOP_CURRENCY)?.[1], ...details };
};
