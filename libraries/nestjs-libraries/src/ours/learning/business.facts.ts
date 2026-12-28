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
import {
  BEFORE_VAT,
  leavesOutVat,
  pricesBeforeVat,
  saysWholePrice,
  unsupportedDetails,
} from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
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
  { key: 'closed', hint: 'it is shut, away, fully booked or not taking orders for a while, or will be, with when it opens again' },
  { key: 'news', hint: 'something new or changing now: new stock, a launch, a pre-order, a move' },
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
  // the last day it is true
  until?: string;
  // a price the page gives without the VAT that comes on top
  beforeVat?: boolean;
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
  untilGiven: boolean;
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
  ['price', 'offer', 'event', 'closed', 'news', 'credentials'].includes(f.category) || !!f.trueUntil || !!f.otherValue || makesClaim(f.value) || leavesOutVat(f);

// These go out of date, so an old post is no source for them.
const GOES_STALE: FactCategory[] = ['price', 'offer', 'event', 'closed', 'news', 'policy'];
const STALE_MS = 365 * 24 * 60 * 60 * 1000;

// Nothing stays news. Without a last day of its own, it stops being used this
// long after the page was published, or after we read it.
const NEWS_DAYS = 60;

// The last day a fact names: "on Thursday 11th February". When it leaves the
// year out, it is the one nearest to when the page was written or read. The
// day something starts ("from 5 January") isn't its last.
const YEAR = '(?:,?\\s+(\\d{4}))?\\b';
const STARTS = /\b(?:from|since|starting|as of)\s+(?:on\s+)?(?:the\s+)?(?:[a-z]+day,?\s+)?(?:the\s+)?$/i;
// Nor is the day a shop shuts: "we close at 5pm on 23 December"
const SHUTS = /\b(?:clos(?:e|es|ing)|we shut|shuts|shutting|last (?:orders?|day))\b(?:(?!\b(?:back|(?:re-?)?open\w*|return\w*|until|till?|to)\b)(?:[^.]|\.(?=\d)))*$/i;
const DAY_AND_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}${YEAR}|\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?${YEAR}`, 'gi');
const namedDay = (value: string, publishedOn: string | undefined, now: Date, closed = false) => {
  const named = [...value.matchAll(DAY_AND_MONTH)]
    .filter((m) => !STARTS.test(value.slice(0, m.index)) && !(closed && SHUTS.test(value.slice(0, m.index))))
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

// The last day of an event, of news or of being shut, when we weren't given
// one. An event is over after the day it names, and so is being shut. News ends
// on that day only if it is still to come: "we moved on 3 December" stays news
// after it. What a post says is on, with no day, is as short-lived as news.
const endsBy = (category: string | undefined, value: string, page: SitePage | undefined, now: Date) => {
  if (!['event', 'closed', 'news'].includes(String(category))) return undefined;
  const day = namedDay(value, page?.publishedOn, now, category === 'closed');
  const passes = dayjs(page?.publishedOn || today(now)).add(NEWS_DAYS, 'day').format('YYYY-MM-DD');
  if (category === 'event') return day || (page?.kind === 'post' ? passes : undefined);
  if (category === 'closed') return day || passes;
  return day && day >= today(now) && day < passes ? day : passes;
};

// Whether the words name the last day, or the one after it: "reopens on 4
// January" can be true until the 3rd. Without it the day is our own estimate,
// so a post may not name it.
export const namesLastDay = (words: string, until: string) =>
  [0, 1].some((n) => {
    const last = dayjs(until).add(n, 'day');
    const [day, month] = [last.date(), last.month() + 1];
    return (
      [...words.matchAll(DAY_AND_MONTH)].some((m) => Number(m[1] || m[5]) === day && monthNumber(m[2] || m[4]) === month) ||
      new RegExp(`(?<![\\d/.-])0?${day}[/.-]0?${month}\\b`).test(words)
    );
  });

const EMAIL_OR_PHONE = /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{8,}\d/i;
// "24.12.2026" and "10.00-16.00" are no phone number
const DATE_OR_TIME = /\b\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})\b|\b\d{1,2}[.:]\d{2}\b(?!\d)/g;
const hasContact = (s: string) => EMAIL_OR_PHONE.test(s.replace(DATE_OR_TIME, ' '));
const TITLED_NAME = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Professor|Sir|Dame|Rev)\.?\s+[A-Z]/;

// "£1,350" and "£1350" are one price, and so are "£95" and "£95.00"
const NUMBER = /\d+(?:[.,]\d+)*/g;
const numbers = (s: string): string[] =>
  (s.match(NUMBER) || []).map((n) => n.replace(/,(?=\d{3}(?!\d))/g, '').replace(/\.0+$/, '')).sort();
const PRICE = /[£$€]\s?\d+(?:[.,]\d+)*/g;
const prices = (s: string) => numbers((s.match(PRICE) || []).join(' '));

// "£120 + VAT" without a word about VAT
export const withoutVat = (value: string) => value.replace(/\(?(?:\+|\w+\.?)\s*VAT(?:\s+to\s+pay)?\)?/gi, ' ');

// The same price, once without VAT and once with nothing said about it. Only
// the first is safe to ask about.
const vatUnsaid = (f: { value: string }, other: { value: string }) => {
  const [price, others] = [f, other].map(({ value }) => (prices(value).length ? prices(value) : numbers(value)).join(' '));
  return !!price && price === others && !saysWholePrice(f.value) && !leavesOutVat(f) && leavesOutVat(other);
};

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

// What the prices in a line are for, by the words around them: in all of it,
// and in each part of a list, with what the list is of ("Hampers: small £25,
// large £40").
const SAYS_NOTHING = /^(?:an?|and|the|our|we|is|are|cost|costing|priced?|charge|from|only|just|now|at|for|of|per|each)$/;
const oneOfMany = (word: string) => word.replace(/'/g, '').replace(/(?<=ss|x|ch|sh)es$|(?<=.[^s])s$/, '');
const pricedThing = (words: string) => ({
  prices: prices(words).join(' '),
  thing: [...new Set(normaliseForMatch(withoutVat(words)).replace(PRICE, (p) => ` ${p[0]} `).match(/[\p{L}\p{N}']+|[£$€]/gu)?.map(oneOfMany) || [])]
    .filter((w) => !SAYS_NOTHING.test(w))
    .sort()
    .join(' '),
});
type PricedThing = ReturnType<typeof pricedThing>;
const atAnotherPrice = (a: PricedThing, b: PricedThing) =>
  /\p{L}/u.test(a.thing) && a.thing === b.thing && !!a.prices && !!b.prices && a.prices !== b.prices;

// A day that the quote only has in another month. In "1 to 5 May and 1 June"
// the first 1 has no month beside it, so "1 May" may be right.
const WHOLE_DATE = /\b(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}\b/g;
const inOtherMonth = (value: string, quote: string) => {
  const days = (words: string) => [
    ...[...words.matchAll(DAY_AND_MONTH)]
      .filter((m) => (m[2] || m[4]) !== 'may')
      .map((m) => ({ day: Number(m[1] || m[5]), month: monthNumber(m[2] || m[4]) })),
    ...[...words.matchAll(WHOLE_DATE)].map((m) => ({ day: Number(m[1]), month: Number(m[2]) })),
  ];
  const left = quote.replace(DAY_AND_MONTH, ' ').replace(WHOLE_DATE, ' ');
  return days(value).some(({ day, month }) => {
    const same = days(quote).filter((d) => d.day === day);
    return !!same.length && !same.some((d) => d.month === month) && !new RegExp(`(?<!\\d)0?${day}(?!\\d)`).test(left);
  });
};

// The numbers, prices and claims in a fact that its quote doesn't have, and a
// day in another month. Next to a quote's "04/01/2027", "4 January" adds
// nothing.
const notInQuote = (value: string, quote: string) => [
  ...unsupportedDetails(value, [quote, quote.replace(/(?<![\d.,:])0(?=[1-9]\b)/g, '')].map((v) => ({ value: v }))),
  ...(inOtherMonth(value, quote) ? ['month'] : []),
];

// Why someone is away is for them to tell, not for a post. The list can't be
// complete, so the words from "because" on are left out as well. A vet's
// surgery or a baby class can be shut too.
const ABOUT_SOMEONE = new RegExp(
  '\\b(?:he|she|him|her|his|(?:my|our|their) (?:husband|wife|mum|dad|mother|father|son|daughter|(?:grand)?parents?|gran[a-z]*|nan(?:a|ny)?)|my (?:partner|baby)|new baby' +
    '|(?:in|to|from) hospital|(?:has|had|have|having|for|after|needs) (?:an? )?(?:[a-z]+ )?(?:operation|surgery)|(?:a|the|family) funeral(?! (?:home|director))' +
    '|(?:family|personal|health|medical) (?:reasons|matters?|emergency)|passed away|cancer|chemo[a-z]*|stroke|heart attack|broken (?:arm|ankle|foot|hand|hip|leg|wrist)' +
    '|ill|illness|unwell|sick|sickness|injured|bereave[a-z]+|died|death|pregnant|(?:mat|pat)ernity leave)\\b',
  'i'
);
const WHY =
  /[\s,;:(–-]+(?:(?<!\b(?:well|soon) )as(?! (?:of|from|usual|normal|well|soon)\b)|because|(?<!\ba )whil(?:e|st)|due to|owing to|(?:after|during|following|for) (?:an?|losing|my|our|his|her|their) (?!(?:[a-z']+ ){0,2}(?:break|days?|fortnight|holidays?|months?|time|weeks?|while)\b))\b.*$/i;
const SAYS_SHUT = /\b(?:clos(?:ed?|es|ing)|shut|booked|last orders|not (?:open|taking|accepting)|no (?:[a-z]+ )?(?:orders|bookings|appointments))\b/i;

// "Closed all January 2027" or "Closed from 20 December until 5 January", when
// the page doesn't say the year or the first day: that it is shut is too much
// to lose over that. Without those it may still stand. Otherwise only that it
// is shut is said, never the page's own words, because they can say why. The
// owner sees those next to it, and can put it better.
const YEAR_AFTER_MONTH = new RegExp(`(\\b${MONTH}),?\\s20\\d\\d\\b`, 'gi');
const FIRST_DAY = new RegExp(`\\bfrom (?:\\d{1,2}(?:st|nd|rd|th)? ${MONTH}|${MONTH} \\d{1,2}(?:st|nd|rd|th)?),?(?: 20\\d\\d)? (?:until|till|to)\\b`, 'i');
const SHUT_FOR_NOW = 'Closed or booked up for now';
const closedWords = (said: string, quote: string) => {
  if ([said, quote].some((words) => words.length > MAX_QUOTE)) return said;
  const [words] = said.split(WHY);
  if (words !== said && !SAYS_SHUT.test(words)) return SHUT_FOR_NOW;
  const noYear = words.replace(YEAR_AFTER_MONTH, '$1');
  return (
    [words, noYear, noYear.replace(FIRST_DAY, 'until')].find(
      (w) => w.length >= MIN_FACT_LENGTH && !ABOUT_SOMEONE.test(w) && !TITLED_NAME.test(w) && !hasContact(w) && !notInQuote(w, quote).length
    ) ?? SHUT_FOR_NOW
  );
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
  const details = notInQuote(value, String(raw.quote));
  if (details.length) return `not in its quote: ${details.join(', ')}`;
  if (looksLikeInstruction(value) || looksLikeInstruction(String(raw.quote))) return 'reads like an instruction';
  if (raw.aboutPerson || TITLED_NAME.test(value) || hasContact(value)) return 'about a person';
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
      return { fact, turn, closed: fact?.category === 'closed' };
    })
    .sort((a, b) => Number(b.closed) - Number(a.closed) || a.turn - b.turn)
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
    const told = lastDay(f?.until, now);
    const [said, quote] = [f?.value, f?.quote].map((words) => String(words || '').replace(/\s+/g, ' ').trim());
    const closed = f?.category === 'closed';
    const value = closed ? closedWords(said, quote) : said;
    // those words name no day, but the page may
    const onPage = value === SHUT_FOR_NOW ? endsBy('closed', quote, page, now) : undefined;
    const until = told || (onPage && onPage >= today(now) ? onPage : endsBy(f?.category, value, page, now));
    // whoever it is about, that the business is shut still counts
    const aboutPerson = closed ? (f.aboutPerson || TITLED_NAME.test(said)) && !SAYS_SHUT.test(quote) : f?.aboutPerson;
    const raw = { ...f, value, until, aboutPerson };
    const reason = problemWith(raw, page, now);
    const category = raw.category as FactCategory;
    if (reason) {
      dropped.push(reason);
      continue;
    }
    // the AI read that VAT comes on top, or the quote says so of this price
    const has = numbers(raw.value);
    const before = f.beforeVat ? has.length : pricesBeforeVat(quote).some((s) => has.includes(numbers(s.match(NUMBER)![0])[0]));
    if (before && !leavesOutVat(raw) && !saysWholePrice(raw.value)) {
      raw.value = `${raw.value.replace(/\.$/, '')} ${BEFORE_VAT}`;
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
      untilGiven: !!told && namesLastDay(String(raw.quote), told),
      otherValue: null,
      otherUrl: null,
      otherUntil: null,
      otherId: null,
      matchKey,
    });
  }
  // "£120" on one page is no whole price when another says "£120 + VAT"
  const all = [...facts, ...alike].filter((f, _, k) => !k.some((o) => vatUnsaid(f, o) && similarFacts({ ...o, value: withoutVat(o.value) }, f)));
  return { facts: all.slice(0, MAX_TO_LOOK_OVER), dropped };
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
// new facts, and always stays. Without an id, it is a line of their profile.
export type SettledFact = { id: string | null; category: string; value: string; trueUntil: string | null };
export const profileLine = (value: string): SettledFact => ({ id: null, category: 'profile', value, trueUntil: null });

// The second look can only leave facts out. When two can't both be right, the
// one that stays carries what the other says, so that the owner is asked. It
// asks about one other at most: a third stays a fact of its own. What holds for
// a while, such as a January price, doesn't go against what always does. News
// does: only we gave it a last day.
const forAWhile = (f: Omit<SettledFact, 'id'>) => !!f.trueUntil && f.category !== 'news';

// One thing at two prices, so only one of the two can be used: "Cut and blow
// dry £25" and "A cut and blow dry costs £30". Of two lists only the whole is
// compared, because "extras £5" can be extras of something else. What there is
// to compare is worked out once for each line, as there can be many.
export const priced = (f: Omit<SettledFact, 'id'>) => {
  if (!prices(f.value).length) return null;
  const [, of = '', list = f.value] = f.value.match(/^([^:£$€]+):([\s\S]*)$/) || [];
  return {
    forAWhile: forAWhile(f),
    beforeVat: leavesOutVat(f),
    whole: pricedThing(f.value),
    parts: list.split(/[;|•\n]|,(?!\d)/).map((part) => pricedThing(`${of} ${part}`)),
  };
};
export const atOtherPrice = (a: ReturnType<typeof priced>, b: ReturnType<typeof priced>) =>
  !!a &&
  !!b &&
  a.forAWhile === b.forAWhile &&
  a.beforeVat === b.beforeVat &&
  (atAnotherPrice(a.whole, b.whole) || a.parts.some((p) => atAnotherPrice(p, b.whole)) || b.parts.some((p) => atAnotherPrice(p, a.whole)));

// What a line says a price of that these lines didn't, if anything. That
// something else had the same price doesn't count.
export const newlyPriced = (line: string, before: string[]) => {
  const now = priced(profileLine(line));
  const had = before.flatMap((b) => {
    const then = priced(profileLine(b));
    return then ? [then.whole, ...then.parts] : [];
  });
  const isNew = (p: PricedThing) => !had.some((h) => h.thing === p.thing && h.prices === p.prices);
  const parts = now?.parts.filter((p) => p.prices) || [];
  // "Cut and blow dry, £25" is no list
  if (!now || (parts.length === 1 && !isNew(now.whole))) return null;
  return parts.some(isNew) ? { ...now, parts: parts.filter(isNew) } : null;
};

export const lookedOver = (facts: FoundFact[], { repeats = [], unproven = [] }: LookOver, settled: SettledFact[] = []) => {
  const all = [...facts, ...settled];
  const isNew = (n: number) => n <= facts.length;
  const stands = (n?: number): n is number => !!n && !!all[n - 1] && !(isNew(n) && unproven.includes(n));
  const inProfile = (n: number) => !isNew(n) && !(all[n - 1] as SettledFact).id;
  // also what the look missed, or when there was none
  const told = all.map(priced);
  const byWords = facts.flatMap((_, i) =>
    told.flatMap((o, k) => (k > i && atOtherPrice(told[i], o) ? { fact: k + 1, keep: i + 1, disagree: true } : []))
  );
  // Of a new one and a settled one, the settled one is kept. What the owner
  // said yes to goes first, and then what two pages say: the profile can have
  // been filled in from one of those.
  const order = (n: number) => (isNew(n) ? 1 : inProfile(n) ? 2 : 0);
  const pairs = [...repeats, ...byWords]
    .flatMap(({ fact, keep, disagree }) =>
      stands(fact) && stands(keep) ? [isNew(fact) ? { fact, keep, disagree } : { fact: keep, keep: fact, disagree }] : []
    )
    .filter((p) => isNew(p.fact))
    // a price that leaves out VAT is never dropped for one that doesn't say so
    .map((p) => {
      const [fact, keep] = [all[p.fact - 1], all[p.keep - 1]];
      if (vatUnsaid(fact, keep)) return { ...p, disagree: false };
      if (!vatUnsaid(keep, fact)) return p;
      return isNew(p.keep) ? { fact: p.keep, keep: p.fact, disagree: false } : { ...p, disagree: true };
    })
    // the profile says it too, but nobody has said yes to that
    .filter((p) => p.disagree || !inProfile(p.keep) || vatUnsaid(all[p.fact - 1], all[p.keep - 1]))
    .sort((a, b) => order(a.keep) - order(b.keep));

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
export const lastDay = (raw: unknown, now: Date) => pageDate(raw, new Date(now.getTime() + 5 * 365 * 24 * 60 * 60 * 1000));
