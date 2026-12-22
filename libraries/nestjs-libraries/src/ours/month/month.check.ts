// OURS: the checks our own code makes on a hands-off month, whoever wrote it.
// The rules that keep a post honest and postable are the weekly captions' own
// (groundCaptions); breaking one is "hard": the post is fixed or left out.
// The rest look across the whole month for what makes a page dull or gives
// away a machine: they are sent back to the editor, never used to drop a post.
// This file has no server imports, because the Managed Agents version runs it
// inside its own sandbox (makers/managed.month.maker.ts).
import {
  platformRulesProblem,
  unsupportedDetails,
  withoutCitedDates,
} from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { SEASONAL_FIELD } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  drawingsNamed,
  ART_COLOURS,
  cardsOf,
  dateOfDay,
  Month,
  MonthCard,
  MONTH_DAYS,
  MONTH_FORMATS,
  MONTH_IDEAS,
  MONTH_KINDS,
  MONTH_SHAPES,
  MonthFact,
  MonthIdea,
  MonthPhoto,
  monthPlatform,
  MonthPlatform,
  PICTURE_KEY,
  pieceKey,
  platformsFor,
  VIDEO_KEY,
  videosFor,
} from '@gitroom/nestjs-libraries/ours/month/month.plan';

export interface MonthProblem {
  // the piece it is about ("i03:facebook"), or "month" for the whole month
  key: string;
  problem: string;
  // true when the piece can't go out like this
  hard: boolean;
}

export interface MonthRules {
  facts: MonthFact[];
  platforms: MonthPlatform[];
  photos?: MonthPhoto[];
  // the month's first Monday, YYYY-MM-DD
  from: string;
  ideas?: number;
}

const VIDEO_MIN_SECONDS = 8;
const VIDEO_MAX_SECONDS = 35;
// about three words a second is comfortable to read over a moving picture
const WORDS_A_SECOND = 3;
const PICTURE_WORDS_MAX = 60;
const POINTS_MAX = 5;
const POINT_LENGTH_MAX = 48;

// Wording people now recognise as written by a machine.
const MACHINE_WORDING: [RegExp, string][] = [
  [/—/, 'has an em dash'],
  [/\bwhether you(?:'|’)?re\b/i, 'says "whether you’re X or Y"'],
  [/\b(?:it|this|that)(?:'|’)?s not (?:just|only|about)\b/i, 'says "it’s not just X, it’s Y"'],
  [/\bisn(?:'|’)?t just\b/i, 'says "isn’t just"'],
  [/\b(?:elevate|unlock(?:ing)? (?:your|the (?:full|true|power|secrets?|potential))|unleash|nestled|look no further|game[- ]changer|seamless(?:ly)?|hassle[- ]free|say goodbye to|we(?:'|’)?ve got you covered|your one[- ]stop|take the stress out|bring(?:s|ing)? your .{1,30} to life)\b/i, 'uses a stock marketing phrase'],
  [/\b(?:did you know|let(?:'|’)?s be honest|let(?:'|’)?s face it|here(?:'|’)?s the thing|the best part\?|the result\?|ever wondered)\b/i, 'uses a stock opener'],
  [/\bwill thank you\b/i, 'says something "will thank you"'],
  [/\bin today(?:'|’)?s\b/i, 'says "in today’s…"'],
];

// Facts that say how to reach a business, and ones that say where and when it
// is there. Everything else is what it sells, does or is proud of.
const REACH_FIELDS = ['phone', 'email', 'address', 'socialLinks', 'website'];
const PLACE_FIELDS = ['businessName', 'location', 'serviceArea', 'openingHours', 'audience', SEASONAL_FIELD];

const cardText = (card: MonthCard) => [card.words, ...card.points].filter(Boolean).join('\n');

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) || [];

const sentences = (s: string) => s.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

const withoutTags = (s: string) => s.replace(/#\S+/g, '').trim();

const factsOf = (ids: string[], rules: MonthRules) =>
  rules.facts.filter((f) => ids.includes(f.id));

// Details no fact supports, in one piece of wording. A UK date's own name and
// day count only where the idea cites it.
const detailProblems = (text: string, idea: MonthIdea, extraIds: string[], rules: MonthRules) => {
  const cited = factsOf([...idea.factIds, ...extraIds], rules).filter((f) => f.field === SEASONAL_FIELD);
  return unsupportedDetails(
    withoutCitedDates(text, cited),
    rules.facts.filter((f) => f.field !== SEASONAL_FIELD)
  );
};

const pieceProblems = (idea: MonthIdea, rules: MonthRules): MonthProblem[] => {
  const problems: MonthProblem[] = [];
  const add = (part: string, problem: string, hard: boolean) =>
    problems.push({ key: pieceKey(idea, part), problem, hard });

  for (const post of idea.posts) {
    const info = monthPlatform(post.platform);
    const broken = !info
      ? 'bad platform'
      : !rules.platforms.includes(post.platform)
      ? 'platform not in this month'
      : info.videoOnly && idea.format !== 'video'
      ? 'this platform only takes videos'
      : info.needsPicture && idea.format === 'text'
      ? 'this platform needs a picture'
      : platformRulesProblem(info, post.text);
    if (broken) add(post.platform, broken, true);
    const details = detailProblems(post.text, idea, post.factIds, rules);
    if (details.length) add(post.platform, `not in the facts: ${details.join(', ')}`, true);
    for (const [pattern, what] of MACHINE_WORDING) {
      if (pattern.test(post.text)) add(post.platform, what, false);
    }
  }

  // a UK date is looked forward to, or marked on the day, never afterwards
  const goesOut = dateOfDay(rules.from, idea.day);
  for (const post of idea.posts) {
    const past = factsOf([...idea.factIds, ...post.factIds], rules).find((f) => f.date && f.date < goesOut);
    if (past) add(post.platform, `goes out after ${past.label}`, true);
    const over = factsOf([...idea.factIds, ...post.factIds], rules).find((f) => f.trueUntil && f.trueUntil < goesOut);
    if (over) add(post.platform, `goes out after ${over.trueUntil}, the last day this is true: ${over.value}`, true);
  }

  const cardProblems = (part: string, cards: MonthCard[]) => {
    const details = detailProblems(cards.map(cardText).join('\n'), idea, [], rules);
    if (details.length) add(part, `not in the facts: ${details.join(', ')}`, true);
    if (cards.some((c) => c.points.length > POINTS_MAX || c.points.some((p) => p.length > POINT_LENGTH_MAX))) {
      add(part, `a list on a card has at most ${POINTS_MAX} lines of ${POINT_LENGTH_MAX} characters`, true);
    }
  };

  if (idea.picture) {
    cardProblems(PICTURE_KEY, [idea.picture]);
    if (idea.picture.words.length > PICTURE_WORDS_MAX) {
      add(PICTURE_KEY, `the words on the picture are over ${PICTURE_WORDS_MAX} characters`, true);
    }
  }

  if (idea.format === 'video') {
    const seconds = idea.scenes.reduce((sum, s) => sum + s.seconds, 0);
    if (idea.scenes.length < 3 || seconds < VIDEO_MIN_SECONDS || seconds > VIDEO_MAX_SECONDS) {
      add(VIDEO_KEY, `needs at least 3 scenes and ${VIDEO_MIN_SECONDS} to ${VIDEO_MAX_SECONDS} seconds in all (it has ${idea.scenes.length} and ${seconds})`, true);
    }
    if (idea.scenes.length < 4 || idea.scenes.length > 7 || seconds < 12 || seconds > 25) {
      add(VIDEO_KEY, `runs ${seconds} seconds in ${idea.scenes.length} scenes; 12 to 25 seconds in 4 to 7 scenes works best`, false);
    }
    cardProblems(VIDEO_KEY, idea.scenes);
    idea.scenes.forEach((s, i) => {
      const count = wordsOf(cardText(s)).length;
      if (count > Math.ceil(s.seconds * WORDS_A_SECOND)) {
        add(VIDEO_KEY, `scene ${i + 1} has ${count} words to read in ${s.seconds} seconds`, false);
      }
    });
  }
  return problems;
};

const shareOfWords = (a: string, b: string) => {
  const pairs = (s: string) => {
    const w = wordsOf(s);
    return new Set(w.slice(1).map((x, i) => `${w[i]} ${x}`));
  };
  const [x, y] = [pairs(a), pairs(b)];
  const both = [...x].filter((p) => y.has(p)).length;
  return both / Math.max(1, Math.min(x.size, y.size));
};

// The month read as a follower of one channel would, in date order.
const wholeMonthProblems = (month: Month, rules: MonthRules): MonthProblem[] => {
  const problems: MonthProblem[] = [];
  const add = (key: string, problem: string) => problems.push({ key, problem, hard: false });
  const ideas = [...month.ideas].sort((a, b) => a.day - b.day);

  const wanted = rules.ideas ?? MONTH_IDEAS;
  if (ideas.length < wanted) add('month', `has ${ideas.length} ideas, not ${wanted}`);
  const videos = ideas.filter((i) => i.format === 'video').length;
  if (videos < videosFor(rules.platforms)) add('month', `has ${videos} videos, not ${videosFor(rules.platforms)}`);

  const days = new Map<number, string>();
  for (const idea of ideas) {
    const other = days.get(idea.day);
    if (other) add('month', `${other} and ${idea.id} are on the same day (${dateOfDay(rules.from, idea.day)})`);
    days.set(idea.day, idea.id);
  }
  const gaps = ideas.slice(1).filter((idea, i) => idea.day - ideas[i].day > 4);
  for (const idea of gaps) add('month', `nothing goes out for more than three days before ${idea.id}`);

  for (const { key } of MONTH_SHAPES) {
    const by = ideas.filter((i) => i.shape === key);
    if (by.length > 4) add('month', `${by.length} ideas have the shape "${key}"`);
  }
  for (const [i, idea] of ideas.slice(1).entries()) {
    if (idea.shape === ideas[i].shape) add('month', `${ideas[i].id} and ${idea.id} follow each other with the same shape ("${idea.shape}")`);
  }

  // a month people enjoy still has to be about the business
  const used = new Set(ideas.flatMap((i) => [...i.factIds, ...i.posts.flatMap((p) => p.factIds)]));
  const points = rules.facts.filter((f) => ![...REACH_FIELDS, ...PLACE_FIELDS].includes(f.field));
  const about = ideas.filter((i) =>
    factsOf([...i.factIds, ...i.posts.flatMap((p) => p.factIds)], rules).some((f) => ![...REACH_FIELDS, SEASONAL_FIELD].includes(f.field))
  );
  if (about.length < wanted * 0.6) add('month', `only ${about.length} of ${ideas.length} ideas use a fact about the business`);
  const unused = points.filter((f) => !used.has(f.id));
  if (unused.length && points.length <= wanted) {
    add('month', `no post uses: ${unused.map((f) => `${f.id} ("${f.value}")`).join('; ')}`);
  }

  const uses = new Map<string, string[]>();
  for (const idea of ideas) {
    for (const f of factsOf(idea.factIds.slice(0, 1), rules)) uses.set(f.id, [...(uses.get(f.id) || []), idea.id]);
  }
  for (const [id, by] of uses) {
    if (by.length > 2) add('month', `${by.join(', ')} all lead with the same fact (${id})`);
  }

  for (const { id } of rules.photos || []) {
    const by = ideas.filter((idea) => cardsOf(idea).some((c) => c.photoId === id)).map((idea) => idea.id);
    if (by.length > 2) add('month', `${by.join(', ')} all use the same photo (${id})`);
  }

  for (const platform of rules.platforms) {
    const posts = ideas.flatMap((idea) =>
      idea.posts.filter((p) => p.platform === platform).map((p) => ({ key: pieceKey(idea, platform), text: p.text }))
    );
    const openings = new Map<string, string>();
    for (const post of posts) {
      const opening = wordsOf(post.text).slice(0, 2).join(' ');
      const earlier = openings.get(opening);
      if (earlier) add(post.key, `opens with the same words as ${earlier} ("${opening}")`);
      else openings.set(opening, post.key);
    }
    posts.forEach((post, i) => {
      const copy = posts.slice(0, i).find((p) => shareOfWords(p.text, post.text) > 0.4);
      if (copy) add(post.key, `says much the same as ${copy.key}`);
    });
    const asks = posts.filter((p) => /\?\s*(?:#\S+\s*)*$/.test(p.text));
    if (posts.length >= 6 && asks.length > posts.length / 4) {
      add('month', `${asks.length} of ${posts.length} posts on ${platform} end with a question`);
    }
    const alone = posts.filter((p) => /^[^\n]{1,90}\n\s*\n/.test(withoutTags(p.text)));
    if (posts.length >= 6 && alone.length > posts.length / 3) {
      add('month', `${alone.length} of ${posts.length} posts on ${platform} open with a line on its own and then a gap`);
    }
    const endings = new Map<string, number>();
    for (const post of posts) {
      const ending = wordsOf(sentences(withoutTags(post.text)).slice(1).pop() || '').slice(0, 2).join(' ');
      if (ending) endings.set(ending, (endings.get(ending) || 0) + 1);
    }
    for (const [ending, count] of endings) {
      if (count > 2) add('month', `${count} of ${posts.length} posts on ${platform} finish with a sentence that starts "${ending}"`);
    }
    const noes = posts.filter((p) => /\b(?:no|not|nothing|nobody|never|none|without|\w+n['’]t|cannot)\b/i.test(sentences(p.text)[0]));
    if (posts.length >= 6 && noes.length > posts.length / 4) {
      add('month', `${noes.length} of ${posts.length} posts on ${platform} start by saying what isn’t so`);
    }
    const reach = rules.facts.filter((f) => REACH_FIELDS.includes(f.field));
    const told = posts.filter((p) => reach.some((f) => p.text.includes(f.value.split(',')[0])));
    if (posts.length >= 10 && reach.length && told.length < 3) {
      add('month', `${told.length} of ${posts.length} posts on ${platform} say how to get in touch or where to come`);
    }
    const prices = posts.filter((p) => /[£€$]\s?\d/.test(p.text));
    if (posts.length >= 6 && prices.length > posts.length / 4) {
      add('month', `${prices.length} of ${posts.length} posts on ${platform} give a price`);
    }
  }

  for (const idea of ideas) {
    const without = platformsFor(idea.format, rules.platforms).filter((p) => !idea.posts.some((x) => x.platform === p));
    if (without.length) add('month', `${idea.id} has no post for ${without.join(' or ')}`);
    const words = wordsOf(idea.picture?.words || '').join(' ');
    for (const post of idea.posts) {
      if (words && wordsOf(post.text.split('\n')[0]).join(' ').startsWith(words)) add(pieceKey(idea, post.platform), 'starts with the words that are on its picture');
    }
    idea.posts.forEach((post, i) => {
      const twin = idea.posts.slice(0, i).find((p) => shareOfWords(p.text, post.text) > 0.6);
      if (twin) add(pieceKey(idea, post.platform), `is nearly a copy of its ${twin.platform} version`);
    });
  }
  return problems;
};

export const monthProblems = (month: Month, rules: MonthRules): MonthProblem[] => [
  ...month.ideas.flatMap((idea) => pieceProblems(idea, rules)),
  ...wholeMonthProblems(month, rules),
];

// Pieces that still break a hard rule are taken out: a post on its own, a
// picture's words (its drawing or photo stays), or a whole video idea, because
// its posts lean on it.
export const withoutPieces = (month: Month, keys: Set<string>): Month => ({
  ...month,
  ideas: month.ideas
    .filter((idea) => !keys.has(pieceKey(idea, VIDEO_KEY)))
    .map((idea) => ({
      ...idea,
      picture: idea.picture && keys.has(pieceKey(idea, PICTURE_KEY)) ? { ...idea.picture, words: '', points: [] } : idea.picture,
      posts: idea.posts.filter((p) => !keys.has(pieceKey(idea, p.platform))),
    }))
    .filter((idea) => idea.posts.length),
});

const ART_TAGS = ['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'];
const ART_NUMBERS = [
  'd', 'points', 'transform', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity',
];
const ART_WORDS: Record<string, string[]> = {
  'stroke-linecap': ['round', 'butt', 'square'],
  'stroke-linejoin': ['round', 'miter', 'bevel'],
};
const ART_MAX_LENGTH = 12_000;

// The drawing, rebuilt from the shapes, numbers and colour names we know.
// Everything else in it is left behind: no text, images, links or styles.
export const artShapes = (raw: string, colours: Record<string, string>) => {
  const open: string[] = [];
  let body = '';
  for (const [, close, tag, attributes, self] of raw
    .slice(0, ART_MAX_LENGTH)
    .matchAll(/<(\/?)([a-z]+)((?:\s+[a-z0-9-]+\s*=\s*"[^"<>]*")*)\s*(\/?)>/gi)) {
    if (!ART_TAGS.includes(tag)) continue;
    if (close) {
      if (open[open.length - 1] === tag) body += `</${open.pop()}>`;
      continue;
    }
    const kept = [...attributes.matchAll(/([a-z0-9-]+)\s*=\s*"([^"]*)"/gi)].flatMap(([, name, value]) => {
      if (name === 'fill' || name === 'stroke') {
        const colour = value === 'none' ? 'none' : colours[value];
        return colour ? [`${name}="${colour}"`] : [];
      }
      if (ART_NUMBERS.includes(name)) return /^[-+.,\d\sa-z()]*$/i.test(value) ? [`${name}="${value}"`] : [];
      return ART_WORDS[name]?.includes(value) ? [`${name}="${value}"`] : [];
    });
    const isShape = tag !== 'g';
    body += `<${tag} ${kept.join(' ')}${isShape || self ? '/' : ''}>`;
    if (!isShape && !self) open.push(tag);
  }
  while (open.length) body += `</${open.pop()}>`;
  return /<(?!g)[a-z]/.test(body) ? body : null;
};

const ANY_COLOUR = Object.fromEntries(ART_COLOURS.map((name) => [name, '#000000']));

// The drawings a month names on its cards but doesn't have, or has with
// nothing in them we can draw. Their cards fall back to words alone.
export const undrawn = (month: Month) =>
  drawingsNamed(month).filter((shows) => !month.drawings.some((d) => d.shows === shows && artShapes(d.svg, ANY_COLOUR)));

const text = (value: unknown, max = 5000) => String(value ?? '').trim().slice(0, max);
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

// Whatever a maker returned, in our own shape: unknown kinds, formats, facts
// and days outside the month are put right or left out, never trusted.
export const readMonth = (raw: any, rules: MonthRules): Month => {
  const known = new Set(rules.facts.map((f) => f.id));
  const ids = (value: unknown) => [...new Set(list(value).map(String).filter((id) => known.has(id)))];
  const photos = new Set((rules.photos || []).map((p) => p.id));
  const card = (c: any): MonthCard => ({
    words: text(c?.words, 200),
    points: list(c?.points).map((p) => text(p, 200)).filter(Boolean),
    ordered: c?.ordered === true,
    art: text(c?.art, 200),
    photoId: photos.has(String(c?.photoId)) ? String(c.photoId) : '',
  });
  const ideas = list(raw?.ideas)
    .filter((i) => Number.isInteger(i?.day) && i.day >= 0 && i.day < MONTH_DAYS)
    .sort((a, b) => a.day - b.day)
    .map((i, n): MonthIdea => {
      const format = MONTH_FORMATS.find((f) => f === i.format) || 'text';
      const allowed = platformsFor(format, rules.platforms);
      return {
        id: text(i.id, 20) || `i${String(n + 1).padStart(2, '0')}`,
        day: i.day,
        kind: MONTH_KINDS.find((k) => k.key === i.kind)?.key || 'useful',
        shape: MONTH_SHAPES.find((s) => s.key === i.shape)?.key || 'plain',
        title: text(i.title, 120),
        angle: text(i.angle, 600),
        format,
        factIds: ids(i.factIds),
        advice: text(i.advice, 600),
        photoWish: text(i.photoWish, 200),
        picture: format === 'picture' ? card(i.picture) : null,
        scenes:
          format === 'video'
            ? list(i.scenes).map((s) => ({ ...card(s), seconds: Math.max(1, Math.round(Number(s?.seconds) || 0)) }))
            : [],
        posts: allowed.flatMap((platform) => {
          const post = list(i.posts).find((p) => p?.platform === platform && text(p?.text));
          return post ? [{ platform, text: text(post.text), factIds: ids(post.factIds) }] : [];
        }),
      };
    });
  return {
    voice: list(raw?.voice).map((v) => text(v, 200)).filter(Boolean).slice(0, 8),
    ideas,
    drawings: list(raw?.drawings)
      .map((d) => ({ shows: text(d?.shows, 200), svg: text(d?.svg, 20_000) }))
      .filter((d) => d.shows && d.svg),
    questions: list(raw?.questions).map((q) => text(q, 200)).filter(Boolean).slice(0, 3),
  };
};
