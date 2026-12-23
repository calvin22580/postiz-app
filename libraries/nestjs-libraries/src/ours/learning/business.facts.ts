// OURS: business learning. The rules for facts about the business: what kinds
// we keep, which ones the owner has to say yes to one by one, and the "never
// invent facts" check. A fact read from a website survives only if its quote
// is really on the page it names and backs up every detail in it. It is still
// only a suggestion: posts use it once the owner has said yes.
import { createHash } from 'crypto';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { looksLikeInstruction, MONTH, monthNumber, pageDate } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { SitePage } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { unsupportedDetails } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { wordsOf } from '@gitroom/nestjs-libraries/ours/memory/brand.memory';
import { normaliseForMatch } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';

dayjs.extend(utc);
dayjs.extend(timezone);

// The day it is for the owner (YYYY-MM-DD).
export const today = (now: Date = new Date()) => dayjs(now).tz(captionTimezone()).format('YYYY-MM-DD');

// Contact details and opening hours are kept in the business profile only, so
// there is one place to change them.
export const FACT_CATEGORIES = [
  { key: 'message', hint: 'what the business stands for, promises or keeps coming back to' },
  { key: 'service', hint: 'a service it provides, with what is included' },
  { key: 'product', hint: 'a product or range it sells' },
  { key: 'price', hint: 'a price, exactly as stated, with what it covers' },
  { key: 'offer', hint: 'a discount, deal, free extra or special offer' },
  { key: 'customers', hint: 'who it is for' },
  { key: 'area', hint: 'where it works, delivers or is based' },
  { key: 'how-it-works', hint: 'how something is made, done, booked or ordered' },
  { key: 'history', hint: 'how it started and what has changed since' },
  { key: 'credentials', hint: 'a qualification, membership, insurance, award or rating' },
  { key: 'policy', hint: 'a rule customers should know, such as booking, returns or dogs welcome' },
  { key: 'event', hint: 'something happening on a date, or a regular session' },
  { key: 'news', hint: 'something new or changing now: new stock, a launch, a pre-order, a move, a closure with its dates' },
  { key: 'advice', hint: 'a useful tip or answer the business gives its readers' },
] as const;

export type FactCategory = (typeof FACT_CATEGORIES)[number]['key'];
export const FACT_CATEGORY_KEYS = FACT_CATEGORIES.map((c) => c.key) as FactCategory[];

export type FactSourceKind = 'website' | 'blog' | 'owner';
export type FactStatus = 'suggested' | 'confirmed' | 'turned-down' | 'replaced';

export const MAX_FACT_LENGTH = 240;
const MIN_FACT_LENGTH = 8;
const MIN_QUOTE = 8;
const MAX_QUOTE = 400;
export const MAX_FACTS = 80;
const MAX_PER_CATEGORY = 12;
// before the second look, which leaves out those that repeat each other
const MAX_TO_LOOK_OVER = 150;

// What a learner returns before the checks
export interface RawFact {
  category?: string;
  value?: string;
  url?: string;
  quote?: string;
  // the last day it is true, when the page says so
  until?: string;
  // it names or describes a particular person
  aboutPerson?: boolean;
}

export interface FoundFact {
  category: FactCategory;
  value: string;
  sourceKind: 'website' | 'blog';
  sourceUrl: string;
  quote: string;
  statedOn: string | null;
  trueUntil: string | null;
  // what another page says instead, when the two can't both be right. With an
  // id, it is what the owner said yes to before.
  otherValue: string | null;
  otherUrl: string | null;
  otherUntil: string | null;
  otherId: string | null;
  matchKey: string;
}

// The same words, however they are typed.
export const factKey = (value: string) =>
  createHash('sha256').update(normaliseForMatch(value).replace(/[.!\s]+$/, '')).digest('hex').slice(0, 40);

// Prices, offers, dates and credentials do the most harm when they are wrong,
// so the owner says yes to each on its own, never in one go with others. A
// claim counts whatever kind of fact it came as: the words posts are checked
// for ("free", "insured", "best"), and some more.
const CLAIM =
  /\b(?:half[ -]price|per ?cent|pounds|pence|buy one|registered|chartered|approved|guarantees|intolerances?|coeliacs?|digestion|digestive health|immune|vitamins?|remed(?:y|ies)|health benefits?|finance|apr|interest[ -]free)\b/i;
const makesClaim = (value: string) => CLAIM.test(value) || unsupportedDetails(value, []).some((d) => /[a-z]/i.test(d));
export const needsOwnYes = (f: { category: string; value: string; trueUntil?: string | null; otherValue?: string | null }) =>
  ['price', 'offer', 'event', 'news', 'credentials'].includes(f.category) || !!f.trueUntil || !!f.otherValue || makesClaim(f.value) || leavesOutVat(f);

// These go out of date, so an old post is no source for them.
const GOES_STALE: FactCategory[] = ['price', 'offer', 'event', 'news', 'policy'];
const STALE_MS = 365 * 24 * 60 * 60 * 1000;

// Nothing stays news. Without a last day of its own, it stops being used this
// long after the page was published, or after we read it.
const NEWS_DAYS = 60;

// "Closed for Christmas", "back in January", "not taking orders": a post
// written without it sends people to a shut door. "Back in stock" isn't that.
const SHUT = new RegExp(
  '\\b(?:clos(?:ed|es|ing|ure)|re-?opens?|re-?opening|away (?:until|till|from)|on holiday|offline|' +
    '(?:fully )?booked (?:up|solid)|fully booked|(?:diary|calendar|books?) (?:is|are) (?:now |currently )?full|' +
    'not (?:currently |now )?(?:taking|accepting) (?:(?:any|new|on|more|further) )*(?:orders|bookings|commissions|clients|customers|projects|work)|' +
    `back (?:on|in|from) (?:(?:the )?(?:\\d+(?:st|nd|rd|th)?|new year)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|${MONTH}))\\b`,
  'i'
);
export const isShut = (f: { category?: string; value?: string; trueUntil?: string | null }) =>
  (f.category === 'news' || !!f.trueUntil) && SHUT.test(String(f.value || ''));

// The last day a fact names: "on Thursday 11th February". When it leaves the
// year out, it is the one nearest to when the page was written or read. The
// day something starts ("from 5 January") isn't its last.
const YEAR = '(?:,?\\s+(\\d{4}))?\\b';
const STARTS = /\b(?:from|since|starting)\s+(?:on\s+)?(?:the\s+)?(?:[a-z]+day,?\s+)?(?:the\s+)?$/i;
const DAY_AND_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}${YEAR}|\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?${YEAR}`, 'gi');
const namedDay = (value: string, publishedOn: string | undefined, now: Date) => {
  const named = [...value.matchAll(DAY_AND_MONTH)]
    .filter((m) => !STARTS.test(value.slice(0, m.index)))
    .map((m) => (m[1] ? { day: m[1], month: m[2], year: m[3] } : { day: m[5], month: m[4], year: m[6] }))
    // "up to 6 may join"
    .filter((m) => m.month !== 'may');
  const from = dayjs(publishedOn || today(now));
  return named
    .flatMap(({ day, month, year }) =>
      (year ? [Number(year)] : [-1, 0, 1].map((n) => from.year() + n))
        .map((y) => dayjs(new Date(y, monthNumber(month) - 1, Number(day))))
        .filter((d) => d.isValid())
        .sort((a, b) => Math.abs(a.diff(from)) - Math.abs(b.diff(from)))
        .slice(0, 1)
    )
    .map((d) => d.format('YYYY-MM-DD'))
    .sort()
    .pop();
};
// A month, a year or "the new year" with no day: "back in January", "fully
// booked for 2027". It is true until that is over. "March House" isn't one.
const LOOSE = new RegExp(
  '(?:\\b(until|till?|to|(?:back|again|return(?:s|ing)?|(?:re-?)?open(?:s|ing)?) (?:in|from)|in|for|during|over|and) ' +
    '(?:the )?(?:(?:early|mid|late|(?:start|beginning|middle|end) of)[ -](?:the )?)?)?' +
    `\\b(?:(new year)|${MONTH}(?:,?\\s+(\\d{4}))?|(20\\d{2}))\\b`,
  'gi'
);
const looseEnd = (value: string, publishedOn: string | undefined, now: Date) => {
  const from = dayjs(publishedOn || today(now));
  return [...value.replace(DAY_AND_MONTH, ' ').matchAll(LOOSE)]
    .filter(([, link, newYear, month]) => newYear || (link && (!month || /^[A-Z]/.test(month))))
    .flatMap(([, link, , month, monthYear, onlyYear]) => {
      const ahead = !link || !/^(?:in|for|during|over|and)$/i.test(link);
      const endOf = (year: number) =>
        dayjs(new Date(year, month ? monthNumber(month) - 1 : onlyYear && !ahead ? 11 : 0, 1)).endOf('month');
      if (monthYear || onlyYear) return endOf(Number(monthYear || onlyYear));
      const next = endOf(from.year() + (endOf(from.year()).isBefore(from) ? 1 : 0));
      // A page still says "back in January" soon after it: that is over.
      // "Closed in November" may be about the last one, so it tells us nothing.
      const last = endOf(next.year() - 1);
      if (ahead) return !publishedOn && from.diff(last, 'month') < 3 ? last : next;
      return next.diff(from, 'month') < 6 ? next : [];
    })
    .map((d) => d.format('YYYY-MM-DD'))
    .sort()
    .pop();
};

// Whether its last day is one the business or its owner gave, and not ours: a
// post may only name the day in the first case. "Reopens on 4 January" can be
// true until the 3rd.
export const saysLastDay = (f: { value: string; quote: string | null; trueUntil: string | null }) =>
  !f.quote ||
  [...`${f.value} ${f.quote}`.matchAll(DAY_AND_MONTH)].some((m) =>
    [0, 1].some((n) => {
      const day = dayjs(f.trueUntil).add(n, 'day');
      return day.date() === Number(m[1] || m[5]) && day.month() === monthNumber(m[2] || m[4]) - 1;
    })
  );

// The last day of an event or of news, when the page gives none. An event is
// over after the day it names. So is news that the business is shut, when it
// says how long. Other news ends on that day only if it is still to come: "we
// moved on 3 December" stays news after it. What a post says is on, with no
// day, is as short-lived as news.
const endsBy = (category: string | undefined, value: string, page: SitePage | undefined, now: Date) => {
  if (category !== 'news' && category !== 'event') return undefined;
  const day = namedDay(value, page?.publishedOn, now);
  const passes = dayjs(page?.publishedOn || today(now)).add(NEWS_DAYS, 'day').format('YYYY-MM-DD');
  if (category === 'event') return day || (page?.kind === 'post' ? passes : undefined);
  if (isShut({ category, value })) {
    // the later of the two. A day in that same month says it better.
    const loose = looseEnd(value, page?.publishedOn, now);
    return loose && (!day || day.slice(0, 7) < loose.slice(0, 7)) ? loose : day || passes;
  }
  return day && day >= today(now) && day < passes ? day : passes;
};

const EMAIL_OR_PHONE = /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{8,}\d/i;
const TITLED_NAME = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Professor|Sir|Dame|Rev)\.?\s+[A-Z]/;

// "£1,350" and "£1350" are one price, and so are "£95" and "£95.00"
const NUMBER = /\d+(?:[.,]\d+)*/g;
const numbers = (s: string): string[] =>
  (s.match(NUMBER) || []).map((n) => n.replace(/,(?=\d{3}(?!\d))/g, '').replace(/\.0+$/, '')).sort();
const PRICE = /[£$€]\s?\d+(?:[.,]\d+)*/g;
const prices = (s: string) => numbers((s.match(PRICE) || []).join(' '));

// A price to the public is the whole of what they pay (CAP Code 3.18,
// https://www.asa.org.uk/advice-online/compulsory-costs-and-charges-vat.html),
// so "£120 + VAT" can't go in a post. "£120 + VAT (£144 including VAT)" can.
const WITHOUT_VAT =
  "(?:\\+|\\b(?:plus|before|without|net of|subject to|(?:not|do(?:es)?n['’]t) (?:includ(?:e|ing)|inclusive of)|ex(?:c|cl|cluding|clusive of|cludes?)?)\\b)\\.?[\\s-]*(?:(?:the|UK|\\d+%)\\s+)*VAT\\b|" +
  '\\bVAT (?:is |will be )?(?:extra|excluded|exclusive|not included|on top|added)\\b';
const LEAVES_OUT_VAT = new RegExp(WITHOUT_VAT, 'i');
const PRICES_LEAVE_OUT_VAT = new RegExp(`\\b(?:prices?|rates|fees|costs|charges)\\b[^.\\n\\d]{0,60}?(?:${WITHOUT_VAT})`, 'i');
const WITH_VAT = /(?<!\bnot |n['’]t )\b(?:inc(?:l(?:uding|usive of|udes?)?)?|with)\b\.?[\s-]*VAT\b|\bVAT (?:is )?included\b/i;
export const leavesOutVat = ({ value, quote }: { value: string; quote?: string | null }) =>
  !WITH_VAT.test(value) && ((/\d/.test(value) && LEAVES_OUT_VAT.test(value)) || (!!prices(value).length && LEAVES_OUT_VAT.test(quote || '')));

const inBoth = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

// Nearly the same fact in other words: most words in common, same numbers.
// Two kinds of fact have to be closer still. With a price in it, one says
// nothing the other doesn't: a repair and a service can both be "from £120".
export const similarFacts = (a: { category: string; value: string }, b: { category: string; value: string }) => {
  if (numbers(a.value).join(' ') !== numbers(b.value).join(' ')) return false;
  const wa = wordsOf(a.value);
  const wb = wordsOf(b.value);
  if (!wa.size || !wb.size) return false;
  const both = inBoth(wa, wb);
  const [few, many] = [wa.size, wb.size].sort((x, y) => x - y);
  if (prices(a.value).length && both < few) return false;
  return both / (a.category === b.category ? few : many) >= 0.8;
};

// Whether a line repeats something the owner told us isn't right: all of its
// numbers and most of its words. What it says besides that doesn't save it.
// With the same price in both the shorter one decides, because a profile says
// it in fewer words.
export const repeatsFact = (line: string, wrong: string) => {
  const [said, have] = [wrong, line].map((s) => wordsOf(s.replace(NUMBER, ' ')));
  if (!said.size) return false;
  if (!prices(wrong).length) {
    const inLine = numbers(line);
    return numbers(wrong).every((n) => inLine.includes(n)) && inBoth(said, have) / said.size >= 0.8;
  }
  const [few, many] = [prices(wrong), prices(line)].sort((a, b) => a.length - b.length);
  return !!few.length && few.every((n) => many.includes(n)) && inBoth(said, have) / Math.min(said.size, have.size) >= 0.75;
};

// Why a fact can't be suggested, or nothing when it can.
const problemWith = (raw: RawFact, page: SitePage | undefined, now: Date) => {
  const value = String(raw.value || '');
  const quote = normaliseForMatch(String(raw.quote || ''));
  if (!FACT_CATEGORY_KEYS.includes(raw.category as FactCategory)) return 'no such category';
  if (value.length < MIN_FACT_LENGTH || value.length > MAX_FACT_LENGTH) return 'length';
  if (!page) return 'no such page';
  if (quote.length < MIN_QUOTE || quote.length > MAX_QUOTE || !normaliseForMatch(page.text).includes(quote)) {
    return 'quote not on the page';
  }
  const details = unsupportedDetails(value, [{ value: String(raw.quote) }]);
  if (details.length) return `not in its quote: ${details.join(', ')}`;
  if (looksLikeInstruction(value) || looksLikeInstruction(String(raw.quote))) return 'reads like an instruction';
  if (raw.aboutPerson || TITLED_NAME.test(value) || EMAIL_OR_PHONE.test(value)) return 'about a person';
  if (raw.until && raw.until < today(now)) return 'over';
  if (
    page.kind === 'post' &&
    GOES_STALE.includes(raw.category as FactCategory) &&
    (!page.publishedOn || now.getTime() - Date.parse(page.publishedOn) > STALE_MS)
  ) {
    return 'too old to rely on';
  }
  return '';
};

// One fact from each page, then a second from each, and so on. The first few
// pages of a big website would otherwise use up all the room, and its news and
// tips come from the later ones. That the business is shut goes before it all,
// wherever it is said.
const inTurns = (found: RawFact[]) => {
  const taken = new Map<string, number>();
  return found
    .map((fact) => {
      const url = String(fact?.url || '');
      const turn = taken.get(url) || 0;
      taken.set(url, turn + 1);
      return { fact, turn, shut: isShut({ ...fact, trueUntil: fact?.until }) };
    })
    .sort((a, b) => Number(b.shut) - Number(a.shut) || a.turn - b.turn)
    .map(({ fact }) => fact);
};

export const groundFacts = (found: RawFact[], pages: SitePage[], now = new Date()) => {
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const facts: FoundFact[] = [];
  // much like one of those: they come last, so they don't use up the room
  const alike: FoundFact[] = [];
  // why, not the fact itself, so the checks can be tuned from logs
  const dropped: string[] = [];
  for (const f of inTurns(found)) {
    // a day it can't be right about is treated as none given
    const page = byUrl.get(String(f?.url || ''));
    const until = lastDay(f?.until, now) || endsBy(f?.category, String(f?.value || ''), page, now);
    const raw = { ...f, value: String(f?.value || '').replace(/\s+/g, ' ').trim(), until };
    const reason = problemWith(raw, page, now);
    const category = raw.category as FactCategory;
    if (reason) {
      dropped.push(reason);
      continue;
    }
    // the page says it once, for all of its prices
    if (prices(raw.value).length && !/\bVAT\b/i.test(raw.value) && PRICES_LEAVE_OUT_VAT.test(page!.text)) {
      raw.value = `${raw.value.replace(/\.$/, '')} (before VAT)`;
    }
    const matchKey = factKey(raw.value);
    if (facts.length >= MAX_TO_LOOK_OVER || [...facts, ...alike].some((k) => k.matchKey === matchKey)) {
      dropped.push('already have it, or enough');
      continue;
    }
    (facts.some((k) => similarFacts(k, { category, value: raw.value })) ? alike : facts).push({
      category,
      value: raw.value,
      sourceKind: page!.kind === 'post' ? 'blog' : 'website',
      sourceUrl: page!.url,
      quote: String(raw.quote).trim(),
      statedOn: page!.publishedOn || null,
      trueUntil: raw.until || null,
      otherValue: null,
      otherUrl: null,
      otherUntil: null,
      otherId: null,
      matchKey,
    });
  }
  return { facts: [...facts, ...alike].slice(0, MAX_TO_LOOK_OVER), dropped };
};

// As many as an owner will check, and not all of one kind.
export const enough = (facts: FoundFact[]) =>
  facts.reduce<FoundFact[]>(
    (all, f) =>
      all.length < MAX_FACTS && all.filter((k) => k.category === f.category).length < MAX_PER_CATEGORY ? [...all, f] : all,
    []
  );

// The same thing once, by its words alone: for when there is no second look.
export const eachOnce = (facts: FoundFact[]) => facts.filter((f, i) => !facts.slice(0, i).some((k) => similarFacts(k, f)));

// A second look at the facts, by their numbers in the list: the ones another
// fact makes unnecessary, and the ones whose quote doesn't show them.
export interface LookOver {
  repeats?: { fact?: number; keep?: number; disagree?: boolean }[];
  unproven?: number[];
}

// What the owner has said yes to, and is still true. It is numbered after the
// new facts, and always stays.
export type SettledFact = { id: string; category: string; value: string; trueUntil: string | null };

// The second look can only leave facts out. When two can't both be right, the
// one that stays carries what the other says, so that the owner is asked. It
// asks about one other at most: a third stays a fact of its own. What holds for
// a while, such as a January price, doesn't go against what always does. News
// does: only we gave it a last day.
const forAWhile = (f: { category: string; trueUntil: string | null }) => !!f.trueUntil && f.category !== 'news';
export const lookedOver = (facts: FoundFact[], { repeats = [], unproven = [] }: LookOver, settled: SettledFact[] = []) => {
  const all = [...facts, ...settled];
  const isNew = (n: number) => n <= facts.length;
  const stands = (n?: number): n is number => !!n && !!all[n - 1] && !(isNew(n) && unproven.includes(n));
  // of a new one and a settled one, the settled one is kept. Those go first.
  const pairs = repeats
    .flatMap(({ fact, keep, disagree }) =>
      stands(fact) && stands(keep) ? [isNew(fact) ? { fact, keep, disagree } : { fact: keep, keep: fact, disagree }] : []
    )
    .filter((p) => isNew(p.fact))
    .sort((a, b) => Number(isNew(a.keep)) - Number(isNew(b.keep)));

  const instead = new Map<number, number>();
  const kept = (n: number): number => (instead.has(n) ? kept(instead.get(n)!) : n);
  for (const { fact, keep } of pairs.filter((p) => !p.disagree)) {
    if (!instead.has(fact) && kept(keep) !== fact) instead.set(fact, keep);
  }
  const other = new Map<number, number>();
  for (const pair of pairs.filter((p) => p.disagree)) {
    const [fact, keep] = [kept(pair.fact), kept(pair.keep)].sort((a, b) => Number(isNew(b)) - Number(isNew(a)));
    if (fact === keep || !isNew(fact) || other.has(fact) || other.has(keep)) continue;
    if (forAWhile(all[fact - 1]) !== forAWhile(all[keep - 1])) continue;
    if (isNew(keep)) {
      instead.set(fact, keep);
      other.set(keep, fact);
    } else {
      other.set(fact, keep);
    }
  }

  return facts.flatMap((f, i) => {
    if (!stands(i + 1) || instead.has(i + 1)) return [];
    const says = all[(other.get(i + 1) || 0) - 1];
    if (!says) return [f];
    return [{ ...f, otherValue: says.value, otherUntil: says.trueUntil, ...('id' in says ? { otherId: says.id } : { otherUrl: says.sourceUrl }) }];
  });
};

// YYYY-MM-DD within the next five years or in the past, otherwise nothing.
const lastDay = (raw: unknown, now: Date) => pageDate(raw, new Date(now.getTime() + 5 * 365 * 24 * 60 * 60 * 1000));
