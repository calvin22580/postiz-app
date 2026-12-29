// OURS: the hard rules for a campaign ("Promote something"). Whatever the
// writer returns, each piece is kept only if every detail in it is something
// the owner told us or the business profile has, its dates and prices are the
// right way round, it doesn't rush people for no reason, and it fits the
// place it is for (Google's and Meta's own limits). A piece that fails is
// left out and the owner is told; nothing is quietly put right by guessing.
import {
  platformProblem,
  unsupportedDetails,
} from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import {
  CAPTION_PLATFORMS,
  CaptionPlatform,
  isCaptionPlatform,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { countLength } from '@gitroom/helpers/utils/count.length';
import {
  CAMPAIGN_FIELD,
  CampaignBrief,
  CampaignFact,
  CampaignMoment,
  dayInWords,
  LOOSE_DAY,
  smallPrint,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import { cleanBlogText } from '@gitroom/nestjs-libraries/ours/blog/blog.text';
import { RawCampaign } from '@gitroom/nestjs-libraries/ours/campaigns/writers/campaign.writer';
import dayjs from 'dayjs';

// Google's responsive search advert, 2026: up to 15 headlines and 4
// descriptions, shown in any order, so each has to make sense on its own.
export const GOOGLE = { headline: 30, description: 90, path: 15, headlines: 15, minHeadlines: 3, descriptions: 4, minDescriptions: 2 };
export const META = { text: 400, headline: 40, description: 30 };
export const EMAIL = { subject: 70, preview: 110, button: 25 };
export const WEBSITE = { headline: 60, text: 400 };
export const WINDOW = { headline: 40, line: 90 };

export interface CampaignPost {
  // index into the campaign's days
  moment: number;
  platform: CaptionPlatform;
  theme: string;
  text: string;
}

// The pieces the owner copies out. A null one couldn't be written safely.
export interface CampaignPieces {
  google: { headlines: string[]; descriptions: string[]; paths: string[] } | null;
  meta: { texts: string[]; headline: string; description: string } | null;
  email: { subject: string; preview: string; body: string; button: string } | null;
  website: { headline: string; text: string } | null;
  window: { headline: string; line: string; smallPrint: string } | null;
}

const text = (s: unknown) => cleanBlogText(String(s ?? ''));
const line = (s: unknown) => text(s).replace(/\s+/g, ' ');
const chars = (s: string) => [...s].length;

const MONTH = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';
const WEEKDAY = 'Mon(?:day)?|Tue(?:s(?:day)?)?|Wed(?:nesday)?|Thu(?:rs(?:day)?)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?';
// a day of the month, and not the end of a price: "£8 and 31 January"
const NTH = '(?<![£$€]\\s?|\\d[.,:]?)(3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?\\b';
// "Sunday 31 January", "31st of Jan", "January 31". Not "10.30am", and not
// the "may" of "12 may be free".
const DAY_FIRST = new RegExp(`(?:\\b(${WEEKDAY})s?,?\\s+(?:the\\s+)?)?${NTH}(?:\\s+of)?\\s+(${MONTH})\\b`, 'gi');
const MONTH_FIRST = new RegExp(`(?:\\b(${WEEKDAY})s?,?\\s+)?(?<!\\d(?:st|nd|rd|th)?(?:\\s+of)?\\s+)\\b(${MONTH})\\s+(?:the\\s+)?${NTH}(?![.:]\\d|\\s?[ap]\\.?m\\b|\\s+(?:${MONTH})\\b)`, 'gi');
// "28 to 31 January" gives two days of January
const RANGE = new RegExp(`${NTH}(\\s*(?:to|and|until|-|–)\\s*(?:(?:${WEEKDAY})\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+)(${MONTH})\\b`, 'gi');
const short = (s: string) => s.slice(0, 3).toLowerCase();

// `own`: the owner's words, where "3 may" is a date they typed in a hurry
const datesIn = (piece: string, own = false) => {
  const whole = piece.replace(RANGE, '$1 $3$2$3');
  return [
    ...[...whole.matchAll(DAY_FIRST)].map(([said, weekday, day, month]) => ({ said, weekday, day, month })),
    ...[...whole.matchAll(MONTH_FIRST)].map(([said, weekday, month, day]) => ({ said, weekday, day, month })),
  ]
    .filter(({ month }) => own || (month !== 'may' && month !== 'mar'))
    .map(({ said, weekday, day, month }) => ({
      said: said.trim(),
      weekday: weekday && short(weekday),
      key: `${Number(day)} ${short(month)}`,
    }));
};

const weekdayNear = (key: string, near: string) => {
  const year = dayjs(near).year();
  const closest = [year - 1, year, year + 1]
    .map((y) => dayjs(`${key} ${y}`))
    .filter((d) => d.isValid())
    .sort((x, y) => Math.abs(x.diff(near)) - Math.abs(y.diff(near)))[0];
  return closest && short(closest.format('dddd'));
};

// A date in a piece has to be one the facts give, on its own weekday: "10"
// and "January" may both be in the facts without 10 January being. A date the
// facts give without a weekday gets the one it falls on, nearest the campaign.
export const wrongDates = (piece: string, facts: Pick<CampaignFact, 'value'>[], b?: Pick<CampaignBrief, 'startsOn'>) => {
  const given = new Map<string, string | undefined>();
  for (const { key, weekday } of facts.flatMap((f) => datesIn(f.value, true))) {
    given.set(key, given.get(key) || weekday);
  }
  if (b) {
    for (const [key, weekday] of given) if (!weekday) given.set(key, weekdayNear(key, b.startsOn));
  }
  return datesIn(piece)
    .filter(({ key, weekday }) => !given.has(key) || (!!weekday && !!given.get(key) && weekday !== given.get(key)))
    .map(({ said }) => said);
};

const OVER = 'ends?|ending|until|till|closes?|closing|finish(?:es|ing)?|last day(?: is)?|runs? to';
const ENDS_ON = new RegExp(`(?:\\b(${WEEKDAY}|open)s?\\s+)?\\b(?:${OVER}|by|before)\\s+(?:on\\s+)?(${WEEKDAY})\\b(?!,?\\s+(?:the\\s+)?\\d)`, 'gi');
const A_DATE = `(?:(?:${WEEKDAY})s?,?\\s+)?(?:the\\s+)?(?:${NTH}(?:\\s+of)?\\s+(?:${MONTH})|(?:${MONTH})\\s+(?:the\\s+)?${NTH})\\b`;
const ENDS_DATE = new RegExp(`\\b(?:${OVER})\\s+(?:on\\s+)?${A_DATE}|${A_DATE}\\s+is\\s+(?:the|your|our)\\s+last\\s+(?:day|chance)\\b`, 'gi');

// "sat" and "sun" are ordinary words too, so a short one needs its capital
const weekdaysIn = (s: string) =>
  [...s.matchAll(new RegExp(`\\b(${WEEKDAY})s?\\b`, 'gi'))].filter(([, d]) => d.length > 4 || /^[A-Z]/.test(d)).map(([, d]) => short(d));

// "Ends Saturday", with no date, for something whose last day is a Sunday. A
// weekday the owner typed themselves ("book by Friday") is theirs to say, and
// "open Wednesday until Sunday" and "open until Sunday" are opening hours when
// the profile has those days.
const wrongLastWeekday = (piece: string, b: CampaignBrief, facts: CampaignFact[]) => {
  const theirs = weekdaysIn([b.headline, b.details, b.conditions].filter(Boolean).join('\n'));
  const known = weekdaysIn(facts.filter((f) => f.field !== CAMPAIGN_FIELD).map((f) => f.value).join('\n'));
  const last = short(dayjs(b.endsOn || b.startsOn).format('dddd'));
  return [...piece.matchAll(ENDS_ON)].some(
    ([, first, day]) =>
      short(day) !== last && !theirs.includes(short(day)) && !(first && (/^open/i.test(first) || known.includes(short(first))) && known.includes(short(day)))
  );
};

// "Offer ends Monday 11 January", when that is the day it starts: a date the
// facts have, in the wrong place. A date the owner typed themselves, or one in
// the profile, may be the end of something else ("book until 20 January").
const wrongLastDate = (piece: string, b: CampaignBrief, facts: CampaignFact[]) => {
  const keys = (s: string, own?: boolean) => datesIn(s, own).map(({ key }) => key);
  const fine = [
    ...keys(dayInWords(b.endsOn || b.startsOn)),
    ...keys([b.headline, b.details, b.conditions, ...facts.filter((f) => f.field !== CAMPAIGN_FIELD).map((f) => f.value)].filter(Boolean).join('\n'), true),
  ];
  return [...piece.matchAll(ENDS_DATE)].some(([said]) => keys(said).some((key) => !fine.includes(key)));
};

const AMOUNT = '([£$€])\\s?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
const amount = (sign: string, digits: string) => `${sign}${Number(digits.replace(/,/g, ''))}`;
const amountsIn = (piece: string, pattern = AMOUNT) =>
  [...piece.matchAll(new RegExp(pattern, 'gi'))].map((m) => amount(m[1], m[2]));
const percentsIn = (piece: string) =>
  [...piece.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|per ?cent\b)/gi)].map((m) => `${Number(m[1])}%`);
// "save £25", "£25 off", "£25 less than usual". Not "save 25%, now £75" or
// "£75, saving £25".
const SAVINGS = [
  `\\b(?:sav(?:e|es|ed|ing|ings)|discount)\\b(?:(?!\\b(?:now|at|for|from|pay|price)\\b)[^.!?£$€\\d%,;]){0,15}${AMOUNT}`,
  `${AMOUNT}\\s+(?:(?:off|less|cheaper|discount)\\b(?![- ]peak)|saving\\b(?!\\s+(?:you\\s+)?[£$€\\d]))`,
];
const savingsIn = (piece: string) => SAVINGS.flatMap((pattern) => amountsIn(piece, pattern));
// "20% off", "save 20%". Not "a 20% deposit".
const percentsOffIn = (piece: string) =>
  [
    ...piece.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|per ?cent)\s+(?:\w+\s+){0,2}(?:off|less|discount|cheaper|reduction|saving)\b/gi),
    ...piece.matchAll(/\b(?:sav(?:e|es|ing|ings)|discount|reduced|reduction)\b[^.!?\d]{0,15}(\d+(?:\.\d+)?)\s?(?:%|per ?cent\b)/gi),
  ].map((m) => `${Number(m[1])}%`);

// Discounts said in words, with the percentage that makes them true
const WORDED: [RegExp, string][] = [
  [/\bhalf[- ](?:price|off)\b/i, '50%'],
  [/\bquarter off\b/i, '25%'],
  [/\bthird off\b/i, ''],
  [/\b(?:three|3)[- ]for[- ](?:the price of[- ])?(?:two|2)\b/i, ''],
  [/\b(?:two|2)[- ]for[- ](?:one|1)\b|\bbuy (?:one|1),? get (?:one|1)\b|\bbogof\b/i, ''],
];
const NUMBER = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand';
const IN_WORDS = new RegExp(`\\b(?:${NUMBER})(?:[- ](?:${NUMBER}|and))*\\s+(?:pounds?|quid|per ?cent)\\b`, 'gi');

// Every price and percentage in a piece is one the facts give as that, and a
// saving is one the facts give as a saving: "75" being in the facts as a
// price doesn't make "75% off" or "save £75" true.
export const wrongAmounts = (piece: string, facts: Pick<CampaignFact, 'value'>[]) => {
  const given = facts.map((f) => f.value).join('\n');
  const missing = (said: string[], known: string[]) => said.filter((s) => !known.includes(s));
  return [
    ...missing(amountsIn(piece), amountsIn(given)),
    ...missing(percentsIn(piece), percentsIn(given)),
    ...missing(savingsIn(piece), savingsIn(given)).map((s) => `saving ${s}`),
    ...missing(percentsOffIn(piece), percentsOffIn(given)).map((s) => `${s} off`),
    ...WORDED.filter(([words, percent]) => words.test(piece) && !words.test(given) && !percentsOffIn(given).includes(percent)).map(
      ([words]) => piece.match(words)![0]
    ),
    ...(piece.match(IN_WORDS) || []).filter((s) => !given.toLowerCase().includes(s.toLowerCase())),
  ];
};

const WAS = `\\b(?:was|were|usually|normally|usual price|instead of|down from)\\b[^.!?£$€]{0,25}${AMOUNT}`;
const NOW = `\\b(?:now|just|only|yours for)\\s+(?:just |only )?${AMOUNT}(?!\\s+(?:off|less|cheaper|more|extra))`;
// how the old price is said without selling it: "the usual £100", "£100
// normally", "not £100", "from £100 to £75", "a £100 service for £75"
const OLD = [
  `\\b(?:was|were|usual(?:ly)?|normal(?:ly)?|regular(?:ly)?|full price|instead of|rather than|not|before|worth|(?:down|reduced|cut) from)\\b[^.!?£$€]{0,25}${AMOUNT}`,
  `${AMOUNT}[\\s,(]+(?:usually|normally|before|until now)\\b`,
  `${AMOUNT}(?=[^.!?£$€]{0,40}\\b(?:to|for|now)\\s+(?:just |only )?[£$€])`,
];
const without = (piece: string, patterns: string[]) =>
  patterns.reduce((left, pattern) => left.replace(new RegExp(pattern, 'gi'), ' '), piece);

// What the price is once the offer is over: "then it goes back to £100",
// "after that it’s £100", "after Sunday 31 January it’s £100". Not "get your
// boiler back to full health for £100".
const AGAIN = '(?:(?:the|our|its|usual|normal|full|regular|price|of)\\s+){0,4}';
const laterPrices = (endsOn?: string) => {
  const last = endsOn && dayjs(endsOn);
  const over = [
    'that',
    'the (?:offer|sale)(?: ends| is over)?',
    ...(last ? [`(?:${last.format('dddd')} )?(?:the )?${last.date()}(?:st|nd|rd|th)?(?: (?:of )?${last.format('MMM')}(?:${last.format('MMMM').slice(3)})?)?`] : []),
  ].join('|');
  return [
    `\\b(?:back(?: up)?|returns?|goes up|going up) to\\s+${AGAIN}${AMOUNT}`,
    `\\b(?:after (?:${over})|afterwards),? (?:it['’]s|it is|it['’]ll be|it will be|(?:the |our )?price (?:is|will be))\\s+${AGAIN}${AMOUNT}`,
  ];
};

// The old price sold as the new one, the other way round, or the saving sold
// as the price. An amount the owner typed themselves may be something else of
// that size (a £25 deposit).
export const pricesSwapped = (piece: string, b: Pick<CampaignBrief, 'price' | 'usualPrice'> & Partial<CampaignBrief>) => {
  if (!b.price || !b.usualPrice) return false;
  const [price, usual] = [Number(b.price), Number(b.usualPrice)];
  const saved = Math.round((usual - price) * 100) / 100;
  const numbers = (amounts: string[]) => amounts.map((s) => Number(s.slice(1)));
  const of = (pattern: string) => numbers(amountsIn(piece, pattern));
  const later = laterPrices(b.endsOn);
  const theirs = numbers(amountsIn([b.headline, b.details, b.conditions].filter(Boolean).join('\n')));
  const sold = (n: number, said: string[]) => n !== price && !theirs.includes(n) && numbers(amountsIn(without(piece, said))).includes(n);
  return (
    [WAS, ...later].some((pattern) => of(pattern).includes(price)) ||
    of(NOW).some((n) => n === usual || (n === saved && n !== price)) ||
    sold(saved, saved === usual ? [...SAVINGS, ...OLD, ...later] : SAVINGS) ||
    sold(usual, [...OLD, ...later])
  );
};

// "75 pounds" and "£75.00" are £75, wherever they are said
const inSigns = (s: string) =>
  s
    .replace(/(?<![£$€\d.,]\s?)\b(\d[\d,]*(?:\.\d{1,2})?)\s?(?:pounds?|quid)\b/gi, '£$1')
    .replace(/([£$€]\s?\d[\d,]*)\.00\b/g, '$1');

// Numbers with the money, percentages and dates taken out, so that a price of
// £100 and the 31st of January don't make "100 customers" and "31 engineers"
// true.
const bare = (s: string, own = false) =>
  datesIn(s, own)
    .reduce((left, { said }) => left.replace(said, ' '), s.replace(RANGE, '$1 $3$2$3'))
    .replace(/\b\d{1,2}(?:st|nd|rd|th)\b/gi, ' ')
    .replace(new RegExp(AMOUNT, 'gi'), ' ')
    .replace(/\d+(?:\.\d+)?\s?(?:%|per ?cent\b)/gi, ' ');
const looseNumbers = (piece: string, facts: Pick<CampaignFact, 'value'>[]) =>
  unsupportedDetails(bare(piece), facts.map((f) => ({ value: bare(f.value, true) }))).filter((s) => /^[\d.,:]+$/.test(s));

// Hurry that nothing backs up. "Last few days" is true near the end, so it is
// left to the last posts; the rest only when the owner said so themselves.
const HURRY =
  /(?<!\b(?:no need to|no|(?:don['’]t|do not) (?:need|have) to)\s)\b(?:hurry|act (?:now|fast)|don['’]t miss(?: out)?|selling fast|going fast|won['’]t last|almost gone|nearly gone|running out(?! of (?!time|space|spaces|places|stock|days))|while (?:stocks?|supplies|they) last|limited (?:time|spaces?|places|availability|stock|numbers?)|only a few (?:days|hours|left|remaining|spaces|places|to go)|few (?:left|remaining|spaces|places)|final hours|once in a lifetime)\b/gi;
const LAST_CALL = /\b(?:last chance|last call|last few days|final (?:chance|call)|(?:last|final) days?(?! (?:is|are)\b)|ending soon|ends soon)\b/gi;

export const falseHurry = (piece: string, facts: Pick<CampaignFact, 'value'>[], lastCall = false) => {
  const given = facts.map((f) => f.value.toLowerCase()).join('\n');
  const said = [...(piece.match(HURRY) || []), ...(lastCall ? [] : piece.match(LAST_CALL) || [])];
  return said.filter((s) => !given.includes(s.toLowerCase()));
};

// [Your name], {offer}: a gap nobody filled
export const GAP = /\[[^\]]*\]|\{[^}]*\}|\bxx+\b|\blorem\b/i;

// Every rule that holds for every piece. '' when it may be used.
const pieceProblem = (said: string, b: CampaignBrief, given: CampaignFact[], lastCall = false) => {
  const piece = inSigns(said);
  const facts = given.map((f) => ({ ...f, value: inSigns(f.value) }));
  const unsupported = [...unsupportedDetails(piece, facts), ...looseNumbers(piece, facts)];
  if (unsupported.length) return `not in the facts: ${unsupported.join(', ')}`;
  const dates = wrongDates(piece, facts, b);
  if (dates.length) return `wrong date: ${dates.join(', ')}`;
  if (wrongLastDate(piece, b, facts)) return 'wrong last day';
  if (wrongLastWeekday(piece, b, facts)) return 'wrong weekday';
  const amounts = wrongAmounts(piece, facts);
  if (amounts.length) return `price not in the facts: ${amounts.join(', ')}`;
  if (pricesSwapped(piece, b)) return 'prices swapped';
  const hurry = falseHurry(piece, facts, lastCall);
  if (hurry.length) return `hurry: ${hurry.join(', ')}`;
  if (LOOSE_DAY.test(piece)) return 'a day that moves';
  // "up to size XXX", when that is what the owner sells
  const gap = piece.match(GAP)?.[0].toLowerCase();
  if (gap && !facts.some((f) => f.value.toLowerCase().includes(gap))) return 'a gap';
  return '';
};

const PICTOGRAPH = /\p{Extended_Pictographic}/u;
// Google turns an advert down for shouting, tricks with punctuation, phone
// numbers in the words and "click here"
const googleProblem = (s: string, headline: boolean, facts: CampaignFact[]) => {
  if (PICTOGRAPH.test(s)) return 'emoji';
  if (/[!?.,]{2,}|[*~_^|<>•→]/.test(s) || (s.match(/!/g) || []).length > (headline ? 0 : 1)) return 'punctuation';
  if (/\bclick here\b/i.test(s)) return 'click here';
  // nine digits or more: "10.00 - 16.00" is no phone number
  if ((s.match(/\+?\d[\d\s().-]{7,}\d/g) || []).some((n) => n.replace(/\D/g, '').length > 8)) return 'phone number';
  const given = facts.map((f) => f.value).join('\n');
  const shouted = (s.match(/\b[A-Z]{4,}\b/g) || []).filter((w) => !given.includes(w));
  return shouted.length ? 'capitals' : '';
};

// Meta doesn't allow an advert that says or hints it knows something personal
// about the reader (health, money, beliefs, age).
const PERSONAL =
  /\b(?:you|your|you['’]re)\b[^.!?\n]{0,60}\b(?:overweight|obes\w+|diabet\w+|depress\w+|anxiety|anxious|disab\w+|pregnan\w+|divorced?|in debt|debts?|bankrupt\w*|criminal record|pensioners?|religio\w+|(?:are|re|aged?) over \d\d(?! (?:minutes|miles)))\b/i;

const unique = (list: string[]) => {
  const seen = new Set<string>();
  return list.filter((s) => {
    const key = s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// The small print goes under the words, above a last line of hashtags.
export const withSmallPrint = (piece: string, print: string) => {
  if (!print) return piece;
  const lines = piece.split('\n');
  const last = lines[lines.length - 1];
  if (lines.length > 1 && /^(?:\s*#[\p{L}\p{N}_]+)+\s*$/u.test(last)) {
    return `${lines.slice(0, -1).join('\n').trimEnd()}\n\n${print}\n\n${last}`;
  }
  return `${piece}\n\n${print}`;
};

// How much of a platform's limit the small print may take: a third, so a
// post on X still says something. Where a platform doesn't allow the web
// address or phone number in the conditions, its posts say where to ask.
export const printFor = (b: CampaignBrief, platform: CaptionPlatform) => {
  const max = CAPTION_PLATFORMS.find((p) => p.key === platform)!.maxLength;
  const print = smallPrint(b, Math.floor(max / 3));
  return print.length >= 20 && platformProblem(platform, print) ? smallPrint(b, 0) : print;
};

// People have to know when an event is: its first or its last day.
const saysWhen = (piece: string, b: CampaignBrief) => {
  const days = [b.startsOn, b.endsOn].filter(Boolean).map((d) => datesIn(dayInWords(d!))[0].key);
  return datesIn(piece).some(({ key }) => days.includes(key));
};

// What is left for the writer on a platform once the small print is on.
export const roomFor = (b: CampaignBrief, platform: CaptionPlatform) => {
  const max = CAPTION_PLATFORMS.find((p) => p.key === platform)!.maxLength;
  const print = printFor(b, platform);
  return max - (print ? countLength(platform, print) + 2 : 0);
};

export const checkCampaign = (
  raw: RawCampaign,
  b: CampaignBrief,
  facts: CampaignFact[],
  moments: CampaignMoment[],
  platforms: CaptionPlatform[]
): { posts: CampaignPost[]; pieces: CampaignPieces; reasons: string[] } => {
  const reasons: string[] = [];
  // why, not the words themselves, so the rules can be tuned from the log
  const drop = (what: string, reason: string) => {
    reasons.push(`${what}: ${reason}`);
    return false;
  };

  const posts: CampaignPost[] = [];
  const seen = new Set<string>();
  for (const p of raw?.posts || []) {
    const moment = Number(p?.moment);
    for (const c of p?.captions || []) {
      const platform = String(c?.platform || '');
      const what = `post ${p?.moment} ${platform || '?'}`;
      if (!Number.isInteger(moment) || !moments[moment]) {
        drop(what, 'no such day');
        continue;
      }
      if (!isCaptionPlatform(platform) || !platforms.includes(platform)) {
        drop(what, 'platform not asked for');
        continue;
      }
      if (seen.has(`${moment}:${platform}`)) {
        drop(what, 'twice');
        continue;
      }
      const written = text(c?.text);
      const ready = withSmallPrint(written, printFor(b, platform));
      const problem =
        pieceProblem(written, b, facts, moments[moment].role === 'last') ||
        // people have to know when an event is; an offer's last day is in the
        // small print
        (b.kind === 'event' && !saysWhen(written, b) ? 'no date' : '') ||
        platformProblem(platform, ready);
      if (problem) {
        drop(what, problem);
        continue;
      }
      seen.add(`${moment}:${platform}`);
      posts.push({ moment, platform, theme: line(p?.theme).slice(0, 120), text: ready });
    }
  }
  posts.sort((x, y) => x.moment - y.moment || platforms.indexOf(x.platform) - platforms.indexOf(y.platform));

  // short lines, checked one by one: a bad one is left out, the rest stay
  const lines = (list: unknown, what: string, max: number, rule: (s: string) => string = () => '') =>
    unique(
      (Array.isArray(list) ? list : []).map(line).filter((s) => {
        if (!s) return false;
        const problem = chars(s) > max ? 'length' : pieceProblem(s, b, facts) || rule(s);
        return problem ? drop(what, problem) : true;
      })
    );
  const one = (s: unknown, what: string, max: number, rule?: (s: string) => string) => lines([s], what, max, rule)[0] || '';

  const name = facts.find((f) => f.field === 'businessName')?.value || '';
  const headlines = unique([
    ...lines(raw?.google?.headlines, 'google headline', GOOGLE.headline, (s) => googleProblem(s, true, facts)),
    ...(name && chars(name) <= GOOGLE.headline && !googleProblem(name, true, facts) ? [name] : []),
  ]).slice(0, GOOGLE.headlines);
  // Google's rules hold for the owner's own conditions too
  const terms = smallPrint(b, GOOGLE.description);
  const print = googleProblem(terms, false, facts) ? smallPrint(b, 0) : terms;
  const descriptions = [
    // first, and pinned there by the owner: the only line sure to be shown
    ...(print ? [print] : []),
    ...lines(raw?.google?.descriptions, 'google description', GOOGLE.description, (s) => googleProblem(s, false, facts)),
  ].slice(0, GOOGLE.descriptions);
  const google =
    headlines.length >= GOOGLE.minHeadlines && descriptions.length >= GOOGLE.minDescriptions
      ? {
          headlines,
          descriptions,
          paths: lines(raw?.google?.paths, 'google path', GOOGLE.path, (s) => (/^[\p{L}\p{N}-]+$/u.test(s) ? '' : 'path')).slice(0, 2),
        }
      : null;

  const whole = smallPrint(b);
  const metaTexts = unique(
    (raw?.meta?.texts || []).map(text).filter((s) => {
      if (!s) return false;
      const problem = chars(s) > META.text ? 'length' : pieceProblem(s, b, facts) || (PERSONAL.test(s) ? 'personal' : '');
      return problem ? drop('meta text', problem) : true;
    })
  );
  const metaHeadline = one(raw?.meta?.headline, 'meta headline', META.headline, (s) => (PERSONAL.test(s) ? 'personal' : ''));
  const meta =
    metaTexts.length && metaHeadline
      ? {
          texts: metaTexts.slice(0, 3).map((s) => withSmallPrint(s, whole)),
          headline: metaHeadline,
          description: one(raw?.meta?.description, 'meta description', META.description),
        }
      : null;

  const subject = one(raw?.email?.subject, 'email subject', EMAIL.subject);
  const emailBody = (raw?.email?.paragraphs || []).map(text).filter(Boolean).join('\n\n');
  const emailProblem = chars(emailBody) < 60 || chars(emailBody) > 2000 ? 'length' : pieceProblem(emailBody, b, facts);
  if (emailProblem) drop('email', emailProblem);
  const email =
    subject && !emailProblem
      ? {
          subject,
          preview: one(raw?.email?.preview, 'email preview', EMAIL.preview),
          body: withSmallPrint(emailBody, whole),
          button: one(raw?.email?.button, 'email button', EMAIL.button),
        }
      : null;

  const websiteHeadline = one(raw?.website?.headline, 'website headline', WEBSITE.headline);
  const websiteText = one(raw?.website?.text, 'website text', WEBSITE.text);
  const windowHeadline = one(raw?.window?.headline, 'window headline', WINDOW.headline);
  const windowLine = one(raw?.window?.line, 'window line', WINDOW.line);

  return {
    posts,
    pieces: {
      google,
      meta,
      email,
      website: websiteHeadline && websiteText ? { headline: websiteHeadline, text: withSmallPrint(websiteText, whole) } : null,
      window: windowHeadline ? { headline: windowHeadline, line: windowLine, smallPrint: whole } : null,
    },
    reasons,
  };
};
