// OURS: a small robots.txt reader. Follows the group for our user agent, or
// "*" when there is none, and picks the longest matching Allow/Disallow rule.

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

export const parseRobots = (body: string, userAgent: string) => {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;

  for (const rawLine of (body || '').split(/\r?\n/)) {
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
    if (!current) continue;
    if (field === 'allow' || field === 'disallow') {
      // an empty Disallow means "allow everything"
      if (value) current.rules.push({ allow: field === 'allow', path: value });
    }
  }

  const ua = userAgent.toLowerCase();
  const mine = groups.filter((g) =>
    g.agents.some((a) => a !== '*' && ua.includes(a))
  );
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*')))
    .flatMap((g) => g.rules);

  return {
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
