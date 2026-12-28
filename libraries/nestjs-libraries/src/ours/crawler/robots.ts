// OURS: a small robots.txt reader. Follows the group for our user agent, or
// "*" when there is none, and picks the longest matching Allow/Disallow rule.
// Also passes on the sitemaps it lists and any pause it asks for between
// pages, for reading a whole site (business learning).

interface Rule {
  allow: boolean;
  path: string;
}

// Does a robots.txt path pattern match the start of this path? "*" is any
// run of characters, a final "$" anchors the end. A site's robots.txt is
// untrusted, so patterns are matched without regular expressions, in time
// proportional to pattern length times path length.
export const robotsPathMatches = (pattern: string, path: string) => {
  const anchored = pattern.endsWith('$');
  const p = anchored ? pattern.slice(0, -1) : pattern;
  let i = 0;
  let j = 0;
  let star = -1;
  let resume = 0;
  while (j < path.length) {
    if (i === p.length && !anchored) return true;
    if (i < p.length && p[i] === '*') {
      star = i++;
      resume = j;
    } else if (i < p.length && p[i] === path[j]) {
      i++;
      j++;
    } else if (star >= 0) {
      i = star + 1;
      j = ++resume;
    } else {
      return false;
    }
  }
  while (i < p.length && p[i] === '*') i++;
  return i === p.length;
};

// Google reads no more than this of a robots.txt either
// (https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt)
const MAX_ROBOTS_CHARS = 500_000;

export const parseRobots = (body: string, userAgent: string) => {
  const groups: { agents: string[]; rules: Rule[]; crawlDelay?: number }[] = [];
  const sitemaps: string[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;

  for (const rawLine of (body || '').slice(0, MAX_ROBOTS_CHARS).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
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
    if (field === 'sitemap' && value) sitemaps.push(value);
    if (!current) continue;
    if (field === 'crawl-delay') {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) current.crawlDelay = seconds;
    }
    if (field === 'allow' || field === 'disallow') {
      // an empty Disallow means "allow everything"
      if (value) current.rules.push({ allow: field === 'allow', path: value });
    }
  }

  const ua = userAgent.toLowerCase();
  const mine = groups.filter((g) =>
    g.agents.some((a) => a !== '*' && ua.includes(a))
  );
  const followed = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = followed.flatMap((g) => g.rules);

  return {
    sitemaps,
    // seconds, 0 when it asks for none
    crawlDelay: Math.max(0, ...followed.map((g) => g.crawlDelay || 0)),
    isAllowed(pathWithQuery: string) {
      let best: Rule | null = null;
      for (const rule of rules) {
        if (!robotsPathMatches(rule.path, pathWithQuery)) continue;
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
