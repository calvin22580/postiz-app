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
  // being shut: the first day of that, when it is still to come
  from?: string;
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
  // being shut: the first day of that, when it was still to come
  trueFrom: string | null;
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
const DAY_NAME = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?';
const DAY_AND_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}${YEAR}|\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?${YEAR}`, 'gi');
// Nor is the last day a shop is open: "last orders 20 December", or "we close at
// 5pm on 23 December". "We close on 23 December" may be that too. But "we close
// on 25 and 26 December" is shut on those days.
const UP_TO_THE_DAY = '\\b(?:(?!\\b(?:closed|back|(?:re-?)?open\\w*|return\\w*|until|till?|to)\\b)(?:[^.]|\\.(?=\\d)))*$';
const LAST_ONE = new RegExp(`\\b(?:finish(?:es|ing)?|break(?:s|ing)? up|stop(?:s|ping)?|(?:last|final) (?:[a-z]+ )?(?:orders?|day|appointments?|bookings?|collections?|deliver(?:y|ies)|post(?:ing)?))${UP_TO_THE_DAY}`, 'i');
const CLOSES = new RegExp(`\\b(?:clos(?:e|es|ing)|we shut|shuts|shutting)${UP_TO_THE_DAY}`, 'i');
const SOME_HOUR = /\b\d{1,2}(?:[:.]\d{2}|\s*[ap]m)\b|\b(?:noon|midday|lunchtime|early)\b|\b(?:at|from|after)\s+\d{1,2}\s+on\b/i;
const AT_A_TIME = /^\s*,?\s*(?:at|from|after)\s+(?:\d|noon|midday|lunch)/i;
const NEXT_DAY = `\\s*(?:to|until|till?|and|&|,|[-–—/])\\s*(?:and\\s+)?(?:on\\s+)?(?:${DAY_NAME},?\\s+)?(?:the\\s+)?`;
const MORE_DAYS = new RegExp(`^${NEXT_DAY}(?:${DAY_AND_MONTH.source})`, 'i');
const AFTER_A_DAY = new RegExp(`(?:${DAY_AND_MONTH.source})${NEXT_DAY}$`, 'i');
const lastOpen = (before: string, named: RegExpMatchArray, after: string) => {
  if (LAST_ONE.test(before)) return 'sure';
  const closes = before.match(CLOSES)?.[0];
  if (!closes) return null;
  if (SOME_HOUR.test(closes) || AT_A_TIME.test(after)) return 'sure';
  const holiday = /^(?:25|26) 12$|^1 1$/.test(`${Number(named[1] || named[5])} ${monthNumber(named[2] || named[4])}`);
  return holiday || MORE_DAYS.test(after) || AFTER_A_DAY.test(before) ? null : 'maybe';
};
// "Closed, and we reopen on 5 January" is shut until the 4th, and so is "normal
// hours resume at 9am on 5 January". Not one that is "not open on 5 January".
const OPENS_ON = new RegExp(
  "(?<!(?:\\bnot|\\bnever|n['’]t)(?: be)? )\\b(?:re-?open(?:s|ing)?|(?:back|open(?:s|ing)?|return(?:s|ing)?|resum(?:es?|ing))(?: (?:again|open|at work))?)" +
    '(?: (?:as (?:usual|normal)|to normal|in the (?:clinic|garage|kitchen|office|salon|shop|store|studio|workshop)|at (?:\\d[\\d:.]*(?: ?[ap]m)?|noon|midday)))?' +
    `(?: (?:on the morning of|on|from))?\\s+(?:${DAY_NAME},?\\s+)?(?:the\\s+)?$`,
  'i'
);
const namedDay = (said: string, publishedOn: string | undefined, now: Date, closed = false) => {
  const value = closed ? daysInWords(said) : said;
  const opens = (m: RegExpMatchArray) => closed && OPENS_ON.test(value.slice(0, m.index));
  const named = [...value.matchAll(DAY_AND_MONTH)]
    .filter((m) => (opens(m) || !STARTS.test(value.slice(0, m.index))) && !(closed && lastOpen(value.slice(0, m.index), m, value.slice(m.index! + m[0].length))))
    .map((m) => ({
      ...(m[1] ? { day: m[1], month: m[2], year: m[3] } : { day: m[5], month: m[4], year: m[6] }),
      before: opens(m) ? 1 : 0,
    }))
    // "up to 6 may join"
    .filter((m) => m.month !== 'may');
  const from = dayjs(publishedOn || today(now));
  return named
    .flatMap(({ day, month, year, before }) =>
      (year ? [Number(year)] : [-1, 0, 1].map((n) => from.year() + n))
        .map((y) => dayjs(new Date(y, monthNumber(month) - 1, Number(day))))
        .filter((d) => d.isValid())
        .sort((a, b) => Math.abs(a.diff(from)) - Math.abs(b.diff(from)))
        .slice(0, 1)
        .map((d) => d.subtract(before, 'day'))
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

// "24/12/2026" as "24 December 2026", "Boxing Day" as "26 December", "18 to 29
// January" with the month beside both, and "between" those two as "from ... to".
const IN_FIGURES = new RegExp(`(?<!\\d|\\d[/.])(\\d{1,2})(?:([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})|\\/(\\d{1,2}))(?!\\d|[/.]\\d|\\s+(?:of\\s+)?${MONTH})`, 'gi');
const SAME_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(\\s*(?:to|until|till|and|&|,|[-–—/])\\s*(?:${DAY_NAME}\\s+)?(?:the\\s+)?)(?=\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH})`, 'gi');
const BETWEEN = new RegExp(`\\bbetween\\s+([^.;]{3,40}?)\\s+and\\s+(?=(?:${DAY_NAME},?\\s+)?(?:the\\s+)?\\d)`, 'gi');
// "our last orders for Christmas Day" names no day that it is shut
const NOT_FOR_ORDERS = '(?<!\\b(?:orders?|ordering|collect\\w*|deliver\\w*|post\\w*)\\b[^.;]{0,20}\\bfor (?:the )?)';
const DAYS_BY_NAME = Object.entries({
  '(?:christmas|xmas) eve': '24 December',
  '(?:christmas|xmas) day': '25 December',
  'boxing day': '26 December',
  'new year[’\']?s? eve': '31 December',
  'new year[’\']?s? day': '1 January',
}).map(([name, day]) => [new RegExp(`${NOT_FOR_ORDERS}\\b${name}\\b`, 'gi'), day] as const);
const daysInWords = (words: string) => {
  let days = words.replace(IN_FIGURES, (as, day, _, month, year, monthOnly) => {
    const n = Number(month || monthOnly);
    if (!n || n > 12 || as === '24/7') return as;
    return `${Number(day)} ${dayjs(new Date(2000, n - 1)).format('MMMM')}${year ? ` ${year.length === 2 ? `20${year}` : year}` : ''}`;
  });
  days = DAYS_BY_NAME.reduce((all, [name, day]) => all.replace(name, day), days);
  // "24, 25 and 26 December" from the back
  for (let before = ''; before !== days; ) {
    before = days;
    days = days.replace(SAME_MONTH, '$1 $3$2');
  }
  return days.replace(BETWEEN, 'from $1 to ');
};

// Where the words name the last day, or the one after it: "reopens on 4
// January" can be true until the 3rd. With the year they give, if any, and
// whether that is the right one.
const timesNamed = (words: string, until: string) =>
  [0, 1].flatMap((n) => {
    const last = dayjs(until).add(n, 'day');
    const [day, month] = [last.date(), last.month() + 1];
    return [
      ...[...daysInWords(words).matchAll(DAY_AND_MONTH)]
        .filter((m) => Number(m[1] || m[5]) === day && monthNumber(m[2] || m[4]) === month)
        .map((m) => m[3] || m[6]),
      ...[...words.matchAll(new RegExp(`(?<![\\d/.-])0?${day}[/.-]0?${month}\\b(?:[/.-](\\d{4}|\\d{2})\\b)?`, 'g'))].map((m) => m[1]),
    ].map((year) => ({ year, right: !year || last.format('YYYY').endsWith(year) }));
  });
// Without it the day is our own estimate, so a post may not name it.
export const namesLastDay = (words: string, until: string) => timesNamed(words, until).some((t) => t.right);

// The last day the AI read in the words, unless its year can't be right: "ends
// 5 January" is the next one, never the one after.
const readDay = (raw: unknown, quote: string, now: Date) => {
  const until = lastDay(raw, now);
  const named = until ? timesNamed(quote, until) : [];
  const inAYear = dayjs(today(now)).add(1, 'year').format('YYYY-MM-DD');
  return !named.length || named.some((t) => t.right && (t.year || until! <= inAYear)) ? until : undefined;
};

const EMAIL_OR_PHONE = /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{8,}\d/i;
// "24.12.2026" and "10.00-16.00" are no phone number
const DATE_OR_TIME = /\b\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})\b|\b\d{1,2}[.:]\d{2}\b(?!\d)/g;
const hasContact = (s: string) => EMAIL_OR_PHONE.test(s.replace(DATE_OR_TIME, ' '));
const TITLED_NAME = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Professor|Sir|Dame|Rev)\.?\s+[A-Z]/;

// "£1,350" and "£1350" are one price, and so are "£95" and "£95.00"
const NUMBER = /\d+(?:[.,]\d+)*/g;
const numbers = (s: string): string[] =>
  (s.match(NUMBER) || []).map((n) => n.replace(/,(?=\d{3}(?!\d))/g, '').replace(/\.0+$/, '')).sort();
const A_PRICE = '[£$€]\\s?\\d+(?:[.,]\\d+)*';
const PRICE = new RegExp(A_PRICE, 'g');
// £45 is another price than €45
const prices = (s: string) => (s.match(PRICE) || []).map((p) => `${p[0]}${numbers(p)[0]}`).sort();
export const repeatsPrice = (line: string, value: string) => prices(value).every((p) => prices(line).includes(p));

// "£120 + VAT" without a word about VAT
export const withoutVat = (value: string) => value.replace(/\(?(?:\+|\w+\.?)\s*VAT(?:\s+to\s+pay)?\)?/gi, ' ');

// The same price, once without VAT and once with nothing said about it. Only
// the first is safe to ask about.
const vatUnsaid = (f: { value: string }, other: { value: string }) => {
  const [price, others] = [f, other].map(({ value }) => numbers(value.match(PRICE)?.join(' ') || value).join(' '));
  return !!price && price === others && !saysWholePrice(f.value) && !leavesOutVat(f) && leavesOutVat(other);
};

const inBoth = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

// Nearly the same fact in other words: most words in common, same numbers.
// Two kinds of fact have to be closer still. With a price in it, one says
// nothing the other doesn't: a repair and a service can both be "from £120".
export const similarFacts = (a: { category: string; value: string }, b: { category: string; value: string }) => {
  if (numbers(a.value).join(' ') !== numbers(b.value).join(' ')) return false;
  if (prices(a.value).length && prices(b.value).length && prices(a.value).join(' ') !== prices(b.value).join(' ')) return false;
  const wa = wordsOf(a.value);
  const wb = wordsOf(b.value);
  if (!wa.size || !wb.size) return false;
  const both = inBoth(wa, wb);
  const [few, many] = [wa.size, wb.size].sort((x, y) => x - y);
  if (prices(a.value).length && both < few) return false;
  return both / (a.category === b.category ? few : many) >= 0.8;
};

// "Closed for a private event" on the 12th and on the 19th are two.
type Days = Pick<FoundFact, 'trueFrom' | 'trueUntil'>;
export const onSameDays = (a: Days, b: Days) =>
  (a.trueFrom || '') <= (b.trueUntil || '9999') && (b.trueFrom || '') <= (a.trueUntil || '9999');
export const sameFact = (a: { category: string; value: string } & Days, b: { category: string; value: string } & Days) =>
  similarFacts(a, b) && (a.category !== 'closed' || b.category !== 'closed' || onSameDays(a, b));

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
const SAYS_NOTHING = /^(?:an?|and|the|our|we|is|are|cost|costing|priced?|charge|from|to|only|just|now|at|for|of|per|each)$/;
// "£30-40" is "£30 to £40", and "£25pp" is "£25 per person"
const RANGE = /([£$€])(\d+(?:[.,]\d+)*)\s*[-–—]\s*(?=\d+(?:[.,]\d+)*(?:\s*(?:$|[,;.)|•]|(?:per|pp|each|an?)\b)))/g;
const PRICE_TO_PRICE = /[£$€]\s?\d+(?:[.,]\d+)*\s*(?:to|-|–|—)\s*(?=[£$€])/g;
// "Cut £30 (was £25)" and "Cut increased from £25 to £30" don't give £25 any
// more. An "oil change from £25" does, and so does a "make-up from £25 to £30".
const OLD_PRICE = new RegExp(
  `\\b(?:was|were|not|previously|formerly|used to (?:be|cost)|instead of|rather than)\\s+${A_PRICE}` +
    '|\\b(?:increas(?:es|ed|ing)|ris(?:es|en|ing)|rose|reduced|(?:go|goes|going|gone|went|is|are|now) (?:up|down)|(?:price|cost|fee|has|have|been|is|are) (?:increase|rise|change[ds]?|changing|dropp?(?:ed|ing|s)?|raised|lowered))' +
    `(?: in [a-z]+)? from\\s+${A_PRICE}(?=[,;]?\\s+(?:to|now)\\s+[£$€])` +
    `|\\b(?:up|down|increased|reduced)(?<=${A_PRICE}(?:[^£$€,;(–—]{0,30}[,;(–—]|\\s-)?\\s*[a-z]+) from\\s+${A_PRICE}`,
  'gi'
);
const withoutOld = (words: string) => words.replace(OLD_PRICE, ' ');
const inFull = (words: string) => withoutOld(words).replace(RANGE, '$1$2 to $1').replace(/(?<=\d)\s?pp\b/gi, ' per person');
const oneOfMany = (word: string) => word.replace(/'/g, '').replace(/(?<=ss|x|ch|sh)es$|(?<=.[^s])s$/, '');
const thingAndPrices = (words: string) => ({
  prices: prices(words).join(' '),
  // from one to another is one price
  count: (words.match(PRICE) || []).length - (words.match(PRICE_TO_PRICE) || []).length,
  thing: [...new Set(normaliseForMatch(withoutVat(words)).replace(PRICE, (p) => ` ${p[0]} `).match(/[\p{L}\p{N}']+|[£$€]/gu)?.map(oneOfMany) || [])]
    .filter((w) => !SAYS_NOTHING.test(w))
    .sort()
    .join(' '),
});
const pricedThing = (words: string) => thingAndPrices(inFull(words));
type PricedThing = ReturnType<typeof pricedThing>;
// "Cut £25, colour £60" says nothing of "Cut and colour £75"
const atAnotherPrice = (a: PricedThing, b: PricedThing) =>
  /\p{L}/u.test(a.thing) && a.thing === b.thing && !!a.prices && a.count === b.count && a.prices !== b.prices;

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

// The first day of being shut, when that is still to come. "Closed on 13
// February" mustn't close the shop in December, and nor may "closed until 5
// January" when its last day before Christmas is the 23rd. Null when it is shut
// already. Undefined when the words name a time that we can't put a day to: to
// say nothing is a small loss, and to turn customers away from an open shop
// isn't.
const HOLIDAY = "christmas(?: day| eve)?|xmas(?: day| eve)?|festive|boxing day|new year(?:[’']?s (?:day|eve))?";
const SEASON = 'spring|summer|autumn|winter|easter|half[ -]term';
const SOME_TIME = `(?:${DAY_NAME}|${MONTH}|${HOLIDAY}|${SEASON}|weekend|week|month|year|20\\d\\d|further notice)\\b(?:,?\\s+20\\d\\d)?`;
const WITH_WEEKDAY = new RegExp(`(?:\\b${DAY_NAME},?\\s+)?(?:\\bthe\\s+)?(?:${DAY_AND_MONTH.source})`, 'gi');
// "back in the new year", "open as usual in January", "until after Easter"
const WHEN_IT_ENDS = new RegExp(`\\b(?:until|till?|to|before|(?:back|(?:re-?)?open\\w*|return\\w*|resum\\w*)(?:\\s+[a-z]+){0,4}?)\\s+(?:(?:on|in|at|from|after|the|early|mid|late|end|middle|start|beginning|of|next)[\\s-]+)*${SOME_TIME}`, 'gi');
const NOT_OPEN = "(?:\\bnot|\\bnever|n[’']t)(?: be)?";
const SHUT_WORDS = `\\b(?:clos\\w*|shut\\w*|away|booked|holidays?|except|apart from|not (?:taking|accepting))\\b|${NOT_OPEN} open\\b`;
const SHUT_BEFORE = new RegExp(`${SHUT_WORDS}|\\bfrom\\b`, 'i');
const ENDS_ON = new RegExp(`^\\s*[-–—]\\s*(?:${DAY_NAME},?\\s+)?$|\\bto\\s+(?:${DAY_NAME},?\\s+)?(?:the\\s+)?$|\\b(?:until|till?|through|back|again|(?<!${NOT_OPEN} )(?:re-?)?open\\w*|return\\w*|resum\\w*)\\b(?!.*(?:${SHUT_WORDS}|\\blast\\b))`, 'i');
const NO_SUCH_DAY = new RegExp(
  `\\b(?:today|tonight|tomorrow|(?:chinese|lunar) new year|diwali|eid|ramadan|passover|(?:this|next|coming|following|every|each) (?:week|weekend|month|${SEASON})|${DAY_NAME}s?|spring|summer|autumn|easter|good friday|bank holidays?|half[ -]terms?|the holidays|in the new year` +
    `|(?:before|after) (?:${HOLIDAY})|(?:early|mid|late|end of|middle of|last (?:[a-z]+ )?(?:days?|weeks?) (?:of|in))[ -]+(?:the )?${MONTH}|the \\d{1,2}(?:st|nd|rd|th)|for (?:an?|one|two|three|four|five|six|\\d+) (?:[a-z]+ )?(?:days?|weeks?|fortnight|months?))\\b`,
  'i'
);
const NOT_YET = /\b(?:(?:will|going to)(?: [a-z]+)? be(?! (?:back|open|re-?open|return))|[’']ll be(?! (?:back|open|re-?open|return))|clos(?:e|es|ing)|we shut|shuts|shutting)\b/i;
const NOW_SHUT = /\b(?:now|currently|already)\s+(?:[a-z]+\s+)?(?:closed|shut|away|booked|on holiday)\b|\b(?:closed|shut|away) (?:now|already)\b/i;
// "24 and 25 December" are one list, and "24 December to 3 January" one run
const IN_LIST = /^\s*(?:,|and|&|\/|,\s*and)\s*$/i;
const RUNS_TO = new RegExp(`^\\s*(?:to|[-–—])\\s*(?:${DAY_NAME},?\\s+)?(?:the\\s+)?$`, 'i');
// "25 December: closed, 27 December: 10am to 4pm"
const THAT_DAY = new RegExp(
  `^\\s*(?:(?:[:(–—-]\\s*)?(?:(closed|shut)(?!\\s+(?:until|till?|from|for|on|between|to|again|after|at|(?:${DAY_NAME},?\\s+)?(?:the\\s+)?\\d)\\b)|open\\b)|[:(–—-]\\s*(?:normal|usual|\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)|\\d{1,2}[:.]\\d{2}))`,
  'i'
);
// "from 5pm on 23 December": it is open that day
const FROM_A_TIME = new RegExp(`\\bfrom\\s+(?:\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)?|noon|midday|lunchtime)\\s+(?:on\\s+)?(?:${DAY_NAME},?\\s+)?(?:the\\s+)?$`, 'i');
// "Christmas orders close 18 December": the shop doesn't
const ORDERS_CLOSE = /\b(?:orders?|ordering|bookings?|collections?|deliver(?:y|ies))\b[^.]*\bclos(?:e|es|ing)\b/i;
const FAR_APART = 14;
interface FirstShut {
  // null when it is shut already
  day: string | null;
  // the words name that day, and which others could be the first one too
  named: boolean;
  orElse: string[];
  // more than one notice in the same words
  apart: boolean;
}
const closedFrom = (said: string, until: string, given: boolean, writtenOn: string, now: Date): FirstShut | undefined => {
  const words = daysInWords(said);
  const after = (day: string, days = 1) => dayjs(day).add(days, 'day').format('YYYY-MM-DD');
  const back = after(until);
  const on = (day: number, month: number, year?: string) => {
    const [y] = (given ? until : writtenOn).split('-').map(Number);
    const days = (year ? [Number(year)] : [y - 1, y, y + 1]).map((n) => dayjs(new Date(n, month - 1, day)));
    if (year || !given) return days.sort((a, b) => Math.abs(a.diff(writtenOn)) - Math.abs(b.diff(writtenOn)))[0].format('YYYY-MM-DD');
    // the last one there was before it opens again
    return days.map((d) => d.format('YYYY-MM-DD')).filter((d) => d <= back).pop()!;
  };
  const thisDay = today(now);
  const stillToCome = (days: string[]) => days.filter((d) => d > thisDay).sort();

  const orElse: string[] = [];
  const lists: { days: string[]; shut: boolean; opens?: boolean }[] = [];
  let last: (typeof lists)[number] | undefined;
  let at = 0;
  for (const m of words.matchAll(DAY_AND_MONTH)) {
    // "up to 6 may join"
    if ((m[2] || m[4]) === 'may') continue;
    const before = words.slice(at, m.index).split(/[.!?;]\s/).pop()!;
    const rest = words.slice(m.index! + m[0].length);
    const thatDay = rest.match(THAT_DAY);
    at = m.index! + m[0].length + (thatDay?.[0].length || 0);
    const day = on(Number(m[1] || m[5]), monthNumber(m[2] || m[4]), m[3] || m[6]);
    if (last && RUNS_TO.test(before)) {
      if (thatDay?.[1]) last.shut = true;
      continue;
    }
    if (ENDS_ON.test(before)) {
      last = undefined;
      if (day === until || day === back) continue;
      // "open until 23 December, then closed": but not another last day
      if (SHUT_BEFORE.test(before)) return undefined;
      last = { days: [after(day)], shut: false, opens: true };
      lists.push(last);
      continue;
    }
    if (!last || !IN_LIST.test(before)) {
      last = { days: [], shut: SHUT_BEFORE.test(before) && !ORDERS_CLOSE.test(before) };
      lists.push(last);
    }
    const shutsThen = STARTS.test(before) ? null : lastOpen(before, m, rest);
    const openAtFirst = shutsThen || FROM_A_TIME.test(before) || (last.shut && AT_A_TIME.test(rest));
    if (shutsThen === 'maybe') orElse.push(day);
    // open on that day, and on those listed with it
    if (thatDay && !thatDay[1] && !shutsThen) {
      if (!last.shut) lists.pop();
      last = undefined;
      continue;
    }
    last.days = [...(last.opens ? [] : last.days), last.opens || openAtFirst ? after(day) : day];
    if (thatDay?.[1]) {
      last.shut = true;
      last = undefined;
    }
  }
  const shut = lists.filter((l) => l.shut).flatMap((l) => l.days);
  const days = stillToCome(lists.flatMap((l) => l.days));
  // two notices in one, or something else as well
  if (days.some((d, i) => i > 0 && d > after(days[i - 1], FAR_APART))) return undefined;
  const as = (first: string | null, named = false): FirstShut => ({ day: first, named, orElse, apart: lists.filter((l) => l.shut).length > 1 });
  if (stillToCome(shut).length) return as(stillToCome(shut)[0], true);
  // a year ago, or did it only shut?
  if (shut.length) return given || shut.some((d) => d > after(thisDay, -NEWS_DAYS)) ? as(null) : undefined;
  if (days.length) return as(days[0], true);

  const rest = words.replace(WITH_WEEKDAY, ' ').replace(WHEN_IT_ENDS, ' ');
  if (NO_SUCH_DAY.test(rest)) return undefined;
  const times = [...rest.matchAll(new RegExp(`\\b(?:(${HOLIDAY})|(winter)|${MONTH}(?:\\s+(20\\d\\d))?|(20\\d\\d))\\b`, 'gi'))]
    .filter((m) => m[3] !== 'may')
    .map(([, holiday, winter, month, year, yearOnly]) => {
      if (winter) return { kind: 'winter', day: on(1, 12) };
      if (month) return { kind: 'month', day: on(1, monthNumber(month), year) };
      if (yearOnly) return { kind: 'year', day: on(1, 1, yearOnly) };
      if (/day$/i.test(holiday)) return { kind: 'day', day: /boxing/i.test(holiday) ? on(26, 12) : /year/i.test(holiday) ? on(1, 1) : on(25, 12) };
      return { kind: /eve$/i.test(holiday) ? 'day' : 'holidays', day: /year/i.test(holiday) ? on(31, 12) : on(24, 12) };
    });
  // "Christmas 2026" is Christmas
  const named = times.some((t) => t.kind !== 'year') ? times.filter((t) => t.kind !== 'year') : times;
  const next = named.filter((t) => t.day > thisDay).sort((a, b) => (a.day < b.day ? -1 : 1))[0];
  // "closed January and February", in January
  if (next?.kind !== 'day' && (NOW_SHUT.test(rest) || (next && named.some((t) => t.kind === next.kind && t.day <= thisDay)))) return as(null);
  if (next) return as(next.day);
  return !named.length && NOT_YET.test(rest) ? undefined : as(null);
};

// Why someone is away is for them to tell, not for a post. The list can't be
// complete, so the words from "because" on are left out as well. A vet's
// surgery or a baby class can be shut too.
const ABOUT_SOMEONE = new RegExp(
  '\\b(?:he|she|him|her|his|(?:my|our|their) (?:husband|wife|mum|dad|mother|father|son|daughter|(?:grand)?parents?|gran[a-z]*|nan(?:a|ny)?)|my (?:partner|baby)|new baby' +
    '|(?:in|to|from) hospital|(?:has|had|have|having|for|after|needs) (?:an? )?(?:[a-z]+ )?(?:operation|surgery)|(?:a|the|family) funeral(?! (?:home|director))' +
    '|(?:family|personal|health|medical) (?:reasons|matters?|emergency)|passed away|cancer|chemo[a-z]*|stroke|(?:with|from) stress|heart attack|broken (?:arm|ankle|foot|hand|hip|leg|wrist)' +
    '|ill|illness|unwell|sick|sickness|flu|covid|having (?:an? )?(?:baby|treatment)|(?:hip|knee) replacement|injured|bereave[a-z]+|died|death|pregnant|on (?:[a-z]+ )?leave|(?:mat|pat)ernity leave)\\b',
  'i'
);
const BECAUSE = /[\s,;:(–-]+(?:(?<!\b(?:well|soon) )as(?! (?:of|from|usual|normal|well|soon)\b)|because|(?<!\ba )whil(?:e|st)|due to|owing to)\b.*$/i;
// what it is shut for only goes when it is about somebody: "not taking orders
// for our Easter boxes" is no shut shop
const FOR_SOMEONE = /[\s,;:(–-]+(?:after|during|following|for) (?:an?|losing|my|our|his|her|their) (?!(?:[a-z']+ ){0,2}(?:break|days?|fortnight|holidays?|months?|time|weeks?|while)\b).*$/i;
const SAYS_SHUT = /\b(?:clos(?:ed?|es|ing)|shut|booked|last orders|not (?:open|taking|accepting)|no (?:[a-z]+ )?(?:orders|bookings|appointments))\b/i;

// "Closed all January 2027" or "Closed from 20 December until 5 January", when
// the page doesn't say the year or the first day, may still stand without
// those: we keep the days ourselves. Otherwise only that it is shut is said,
// never the page's own words, because they can say why. The owner sees those
// next to it, and can put it better. Nothing at all is said when it may not be
// the whole business that is shut, but a room, a range or one of the staff.
const YEAR_AFTER_MONTH = new RegExp(`(\\b${MONTH}),?\\s20\\d\\d\\b`, 'gi');
const FIRST_DAY = new RegExp(`\\bfrom (?:\\d{1,2}(?:st|nd|rd|th)? ${MONTH}|${MONTH} \\d{1,2}(?:st|nd|rd|th)?),?(?: 20\\d\\d)? (?:until|till|to)\\b`, 'i');
const SHUT_FOR_NOW = 'Closed or booked up for now';
const ALL_SHUT = new RegExp(
  "(?:^|[.!?:]\\s+|\\b(?:we|(?:the|our) (?:business|caf[eé]|clinic|garage|gallery|office|practice|pub|restaurant|salon|shop|store|studio|surgery|workshop))(?:[’']re| are| is| will be|[’']ll be)(?: (?:now|currently|temporarily|also|all))? )" +
    '(?:closed|shut|closing|away|(?:fully )?booked(?: up)?|on holiday|not (?:open|(?:taking|accepting) (?:(?:any|new|on) )*(?:orders|bookings|appointments|clients|customers|patients|work)))' +
    `(?=\\s*(?:$|[.,;:!(–—-]|\\d)|\\s+(?:until|till?|from|on (?:\\d|${DAY_NAME})|over|all|now|again|as|because|due|while|whilst|since|and|at the moment|for (?:now|an?|one|two|three|the|${HOLIDAY})\\b))`,
  'i'
);
const PARTLY_OPEN = /\b(?:is|are|[’']re|be|still|stays?|remains?) (?:still )?open\b(?! (?:as (?:usual|normal) )?(?:until|till?|from|on|again|up to|every|\d))/i;
const allShut = (words: string) => ALL_SHUT.test(words) && !PARTLY_OPEN.test(words);
// Of what is about somebody, only that we are shut and when.
const PLAINLY_SHUT = new RegExp(
  '^(?:we(?:[’\']?re)?|the|our|are|is|be|will|business|caf[eé]|clinic|garage|gallery|office|practice|pub|restaurant|salon|shop|store|studio|surgery|workshop' +
    `|closed|shut|away|fully|booked|up|now|back|re|(?:re)?opens?|from|until|till?|to|through|on|and|all|\\d{1,2}(?:st|nd|rd|th)?|20\\d\\d|${DAY_NAME}|${MONTH})?$`,
  'i'
);
// "closed due to a refit from 18 to 29 January" is still shut on those days
const ITS_DAYS = new RegExp(`\\s(?:from|until|till|on|between)(?=[^.]*\\d)(?:\\s+(?:from|until|till|to|on|and|the|${DAY_NAME},?|\\d{1,2}(?:st|nd|rd|th)?|${MONTH},?|20\\d\\d)\\b)+`, 'i');
const withoutWhy = (said: string, quote: string, keepsDays = true) => {
  const [reason] = said.split(BECAUSE);
  const words = ABOUT_SOMEONE.test(said) || ABOUT_SOMEONE.test(quote) ? reason.split(FOR_SOMEONE)[0] : reason;
  return !keepsDays || words === said || /\d/.test(words) ? words : `${words}${said.slice(words.length).match(ITS_DAYS)?.[0] ?? ''}`;
};
const closedWords = (said: string, quote: string, aboutPerson: boolean) => {
  const words = withoutWhy(said, quote);
  const noYear = words.replace(YEAR_AFTER_MONTH, '$1');
  const fits = (w: string) =>
    w.length >= MIN_FACT_LENGTH && !ABOUT_SOMEONE.test(w) && !TITLED_NAME.test(w) && (!aboutPerson || w.split(/[\s.,:;()&–—-]+/).every((word) => PLAINLY_SHUT.test(word))) && !hasContact(w) && !notInQuote(w, quote).length;
  const found = words === said || SAYS_SHUT.test(words) ? [words, noYear, noYear.replace(FIRST_DAY, 'until'), withoutWhy(said, quote, false)].find(fits) : undefined;
  // "The upstairs room is closed. The café is open as usual."
  if (found && ALL_SHUT.test(found) && PARTLY_OPEN.test(quote)) return undefined;
  return found ?? (allShut(quote) ? SHUT_FOR_NOW : undefined);
};

// Everything there is to know about being shut: what to say, and from when.
const closure = (f: RawFact, said: string, quote: string, page: SitePage | undefined, told: string | undefined, now: Date) => {
  if (!page || [said, quote].some((words) => words.length > MAX_QUOTE)) return undefined;
  const aboutPerson = !!f.aboutPerson || TITLED_NAME.test(said);
  const value = aboutPerson && !allShut(quote) ? undefined : closedWords(said, quote, aboutPerson);
  if (!value) return undefined;
  // the words we left out may have named the day
  const onPage = value === said ? undefined : [value, quote].map((words) => namedDay(words, page.publishedOn, now, true)).find((d) => d && d >= today(now));
  const until = told || onPage || endsBy('closed', value, page, now)!;
  // "closed on 19 December due to a party and from 24 December to 3 January":
  // the days went with the reason, and what is left names another one
  if (value !== said && value !== SHUT_FOR_NOW && namesLastDay(said, until) && !namesLastDay(value, until) && namedDay(value, page.publishedOn, now, true)) return undefined;
  const starts = [quote, withoutWhy(said, quote, false)].map((words) => closedFrom(words, until, !!told, page.publishedOn || today(now), now));
  if (!starts[0] || (!starts[0].day && !starts[1]) || (value === SHUT_FOR_NOW && starts[0].apart)) return undefined;
  const later = (days: (string | null | undefined)[]) => days.filter((d): d is string => !!d && d > today(now)).sort().pop() || null;
  // "Christmas" in what is said isn't the 24th when the page says from the 19th
  const ours = later(starts.map((s) => (starts[0]!.named && !s?.named ? null : s?.day)));
  const [first] = starts.filter((s) => ours && s?.day === ours);
  // the day that the words name goes before the AI's, unless they can be read
  // its way as well. The day after may be right too: "from noon on the 24th"
  const its = lastDay(f.from, now) || '';
  const itsWay = first?.orElse.includes(its) || its === dayjs(ours).add(1, 'day').format('YYYY-MM-DD');
  const from = first?.named ? (itsWay ? later([its]) : ours) : later([ours, its]);
  return from && from > until ? undefined : { value, until, from };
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
    const [said, quote] = [f?.value, f?.quote].map((words) => String(words || '').replace(/\s+/g, ' ').trim());
    const told = readDay(f?.until, quote, now);
    const shut = f?.category === 'closed' ? closure(f, said, quote, page, told, now) : undefined;
    const value = shut?.value ?? said;
    const until = shut?.until ?? told ?? endsBy(f?.category, value, page, now);
    // whoever it is about, that the business is shut still counts
    const raw = { ...f, value, until, aboutPerson: shut ? false : f?.aboutPerson };
    const reason = problemWith(raw, page, now) || (f?.category === 'closed' && !shut ? 'not sure when it is shut, or what' : '');
    const category = raw.category as FactCategory;
    if (reason) {
      dropped.push(reason);
      continue;
    }
    // the AI read that VAT comes on top, or the quote says so of this price
    const has = numbers(raw.value);
    const before = f.beforeVat ? has.length : pricesBeforeVat(quote).some((s) => has.includes(numbers(s.match(NUMBER)![0])[0]));
    if (before && !leavesOutVat(raw) && !saysWholePrice(raw.value, true)) {
      raw.value = `${raw.value.replace(/\.$/, '')} ${BEFORE_VAT}`;
    }
    const words = factKey(raw.value);
    const days = { trueFrom: shut?.from ?? null, trueUntil: raw.until || null };
    const inTheseWords = [...facts, ...alike].filter((k) => k.matchKey === words || (category === 'closed' && k.category === 'closed' && factKey(k.value) === words));
    if (facts.length >= MAX_TO_LOOK_OVER || inTheseWords.some((k) => category !== 'closed' || onSameDays(k, days))) {
      dropped.push('already have it, or enough');
      continue;
    }
    (facts.some((k) => sameFact(k, { category, value: raw.value, ...days })) ? alike : facts).push({
      category,
      value: raw.value,
      sourceKind: page!.kind === 'post' ? 'blog' : 'website',
      sourceUrl: page!.url,
      quote: String(raw.quote).trim(),
      statedOn: page!.publishedOn || null,
      ...days,
      untilGiven: !!told && namesLastDay(String(raw.quote), told),
      otherValue: null,
      otherUrl: null,
      otherUntil: null,
      otherId: null,
      matchKey: inTheseWords.length ? `${words} ${days.trueFrom || ''} ${days.trueUntil}` : words,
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
export const eachOnce = (facts: FoundFact[]) => facts.filter((f, i) => !facts.slice(0, i).some((k) => sameFact(k, f)));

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

// Whether an edit of a profile took a price out that this fact gives too, and
// put this line in its place: "Cut £25" became "Cuts start at £30". Nothing
// that is left may still say it.
export const editedAway = (value: string, line: string, before: string[], after: string[]) => {
  const about = (words: string) => new Set(pricedThing(words).thing.split(' ').filter((w) => /\p{L}/u.test(w)));
  const now = about(line);
  const likeness = (words: string) => {
    const [was, both] = [about(words), inBoth(about(words), now)];
    return both / (was.size + now.size - both || 1);
  };
  const [was] = before.filter((l) => !after.includes(l)).sort((a, b) => likeness(b) - likeness(a));
  return !!prices(value).length && /\d/.test(line) && !!was && likeness(was) >= 0.4 && repeatsFact(was, value) && !after.some((l) => repeatsFact(withoutOld(l), value));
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
  // "The same" at two prices isn't: the owner is asked
  const differ = (a: number, b: number) =>
    !!told[a - 1] && !!told[b - 1] && told[a - 1]!.beforeVat === told[b - 1]!.beforeVat &&
    !repeatsPrice(all[a - 1].value, all[b - 1].value) && !repeatsPrice(all[b - 1].value, all[a - 1].value);
  // Of a new one and a settled one, the settled one is kept. What the owner
  // said yes to goes first, and then what two pages say: the profile can have
  // been filled in from one of those.
  const order = (n: number) => (isNew(n) ? 1 : inProfile(n) ? 2 : 0);
  const pairs = [...repeats, ...byWords]
    .flatMap(({ fact, keep, disagree }) =>
      stands(fact) && stands(keep) ? [{ ...(isNew(fact) ? { fact, keep } : { fact: keep, keep: fact }), disagree: disagree || differ(fact, keep) }] : []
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
