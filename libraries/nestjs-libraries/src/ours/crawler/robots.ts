// OURS: a small robots.txt reader. Follows the group for our user agent, or
// "*" when there is none, and picks the longest matching Allow/Disallow rule.
// Also passes on the sitemaps it lists and any pause it asks for between
// pages, for reading a whole site (business learning).
import { MAX_ADDRESS_CHARS } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';

interface Rule {
  allow: boolean;
  path: string;
}

// Does a robots.txt path pattern match the start of this path? "*" is any
// run of characters, a final "$" anchors the end. A site's robots.txt is
// untrusted, so patterns are matched without regular expressions, one part
// between two "*" after the other.
export const robotsPathMatches = (pattern: string, path: string) => {
  const anchored = pattern.endsWith('$');
  const [start, ...parts] = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(start)) return false;
  if (!parts.length) return !anchored || path === start;
  const end = anchored ? parts.pop()! : '';
  let at = start.length;
  for (const part of parts) {
    const found = path.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  return path.length - at >= end.length && path.endsWith(end);
};

// "/café/", "/caf%C3%A9/" and "/caf%c3%a9/" are one path (RFC 9309, 2.2.2)
const inOneWay = (path: string) =>
  path
    .replace(/%[\da-f]{2}/gi, (hex) => {
      const char = String.fromCharCode(parseInt(hex.slice(1), 16));
      return /[\w.~-]/.test(char) ? char : hex.toUpperCase();
    })
    .replace(/[^\x00-\x7f]+/g, (letters) => Buffer.from(letters).toString('hex').toUpperCase().replace(/../g, '%$&'));

// Google reads no more than this of a robots.txt either
// (https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt)
const MAX_ROBOTS_CHARS = 500_000;
const MAX_SITEMAPS_NAMED = 200;
// Each address is held against every rule
const MAX_RULES = 5000;

export const parseRobots = (body: string, userAgent: string) => {
  const groups: { agents: string[]; rules: Rule[]; crawlDelay?: number }[] = [];
  const sitemaps: string[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;

  for (const rawLine of (body || '').slice(0, MAX_ROBOTS_CHARS).split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    // a Sitemap line belongs to the whole file, not to one group
    if (field === 'sitemap' && value && sitemaps.length < MAX_SITEMAPS_NAMED) sitemaps.push(value);
    if (!current) continue;
    if (field === 'crawl-delay') {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) current.crawlDelay = seconds;
    }
    if (field === 'allow' || field === 'disallow') {
      // an empty Disallow means "allow everything"
      if (value) current.rules.push({ allow: field === 'allow', path: inOneWay(value.slice(0, MAX_ADDRESS_CHARS)) });
    }
  }

  // "KanosenaBot/1.0 (+https://...)" goes by its first word
  const nameIn = (agent: string) => agent.toLowerCase().split(/[/\s]/)[0];
  const mine = groups.filter((g) => g.agents.some((a) => nameIn(a) === nameIn(userAgent)));
  const followed = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = followed.flatMap((g) => g.rules);
  // too many to go through: then nothing is read
  const tooMany = rules.length > MAX_RULES;

  return {
    sitemaps,
    // seconds, 0 when it asks for none
    crawlDelay: Math.max(0, ...followed.map((g) => g.crawlDelay || 0)),
    // an address as long as that is never read
    isAllowed(pathWithQuery: string) {
      if (tooMany || pathWithQuery.length > MAX_ADDRESS_CHARS) return false;
      const path = inOneWay(pathWithQuery);
      let best: Rule | null = null;
      for (const rule of rules) {
        if (!robotsPathMatches(rule.path, path)) continue;
        if (
          !best ||
          rule.path.length > best.path.length ||
          (rule.path.length === best.path.length && rule.allow)
        ) {
          best = rule;
        }
      }
      return best ? best.allow : true;
    },
  };
};

export type Robots = ReturnType<typeof parseRobots>;
