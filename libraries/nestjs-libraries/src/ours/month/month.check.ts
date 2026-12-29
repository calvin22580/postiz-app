// OURS: the checks our own code makes on a hands-off month, whoever wrote it.
// The rules that keep a post honest and postable are the weekly captions' own
// (groundCaptions), and stricter on details, but a post may be advice alone;
// breaking one is "hard": the post is fixed or left out.
// The rest look across the whole month for what makes a page dull or gives
// away a machine: they are sent back to the editor, never used to drop a post.
// This file has no server imports, because the Managed Agents version runs it
// inside its own sandbox (makers/managed.month.maker.ts).
import {
  platformRulesProblem,
  unsupportedDetails,
  withoutCitedDates,
} from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { LEARNED_FIELD, longDate, SEASONAL_FIELD } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { UK_OCCASIONS } from '@gitroom/nestjs-libraries/ours/seasonal/uk.calendar';
import {
  drawingsNamed,
  ART_COLOURS,
  cardsOf,
  dateOfDay,
  Month,
  MonthCard,
  MONTH_DAYS,
  MONTH_FOLLOWED,
  MONTH_FORMATS,
  MONTH_HELD,
  MONTH_IDEAS,
  MONTH_KINDS,
  MONTH_QUESTIONS,
  MONTH_SHAPES,
  MONTH_TIMES,
  MonthFact,
  MonthIdea,
  MonthPastPost,
  MonthPhoto,
  monthPlatform,
  MonthPlatform,
  MonthRefusal,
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
  // the posts that go with it when it is left out: a video takes all of its own
  posts?: string[];
}

// Something a piece says that came from neither the business nor its plan: a
// public fact the writer knew. True or not, the owner is told it is there.
export interface MonthOutside {
  key: string;
  says: string;
}

export interface MonthRules {
  facts: MonthFact[];
  platforms: MonthPlatform[];
  photos?: MonthPhoto[];
  // the business's own earlier posts: what they do is never a fault
  pastPosts?: MonthPastPost[];
  // posts the owner turned down before
  refused?: MonthRefusal[];
  // posts of ours that went down well before
  liked?: string[];
  // the month's first Monday, YYYY-MM-DD
  from: string;
}

const VIDEO_MIN_SECONDS = 8;
const VIDEO_MAX_SECONDS = 35;
const VIDEO_MAX_SCENES = 8;
// about three words a second is comfortable to read over a moving picture
const WORDS_A_SECOND = 3;
const PICTURE_WORDS_MAX = 60;
// the share of a month's ideas that give the reader something: 8 of 14
const GIVING = 0.55;
// how many of a helpful month's ideas are people and jokes, and how many are
// about what the business does or sells
const LIFE = 4;
const SELLING = 5;
// how many cards and first scenes of a month may ask a question
const ASKING_CARDS = 3;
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

// CAP Code 3.18: a price to the public has VAT in it
// https://www.asa.org.uk/advice-online/compulsory-costs-and-charges-vat.html
// "£120 + VAT", "ex. VAT", "VAT is extra", and never "payroll plus VAT returns"
const VAT_LEFT_OFF =
  /(?:\+|\b(?:plus|before|without|net of|not includ(?:ing|ed?)|do(?:es)?(?:n['’]?t| not) include|ex(?:c(?:l(?:ud(?:es?|ing|ed)|usive of)?)?)?))[\s.(-]*VAT\b(?! (?:returns?|registration|registered|numbers?|bills?|quarters?|records?|help|advice|is due))|\bVAT(?: is|['’]s)? (?:extra|excluded|added|to be added|on top|not included)\b/i;
const VAT_IN = /\binc(?:l(?:ud(?:es?|ing|ed)|usive of)?)?[\s.]*VAT\b|\bVAT(?: is|['’]s)? included\b/i;

// A word that limits what comes straight after it in a fact ("maturing
// whiskey", "up to 40 guests", "selected boots").
const LIMITED =
  /\b(up to|selected|most|some|certain|maturing|ageing|pre-?order|upcoming)\s+(?:of |the |our |your |these |an? )*(?:(£?\d[\d.,]*%?|two|three|four|five|six|seven|eight|nine|ten|twelve)(?:\s+([\p{L}'’]+))?|([\p{L}'’]{4,}))/giu;
// and the words that say nothing about what is limited
const SMALL_WORDS = ['date', 'from', 'have', 'into', 'just', 'like', 'more', 'only', 'over', 'people', 'that', 'them', 'they', 'things', 'this', 'time', 'times', 'were', 'when', 'will', 'with'];

// Facts that say how to reach a business, and ones that say where and when it
// is there. Everything else is what it sells, does or is proud of.
const REACH_FIELDS = ['phone', 'email', 'address', 'socialLinks', 'website'];
const PLACE_FIELDS = ['businessName', 'location', 'serviceArea', 'openingHours', 'audience', SEASONAL_FIELD];

// how people say it without giving a number or an address
const WAYS_IN = /\b(?:(?:our|the) (?:website|online shop)|(?:ring|call|email|message|phone|visit|ask) us|(?:give|drop) us an? (?:ring|call|line|email|message)|(?:pop|drop|come) in\b|link in (?:our |the )?bio)/i;

const cardText = (card: MonthCard) => [card.words, ...card.points].filter(Boolean).join('\n');

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) || [];

const pairsOf = (s: string) => {
  const w = wordsOf(s);
  return new Set(w.slice(1).map((x, i) => `${w[i]} ${x}`));
};

const sentences = (s: string) => s.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

const withoutTags = (s: string) =>
  s
    .replace(/#\S+/g, '')
    .replace(/\s{3,}/g, (gap) => [' ', '\n', '\n\n'][Math.min(2, gap.split('\n').length - 1)])
    .trim();

const share = (posts: string[], has: (post: string) => boolean) => posts.filter(has).length / Math.max(1, posts.length);

// "…open late tonight! Rowan", "…what a week - Nadia"
const SIGNED = /(?:[.!?…"”]|\s[-–])\s*[-–]?\s*(?!\p{L}+day$|(?:Thanks|Sorry|Hurry|Enjoy|Cheers)$)\p{Lu}\p{Ll}{2,}$/u;
const unsigned = (post: string) => {
  const words = withoutTags(post);
  return SIGNED.test(words) ? words.replace(/\s*[-–]?\s*\p{Lu}\p{Ll}+$/u, '') : words;
};

// "Five Ways To Keep A Puppy Busy": a headline for an article that isn't there.
// Names have their capitals anywhere: the ones in the facts, a title in quotes
// and a list of them.
const isHeadline = (post: string, names = new Set<string>()) => {
  const first = withoutTags(post).split('\n')[0].replace(/["“][^"”]*["”]/g, ' ');
  const words = (first.match(/[\p{L}'’]+/gu) || []).filter((w) => w.length > 3 && !names.has(w));
  const capitals = words.filter((w) => /^\p{Lu}\p{Ll}/u.test(w));
  return words.length > 3 && first.split(',').length < 3 && capitals.length > words.length * 0.75;
};

// The habits of a writer with many clients, which every business would share.
const STAND_INS = /\b(?:some|every|no)body\b|\bsomeone\b|\bno one\b/i;
const JOINED_WITH_SO = /(?<!\bor )\bso (?:i|we|you|he|she|it|they|there|the|this|that['’]s|if|when|your|our|my)\b|[,;] so (?!that|far|much|many|long|good|close)\p{L}/iu;

// "Open till 9 tonight", "we're in from 12 tomorrow"
const OPEN_TIMES = /\b(?:open|here|in|close[ds]?|shut)\b[^.!?\n]{0,25}\b(?:till|until|from)\s+(?:about\s+)?\d|\d\s?[ap]m\s?(?:till|until|to|-|–)\s?\d|\d (?:till|until) \d/i;
const EVENING = /\b(?:tonight|this evening|(?:dark|cold) (?:night|evening))\b/i;
const ONE_FOR = /(?:^|[.!?…]\s+|\n)one (?:for|to)\b/i;
// "That's the salt." after the fact it explains
const THATS = /(?:^|[.!?…]\s+|\n)that['’]s\b/i;
const EXPLAINS = /\b(?:because|so|which|that['’]s)\b/i;
// a last sentence this short is there to land
const LAST = 7;

// steps, or a list
const LISTED = /^\s*(?:\d+[.)]|[-•*✅])\s*\S.*\n+\s*(?:\d+[.)]|[-•*✅])/m;

const oneSentence = (post: string) => sentences(unsigned(post)).length === 1;

// a post this short is a remark, not a caption
const SHORT = 12;
const isShort = (post: string) => wordsOf(unsigned(post)).length <= SHORT;

// How a business types, counted in its own earlier posts. Told only to "sound
// like them", a writer tones down whatever isn't tidy.
// How lively its typing is goes with a business from channel to channel. The
// rest belongs to the channel it was counted on, and how short a post is also
// depends on what the business is followed for.
const HABITS: { what: string; has: (post: string) => boolean; tags?: number; voice?: boolean; length?: boolean; onlyTold?: boolean }[] = [
  { what: 'have an emoji', has: (p) => /\p{Extended_Pictographic}/u.test(p), voice: true },
  { what: 'have a hashtag', has: (p) => /(?:^|\s)#\w/.test(p), tags: 1 },
  { what: 'have an exclamation mark', has: (p) => p.includes('!'), voice: true },
  { what: 'ask something in the first line', has: (p) => p.split('\n')[0].includes('?') },
  { what: 'have two or more emoji', has: (p) => (p.match(/\p{Extended_Pictographic}/gu) || []).length > 1 },
  { what: 'have three or more hashtags', has: (p) => (p.match(/(?:^|\s)#\w/g) || []).length > 2, tags: 3 },
  { what: 'are one sentence and nothing more', has: oneSentence, length: true },
  { what: `are ${SHORT} words or fewer`, has: isShort, length: true },
  { what: 'explain themselves ("because", "so", "which", "that’s")', has: (p) => EXPLAINS.test(p) },
  { what: `end on a sentence of ${LAST} words or fewer, with at least two before it`, has: (p) => sentences(unsigned(p)).length > 2 && wordsOf(sentences(unsigned(p)).pop()!).length <= LAST },
  { what: 'end without a full stop or other mark', has: (p) => !/[.!?…]["'”’)]*$/.test(unsigned(p)) },
  // never asked for back: a month can't sign a name the facts don't give
  { what: 'are signed with a first name', has: (p) => SIGNED.test(withoutTags(p)), onlyTold: true },
];
// fewer than this say nothing about a habit
const ENOUGH_POSTS = 6;
// the shortest post any channel takes
const SHORTEST = 20;

// Fourteen of the business's earlier posts, evenly from the shortest to the
// longest: one to model each idea on. Told only how posts are on average, a
// writer makes every one of them average.
export const modelsOf = (posts: MonthPastPost[] = []) => {
  if (posts.length < ENOUGH_POSTS) return [];
  const byLength = posts
    .map((p, i) => ({ number: i + 1, length: unsigned(p.text).length, words: wordsOf(unsigned(p.text)).length }))
    // nothing can be typed like a post that is only emoji and hashtags, and
    // nothing should be typed like a headline
    .filter((p) => p.words > 2 && p.length >= SHORTEST && !isHeadline(posts[p.number - 1].text))
    .sort((a, b) => a.length - b.length);
  const count = Math.min(MONTH_IDEAS, byLength.length);
  return Array.from({ length: count }, (_, i) => byLength[Math.floor(((i + 0.5) * byLength.length) / count)].number).sort((a, b) => a - b);
};

// how many ideas may share a model: two, because nobody has fourteen earlier
// posts that all suit this month, and more when there are few models
export const ideasPerModel = (models: number[]) => Math.max(2, Math.ceil(MONTH_IDEAS / Math.max(1, models.length)));

// Its habits on each channel enough of its posts came from, or on all of them
// together when no channel has enough.
export const habitsOf = (posts: MonthPastPost[] = []) => {
  if (posts.length < ENOUGH_POSTS) return [];
  const from = (platform?: MonthPlatform) => posts.filter((p) => p.platform === platform);
  const channels = [...new Set(posts.map((p) => p.platform))].filter((platform) => from(platform).length >= ENOUGH_POSTS);
  return (channels.length ? channels : [undefined]).flatMap((platform) => {
    const own = (channels.length ? from(platform) : posts).map((p) => p.text);
    const on = platform ? `on ${monthPlatform(platform)?.label || platform}, ` : '';
    const lengths = own.map((p) => p.length).sort((a, b) => a - b);
    return [
      ...HABITS.map(({ what, has }) => `${on}${own.filter(has).length} of ${own.length} ${what}`),
      `${on}half are shorter than ${lengths[Math.floor(lengths.length / 2)]} characters`,
    ];
  });
};

const factsOf = (ids: string[], rules: MonthRules) =>
  rules.facts.filter((f) => ids.includes(f.id));

// The owner approves a month in one press, so its details are held to more
// than a weekly caption's: a price is a currency and an amount together, and a
// phone number, a handle or a link counts only whole, or as the front page of
// the business's own site.
const MONEY = /([£€$])\s?(\d[\d,]*(?:\.\d+)?)(k|m|bn)?\b|\b(\d[\d,]*(?:\.\d+)?)\s?(pounds|quid|pence|ps?)\b(?!\.m)/gi;
const PERCENT = /\d+(?:\.\d+)?\s?(?:%|per ?cent\b)/gi;
const UNDER_TWENTY = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen)';
const TENS = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const HUNDREDS = '(?:hundred|thousand|grand)';
const MONEY_WORDS = new RegExp(
  '\\b(?:half[- ]price|two for one|2 for 1|bogof|money off|(?:a |one )?(?:third|quarter|half|fifth|tenth) off|tenner|fiver|(?:no|without|free of) charge|' +
    `(?:(?:${UNDER_TWENTY}[- ])?${HUNDREDS}[- ](?:and )?)*(?:(?:${TENS}[- ])?${UNDER_TWENTY}|${TENS}|(?:${UNDER_TWENTY}[- ])?${HUNDREDS})[- ](?:pounds?|quid|pence|per ?cent))\\b`,
  'gi'
);
// "two pounds" is no part of "twenty-two pounds"
const NOT_OF_MORE = `(?<!${TENS}[- ]|${HUNDREDS}[- ](?:and )?|\\b(?!one)${UNDER_TWENTY}[- ](?=${HUNDREDS}))`;
const NUMBERS = /\d+(?:[.,:]\d+)*/g;
const PHONES = /(?<!\d)(?:(?:\+44\s?(?:\(0\)\s?)?|0044\s?|\(?0)\d(?:[\s()-]{0,2}\d){8,9}|\+(?!44)\d(?:[\s()-]{0,2}\d){7,13})(?!\d)/g;
const EMAILS = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g;
const LINKS = /(?:https?:\/\/)?\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi;
const HANDLES = /(?<![\w.@])@[\w.]{2,}/g;
const TRADE_BODIES = /\b(?:gas safe|niceic|napit|fensa|oftec|trustmark|checkatrade|which\? trusted|chartered|registered(?! with\b)|dbs)\b/gi;
// being registered for VAT, or as a company, says nothing about a trade
const FOR_VAT = /\bvat[- ]registered\b|\bregistered for vat\b/gi;
const AS_COMPANY = /\bregistered (?:office|address|company (?:no|number))\b|(?<=(?:^|[^\p{L}\p{N} ]\s*|\b(?:company|business|ltd|limited|plc|llp|is|are) ))registered in (?:england|scotland|wales|northern ireland|the uk)\b/gimu;
// everyday phrases that hold a word the weekly check takes for a claim
const EVERYDAY = /\bfeel free\b|\b(?:which|what) (?:nights?|evenings?|days?|dates?|times?) (?:is|are) free\b|\bfirst sale of the day\b|\b(?:good|great) deal (?:of|more|less|better|easier)\b/gi;

// "£35" is "£35.00", a fact about sales knows what a sale is, and work
// with a guarantee is guaranteed
const roundPrices = (s: string) => s.replace(/([£€$]\s?\d[\d,]*)\.00\b/g, '$1');
const otherForms = (s: string) =>
  [s, s.replace(/\bsales\b/gi, 'sale'), s.replace(/\bguarantees?\b/gi, 'guaranteed'), s.replace(/\bguaranteed\b/gi, 'guarantee')].join(' | ');

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’']/g, "'");
const all = (s: string, pattern: RegExp) => s.match(pattern) || [];
const amounts = (s: string) =>
  [...s.matchAll(MONEY)].map(({ 0: found, 1: sign, 2: amount, 3: thousands, 4: plainAmount, 5: unit, index }) => ({
    found,
    at: index!,
    key: `${sign || '£'}${Number((amount || plainAmount).replace(/,/g, '')) / (/^p/.test(unit || '') && unit !== 'pounds' ? 100 : 1)}${thousands || ''}`,
  }));
const numberKey = (n: string) => n.replace(/,(?=\d{3})/g, '').replace(/[,:]/g, '.');
const linkKey = (l: string) => l.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[.,;:!?)\]}'"/]+$/, '');
const handleKey = (h: string) => h.replace(/^@/, '').replace(/\.+$/, '');
// the numbers that stand on their own: "£25" says nothing about 25 years
const bareNumbers = (s: string) =>
  all([PHONES, MONEY, PERCENT, EMAILS, LINKS].reduce((left, pattern) => left.replace(pattern, ' '), s), NUMBERS);
// "1." and "2." at the start of their lines only number a list. One on its own
// is a number like any other ("1️⃣ place left").
const LIST_NUMBER = /^[ \t]*(?:[-•*][ \t]*)?(?:step[ \t]+(\d{1,2})[.):]?|(\d{1,2})[.)])(?=\s)|^[ \t]*(\d{1,2})\uFE0F?\u20E3/gim;
const withoutListNumbers = (s: string) => {
  const found = [...s.matchAll(LIST_NUMBER)].map(([, ...n]) => Number(n.slice(0, 3).find(Boolean)));
  // the place in its list of each number that is one more than the last
  const places = found.reduce<number[]>((all, n, i) => [...all, n === 1 ? 1 : n === (all[i - 1] || NaN) + 1 ? n : 0], []);
  let i = -1;
  return s.replace(LIST_NUMBER, (marker) => (i++, places[i] > 1 || (places[i] && places[i + 1] > 1) ? ' ' : marker));
};
const localPhone = (n: string) => n.replace(/\D/g, '').replace(/^(?:44|0044)0?/, '0');
// "Shrove Tuesday (Pancake Day)" goes by either name
const namesOf = (occasion: string) => occasion.split(/\s*[()]\s*/).filter(Boolean);
const occasionNames = UK_OCCASIONS.flatMap((o) => namesOf(o.name));

// The text without the phone numbers the facts give, however they are spaced.
const withoutPhones = (text: string, facts: MonthFact[]) =>
  facts
    .flatMap((f) => all(f.value, PHONES))
    .map((n) => localPhone(n).slice(1).split('').join('[\\s().-]*'))
    .reduce((s, digits) => s.replace(new RegExp(`(?<!\\d)(?:\\+?44[\\s().-]*0?|0)[\\s().-]*${digits}(?!\\d)`, 'g'), ' '), text);

// Opening hours are written "08:00-17:00" and said "from 8" and "5pm".
const TIMES = /(?<![\d.:£$€])(\d{1,2})(?:[:.](\d{2}))?(?:\s?([ap])\.?m\b\.?)?(?![\d%])/gi;
const BEFORE_A_TIME = /(?:\b(?:open|from|until|till|til|by|before|after|at|to)\s|\d\s?[–-]\s?)$/i;
const AFTER_A_TIME = /^\s*(?:$|[.,;:!?)\n–-]|(?:on|today|tomorrow|tonight|every|each|and|or|to|till|until|this|most|in the|weekdays|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?)\b)/i;
const timeOf = (hour: string, minutes = '00', half = '') => ({
  clock: `${Number(hour) % 12}.${minutes}`,
  half: half.toLowerCase() || (/^0/.test(hour) ? 'a' : Number(hour) > 12 ? 'p' : ''),
});
const timesIn = (s: string) => {
  const times = [...s.matchAll(TIMES)].filter(([, , minutes, half]) => minutes || half);
  // "10:00-16:00" is written on the 24-hour clock, so its 10:00 is the morning
  const by24 = times.some(([, hour, , half]) => !half && (/^0/.test(hour) || Number(hour) > 12));
  return times
    .map(([, hour, minutes, half]) => ({ hour, half, ...{ time: timeOf(hour, minutes, half) } }))
    .map(({ hour, half, time }) => (by24 && !half ? { ...time, half: Number(hour) < 12 ? 'a' : 'p' } : time));
};

// The text without the times the facts give, however they are said.
const withoutTimes = (text: string, facts: MonthFact[]) => {
  const known = facts.flatMap((f) => timesIn(f.value));
  return text.replace(TIMES, (found, hour, minutes, half, at) => {
    const isTime = minutes || half || (BEFORE_A_TIME.test(text.slice(0, at)) && AFTER_A_TIME.test(text.slice(at + found.length)));
    const said = timeOf(hour, minutes, half);
    return isTime && known.some((k) => k.clock === said.clock && (!k.half || !said.half || k.half === said.half)) ? ' ' : found;
  });
};

const looseDetails = (text: string, facts: MonthFact[]) => {
  const known = plain(facts.map((f) => f.value).join('\n'));
  const problems: string[] = [];
  const need = (found: string, ok: boolean) => ok || problems.push(found.trim());

  let rest = plain(text);
  // whatever phone numbers the facts give are already taken out
  const phones = all(known, PHONES).map(localPhone);
  for (const n of all(rest, PHONES)) need(n, phones.includes(localPhone(n)));

  const prices = new Set(amounts(known).map((a) => a.key));
  for (const { found, key } of amounts(rest)) need(found, prices.has(key));
  // "20 per cent" is "20%", and "5%" is no part of "15%"
  const percents = all(known, PERCENT).map(parseFloat);
  for (const found of all(rest, PERCENT)) need(found, percents.includes(parseFloat(found)));
  for (const found of all(rest, MONEY_WORDS)) need(found, new RegExp(`${NOT_OF_MORE}${found}`).test(known));
  for (const pattern of [FOR_VAT, AS_COMPANY]) {
    for (const found of all(rest, pattern)) need(found, !!all(known, pattern).length);
    rest = rest.replace(pattern, ' ');
  }
  const trade = known.replace(FOR_VAT, ' ').replace(AS_COMPANY, ' ');
  for (const found of all(rest, TRADE_BODIES)) need(found, trade.includes(found));

  for (const found of all(rest, /\bguarantees\b/gi)) need(found, known.includes(found.slice(0, -1)));

  const emails = new Set(all(known, EMAILS));
  for (const e of all(rest, EMAILS)) need(e, emails.has(e));
  rest = rest.replace(EMAILS, ' ');
  const links = all(known.replace(EMAILS, ' '), LINKS).map(linkKey);
  // the front page of its own site counts too ("example.co.uk" for
  // "www.example.co.uk/shop"), but not of a site it only has a page on
  const name = wordsOf(facts.filter((f) => f.field === 'businessName').map((f) => f.value.replace(/['’]/g, '')).join(' ')).filter((w) => w.length > 3);
  const home = links.map((l) => l.split('/')[0]).filter((host) => name.some((w) => host.includes(w)));
  for (const l of all(rest, LINKS)) need(l, links.includes(linkKey(l)) || home.includes(linkKey(l)));
  const handles = new Set([...all(known, HANDLES).map(handleKey), ...links.map((l) => l.split('/').pop())]);
  for (const h of all(rest, HANDLES)) need(h, handles.has(handleKey(h)));

  const numbers = new Set(bareNumbers(known).map(numberKey));
  for (const n of bareNumbers(rest)) need(n, numbers.has(numberKey(n)));

  const bare = (s: string) => ` ${plain(s).replace(/'/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  for (const name of occasionNames) need(name, !bare(text).includes(bare(name)) || bare(known).includes(bare(name)));
  return problems;
};

// "Next Tuesday" in the owner's news is a date the post may spell out: the
// first one after it was written, or the one after that for "Tuesday week".
const datesNamed = (f: MonthFact) =>
  Array.from({ length: 8 }, (_, n) => n).flatMap((n) => {
    const date = dateOfDay(f.trueFrom!, n);
    const day = longDate(date).split(' ')[0];
    const short = [3, 4, 5].map((length) => day.slice(0, length)).join('|');
    // written on a Tuesday, "next Tuesday" is a week away and any other is today
    const next = new RegExp(`\\bnext (?:${day}|${short})\\b`, 'gi');
    const said = n === 0 ? f.value.replace(next, ' ') : n === 7 ? all(f.value, next).join(' ') : f.value;
    // "sat" and "sun" are words too, so a short name needs its capital or a "next"
    if (!new RegExp(`\\b${day}s?\\b|\\b(?:next|this|on) (?:${short})\\b`, 'i').test(said) && !new RegExp(`\\b(?:${short})\\b`).test(said)) return [];
    const later = new RegExp(`\\bweek on (?:${day}|${short})\\b|\\b(?:${day}|${short}) week\\b`, 'i').test(said);
    return [{ label: '', date: dateOfDay(date, later ? 7 : 0) }];
  });

// Details no fact supports on the day the piece goes out, in one piece of
// wording. A UK date's own name and day count only where it is cited.
const detailProblems = (text: string, idea: MonthIdea, ids: string[], rules: MonthRules): string[] => {
  const goesOut = dateOfDay(rules.from, idea.day);
  const used = factsOf([...idea.factIds, ...ids], rules);
  const cited = [
    // under each of its names, however the apostrophe is typed
    ...used
      .filter((f) => f.date && f.date >= goesOut)
      .flatMap((f) => namesOf(f.label).flatMap((name) => ['’', "'", ''].map((mark) => ({ label: name.replace(/[’']/g, mark), date: f.date })))),
    ...used.filter((f) => f.trueFrom).flatMap(datesNamed),
  ];
  // "before the 25th" is a cited date too, once the post has named the day
  const undated = cited
    .filter(({ label }) => label && plain(text).includes(plain(label.replace(/\s*\(.*?\)/g, ''))))
    .reduce(
      (s, { date }) => s.replace(new RegExp(`\\bthe ${Number(date!.slice(8))}(?:st|nd|rd|th)(?=\\s*(?:[.,;:!?)\\n]|$))`, 'gi'), ' '),
      withoutCitedDates(text, cited)
    );
  const words = roundPrices(withoutListNumbers(undated).replace(EVERYDAY, ' '));
  const details = (given: MonthFact[]) => {
    const facts = given.map((f) => ({ ...f, value: otherForms(roundPrices(f.value)) }));
    const rest = withoutTimes(withoutPhones(words, facts), facts);
    return [...new Set([...unsupportedDetails(rest, facts), ...looseDetails(rest, facts)].map((d) => d.toLowerCase()))];
  };
  // a learned fact counts only where it is listed, as in caption.grounding.ts:
  // one's price must never pass for another's
  const known = rules.facts.filter((f) => f.field !== SEASONAL_FIELD);
  const facts = known.filter((f) => f.field !== LEARNED_FIELD || used.includes(f));
  const nowhere = details(known);
  const never = details(facts);
  const unlisted = never.filter((d) => !nowhere.includes(d));
  const today = details(
    facts.filter((f) => (!f.trueUntil || f.trueUntil >= goesOut) && (!f.trueFrom || f.trueFrom <= goesOut))
  ).filter((d) => !never.includes(d));
  return [
    ...(nowhere.length ? [`not in the facts: ${nowhere.join(', ')}`] : []),
    ...(unlisted.length ? [`only in a fact that isn't listed for it, so list that fact if it is about this, or leave out: ${unlisted.join(', ')}`] : []),
    ...(today.length ? [`not true on ${goesOut}, the day it goes out: ${today.join(', ')}`] : []),
  ];
};

// Facts a piece lists that can't be used on the day it goes out. A UK date is
// looked forward to, or marked on the day, never afterwards.
const datedProblems = (idea: MonthIdea, ids: string[], rules: MonthRules): string[] => {
  const goesOut = dateOfDay(rules.from, idea.day);
  return factsOf(ids, rules).flatMap((f) =>
    f.date && f.date < goesOut
      ? [`goes out after ${f.label}`]
      : f.trueUntil && f.trueUntil < goesOut
      ? [`uses ${f.id}, which is true only until ${f.trueUntil}`]
      : f.trueFrom && f.trueFrom > goesOut
      ? [`uses ${f.id}, which nobody knows before ${f.trueFrom}`]
      : []
  );
};

// The facts of an idea that it can use on the day it goes out.
export const usableThen = (idea: MonthIdea, ids: string[], rules: MonthRules) =>
  ids.filter((id) => !datedProblems(idea, [id], rules).length);

// The owner's photos an idea uses before anybody has them.
const photosTooSoon = (idea: MonthIdea, rules: MonthRules) =>
  (rules.photos || []).filter(
    ({ id, trueFrom }) => trueFrom && trueFrom > dateOfDay(rules.from, idea.day) && cardsOf(idea).some((c) => c.photoId === id)
  );

// Words that limit a fact, and got lost on the way into a post about it.
const limitProblems = (text: string, ids: string[], rules: MonthRules): string[] => {
  const said = plain(text).replace(/pre-order/g, 'preorder');
  const has = (words: string) => new RegExp(`(?<![\\p{L}\\p{N}.,])${words.replace(/[.+]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(said);
  return factsOf(ids, rules).flatMap((f) =>
    [...plain(f.value).matchAll(LIMITED)]
      .filter(([, limit, number, counted, thing]) => {
        // a price or a share is the same one whatever it is counted in
        const same = number ? has(number) && (/[£%]/.test(number) || !counted || has(counted)) : !SMALL_WORDS.includes(thing) && has(thing);
        return same && !has(limit.replace('-', ''));
      })
      .map(([whole]) => `${f.id} says "${whole}", and the post leaves the limit out: put it back, or say something else`)
  );
};

const vatOf = (s: string) => (VAT_LEFT_OFF.test(s) ? 'off' : VAT_IN.test(s) ? 'in' : '');
const statements = (s: string) => s.split(/\n+|(?<=[!?;])\s+|(?<=\.)\s+(?!VAT)/i);
// Each price in a text, and what is said about its VAT: beside it, or else in
// its sentence.
const pricesIn = (text: string) =>
  statements(roundPrices(text)).flatMap((s) => {
    const found = amounts(s);
    return found.map(({ key, at, found: price }, i) => ({ key, price, vat: vatOf(s.slice(at + price.length, found[i + 1]?.at)) || vatOf(s) }));
  });
// "Prices exclude VAT", or "+ VAT" on a line of its own
const allWithoutVat = (text: string) =>
  statements(text).some((s) => vatOf(s) === 'off' && !amounts(s).length && (/\b(?:prices?|rates?|fees?|charges|quotes?|costs?)\b/i.test(s) || wordsOf(s).length < 4));

// A price a post gives with VAT left off, or one that its facts leave it off,
// which would go out as if it were the whole of what people pay.
const vatProblems = (text: string, rules: MonthRules): string[] => {
  const facts = rules.facts.filter((f) => f.field !== SEASONAL_FIELD).map((f) => f.value);
  const known = facts.flatMap(pricesIn);
  const never = facts.some(allWithoutVat);
  const whole = known.filter((p) => p.vat === 'in').map((p) => p.key);
  const off = known.filter((p) => p.vat === 'off' || (never && !whole.includes(p.key))).map((p) => p.key);
  const left = pricesIn(text).filter((p) => p.vat === 'off' || (!p.vat && allWithoutVat(text)) || (off.includes(p.key) && !whole.includes(p.key)));
  return [...new Set(left.map((p) => p.price))].map((price) => `gives ${price} with VAT left off: leave the price out and ask for it with VAT in`);
};

const pieceProblems = (idea: MonthIdea, rules: MonthRules, before: { said: Set<string>; problem: string; never: boolean }[]): MonthProblem[] => {
  const problems: MonthProblem[] = [];
  const add = (part: string, problem: string, hard: boolean) =>
    problems.push({
      key: pieceKey(idea, part), problem, hard,
      ...(part === VIDEO_KEY && { posts: idea.posts.map((p) => pieceKey(idea, p.platform)) }),
    });

  // half the words of an earlier post is a second try at it, and nearly all of
  // them is the same post, which can't go out when it was turned down
  const pieces = [...idea.posts.map((p) => [p.platform, p.text]), [idea.picture ? PICTURE_KEY : VIDEO_KEY, cardsOf(idea).map(cardText).join('\n')]];
  for (const [part, words] of before.length ? pieces : []) {
    const said = pairsOf(words);
    for (const b of before) {
      const again = [...b.said].filter((pair) => said.has(pair)).length / Math.max(1, b.said.size);
      // "Morning all!" turned down is no reason to refuse a post that opens with it
      const most = b.said.size > 4 || said.size <= b.said.size * 2;
      if (again > 0.5) add(part, `says much the same as ${b.problem}`, b.never && most && again > 0.8);
    }
  }

  for (const [part, words] of pieces) {
    for (const problem of vatProblems(words, rules)) add(part, problem, true);
  }

  // an idea nobody wrote anything for would vanish without a word
  if (!idea.posts.length) {
    for (const platform of idea.platforms.length ? idea.platforms : rules.platforms) add(platform, 'has no post: write it', true);
  }

  for (const post of idea.posts) {
    const info = monthPlatform(post.platform);
    const broken = !info
      ? 'bad platform'
      : !rules.platforms.includes(post.platform)
      ? 'platform not in this month'
      : info.videoOnly && idea.format !== 'video'
      ? 'this platform only takes videos'
      : info.noVideo && idea.format === 'video'
      ? 'this platform takes no videos'
      : info.needsPicture && idea.format === 'text'
      ? 'this platform needs a picture'
      : platformRulesProblem(info, post.text);
    if (broken) {
      add(post.platform, broken === 'length' ? (post.text.length < SHORTEST ? `too short: a post needs at least ${SHORTEST} characters` : `too long: at most ${info!.maxLength} characters`) : broken, true);
    }
    // words alone have no card to check the idea's own facts on
    const ids = idea.format === 'text' ? [...new Set([...idea.factIds, ...post.factIds])] : post.factIds;
    for (const problem of [...detailProblems(post.text, idea, post.factIds, rules), ...datedProblems(idea, ids, rules)]) {
      add(post.platform, problem, true);
    }
    for (const problem of limitProblems(post.text, post.factIds, rules)) add(post.platform, problem, false);
    for (const [ahead, word] of [[0, 'today'], [1, 'tomorrow']] as const) {
      const [day, number] = longDate(dateOfDay(rules.from, idea.day + ahead)).split(' ');
      // "Friday to Sunday", "Friday week" and "Friday 15" are other days
      const other = `(?:to|and|or|week|next|after)\\b|(?:the )?(?!${number}(?!\\d))\\d`;
      if (new RegExp(`\\b(?:on|this|is|come|by) ${day}\\b(?! (?:${other}))`, 'i').test(post.text)) {
        add(post.platform, `says ${day}, which is ${word} when it goes out`, false);
      }
    }
    for (const [pattern, what] of MACHINE_WORDING) {
      if (pattern.test(post.text) && !rules.pastPosts?.some((p) => pattern.test(p.text))) add(post.platform, what, false);
    }
  }

  const cardProblems = (part: string, cards: MonthCard[]) => {
    for (const problem of [...detailProblems(cards.map(cardText).join('\n'), idea, idea.factIds, rules), ...datedProblems(idea, idea.factIds, rules)]) {
      add(part, problem, true);
    }
    if (cards.some((c) => c.points.length > POINTS_MAX || c.points.some((p) => p.length > POINT_LENGTH_MAX))) {
      add(part, `a list on a card has at most ${POINTS_MAX} lines of ${POINT_LENGTH_MAX} characters`, true);
    }
    if (cards.some((c) => c.photoId && c.points.length)) {
      add(part, 'has a card with a photo and a list, and the photo is not shown', false);
    }
  };

  for (const { id, trueFrom } of photosTooSoon(idea, rules)) {
    add(idea.picture ? PICTURE_KEY : VIDEO_KEY, `uses ${id}, which nobody has before ${trueFrom}`, true);
  }

  if (idea.picture) {
    cardProblems(PICTURE_KEY, [idea.picture]);
    if (idea.picture.words.length > PICTURE_WORDS_MAX) {
      add(PICTURE_KEY, `the words on the picture are over ${PICTURE_WORDS_MAX} characters`, true);
    }
  }

  if (idea.format === 'video') {
    const seconds = idea.scenes.reduce((sum, s) => sum + s.seconds, 0);
    if (idea.scenes.length < 3 || idea.scenes.length > VIDEO_MAX_SCENES || seconds < VIDEO_MIN_SECONDS || seconds > VIDEO_MAX_SECONDS) {
      add(VIDEO_KEY, `needs 3 to ${VIDEO_MAX_SCENES} scenes and ${VIDEO_MIN_SECONDS} to ${VIDEO_MAX_SECONDS} seconds in all (it has ${idea.scenes.length} and ${seconds})`, true);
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
  const [x, y] = [pairsOf(a), pairsOf(b)];
  const both = [...x].filter((p) => y.has(p)).length;
  return both / Math.max(1, Math.min(x.size, y.size));
};

// The month read as a follower of one channel would, in date order.
const wholeMonthProblems = (month: Month, rules: MonthRules): MonthProblem[] => {
  const problems: MonthProblem[] = [];
  const add = (key: string, problem: string) => problems.push({ key, problem, hard: false });
  const ideas = [...month.ideas].sort((a, b) => a.day - b.day);
  const past = (rules.pastPosts || []).length < ENOUGH_POSTS ? [] : rules.pastPosts!;
  // its own posts on one channel, or all of them when too few came from there
  const onItsOwn = (platform: MonthPlatform) => past.filter((p) => !p.platform || p.platform === platform);
  const enough = (platform: MonthPlatform) => past.length && onItsOwn(platform).length >= ENOUGH_POSTS;
  const forHelp = month.followedFor === 'help';

  if (ideas.length < MONTH_IDEAS) add('month', `has ${ideas.length} ideas, not ${MONTH_IDEAS}`);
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
    // people soon tire of being asked which side they are on, and some pages
    // are nearly all one-liners
    if (by.length > Math.max(key === 'opinion' ? 1 : 4, key === 'line' ? share(past.map((p) => p.text), oneSentence) * ideas.length : 0)) add('month', `${by.length} ideas have the shape "${key}"`);
  }
  for (const [i, idea] of ideas.slice(1).entries()) {
    if (idea.shape === ideas[i].shape) add('month', `${ideas[i].id} and ${idea.id} follow each other with the same shape ("${idea.shape}")`);
  }

  // each idea is typed like an earlier post of its own
  if (past.length) {
    const models = modelsOf(past);
    const by = new Map<number, MonthIdea[]>();
    for (const idea of ideas) by.set(idea.like, [...(by.get(idea.like) || []), idea]);
    const others = models.length ? ideas.filter((i) => !models.includes(i.like)) : [];
    if (others.length) add('month', `${others.map((i) => i.id).join(', ')} don't say which of the models they are typed like`);
    for (const [number, same] of by) {
      if (models.includes(number) && same.length > ideasPerModel(models)) add('month', `${same.map((i) => i.id).join(', ')} are all typed like earlier post ${number}`);
    }
    // a page people go to for help says what they came for, however long that is
    for (const idea of forHelp ? [] : ideas.filter((i) => models.includes(i.like))) {
      const model = past[idea.like - 1];
      const theirs = wordsOf(unsigned(model.text)).length;
      for (const p of idea.posts.filter((x) => !monthPlatform(x.platform)!.videoOnly && (!model.platform || model.platform === x.platform))) {
        const ours = wordsOf(unsigned(p.text)).length;
        // half as long again is still the same kind of post, and so is one
        // that fills a channel with less room. One line is meant to be short
        if (ours > theirs * 1.5 + 4 || (ours < theirs * 0.4 && idea.shape !== 'line' && p.text.length < monthPlatform(p.platform)!.maxLength * 0.7)) {
          add(pieceKey(idea, p.platform), `has ${ours} words; earlier post ${idea.like}, which it is typed like, has ${theirs}`);
        }
      }
    }
  }

  // a month people enjoy still has to be about the business
  const used = new Set(ideas.flatMap((i) => [...i.factIds, ...i.posts.flatMap((p) => p.factIds)]));
  const points = rules.facts.filter((f) => ![...REACH_FIELDS, ...PLACE_FIELDS].includes(f.field));
  const about = ideas.filter((i) =>
    factsOf([...i.factIds, ...i.posts.flatMap((p) => p.factIds)], rules).some((f) => ![...REACH_FIELDS, SEASONAL_FIELD].includes(f.field))
  );
  if (about.length < MONTH_IDEAS * 0.5) add('month', `only ${about.length} of ${ideas.length} ideas use a fact about the business`);
  const unused = points.filter((f) => !used.has(f.id));
  if (unused.length && points.length <= MONTH_IDEAS) {
    add('month', `no post uses: ${unused.map((f) => f.id).join(', ')}, which is right for anything held for the owner`);
  }

  const passed = rules.facts.filter((f) => f.field === SEASONAL_FIELD && !used.has(f.id));
  if (passed.length) add('month', `no idea uses these UK dates, which is fine for any that don't suit its customers: ${passed.map((f) => f.label).join(', ')}`);

  // what happened to the owner is the best thing in the month, while it is new
  const news = rules.facts.filter((f) => f.trueFrom && f.trueFrom <= dateOfDay(rules.from, MONTH_DAYS - 1));
  const tells = (i: MonthIdea, f: MonthFact) => [...i.factIds, ...i.posts.flatMap((p) => p.factIds)].includes(f.id);
  for (const f of news) {
    const first = ideas.find((i) => tells(i, f));
    if (!first) add('month', `no post uses ${f.id}, the owner's news, which is right only when it is for us alone, can't be announced yet or is held for the owner`);
    const start = f.trueFrom! > rules.from ? f.trueFrom! : rules.from;
    if (first && dateOfDay(rules.from, first.day) > dateOfDay(start, 1)) {
      add('month', `${f.id} is the owner's news from ${f.trueFrom}, and is first told on ${dateOfDay(rules.from, first.day)}: too late for something that happened, fine for something on sale`);
    }
  }

  // people act on a last day when they have heard about it more than once
  for (const f of rules.facts.filter((x) => x.trueUntil && x.trueUntil > dateOfDay(rules.from, 2) && x.trueUntil <= dateOfDay(rules.from, MONTH_DAYS + 6))) {
    const by = ideas.filter((i) => tells(i, f));
    // news small enough for one channel is told once
    if (f.trueFrom && by.length === 1 && by[0].posts.length === 1) continue;
    if (by.length > 1) {
      if (!by.some((i) => i.factIds[0] === f.id)) add('month', `${f.id} ends on ${f.trueUntil}, and ${by.map((i) => i.id).join(' and ')} only mention it; if people have to act on it, that day needs a post of its own`);
      continue;
    }
    add('month', `${f.id} ends on ${f.trueUntil}, and ${by.length ? `only ${by[0].id}` : 'no idea'} mentions it; twice is better if people have to act on it`);
  }

  const giving = ideas.filter((i) => i.gives).length;
  if (ideas.length >= 6 && giving < ideas.length * GIVING) add('month', `${giving} of ${ideas.length} ideas give the reader something to use, answer, book or look forward to; aim for ${Math.ceil(MONTH_IDEAS * GIVING)} of ${MONTH_IDEAS}`);

  const parts = new Set(ideas.map((i) => i.time));
  if (ideas.length >= 6 && parts.size < 3) add('month', `everything goes out in the ${[...parts].join(' or the ')}`);

  const tips = ideas.filter((i) => i.kind === 'useful' || i.kind === 'answer');
  const enoughTips = forHelp ? 5 : 4;
  if (tips.length > enoughTips) add('month', `${tips.length} ideas are advice; ${enoughTips} are enough`);
  const anyones = tips.filter((i) => !about.includes(i));
  if (anyones.length) add('month', `advice that starts from nothing this business does, sells or knows: ${anyones.map((i) => i.id).join(', ')}`);
  // a page of nothing but tips and services is a manual
  const life = ideas.filter((i) => i.kind === 'people' || i.kind === 'chat');
  if (forHelp && ideas.length >= MONTH_IDEAS && life.length < LIFE) add('month', `${life.length} ideas are about people or only for talking; at least ${LIFE} keep a page of help worth following`);
  // an owner looks for their own business in the month
  const selling = ideas.filter((i) => ['service', 'how', 'invite'].includes(i.kind));
  if (forHelp && ideas.length >= MONTH_IDEAS && selling.length < SELLING) add('month', `${selling.length} ideas are about what the business does or sells; an owner looks for at least ${SELLING}`);
  const asking = ideas.filter((i) => cardsOf(i)[0]?.words.includes('?'));
  if (asking.length > ASKING_CARDS) add('month', `${asking.length} pictures and videos start with a question (${asking.map((i) => i.id).join(', ')}); ${ASKING_CARDS} are enough`);
  for (const [i, idea] of ideas.slice(1).entries()) {
    if (tips.includes(idea) && tips.includes(ideas[i])) add('month', `${ideas[i].id} and ${idea.id} are advice one after the other`);
  }

  // the same few words for a service or a place, post after post
  const everyIdea = ideas.map((i) => i.posts.map((p) => wordsOf(p.text).join(' ')).join(' | '));
  const trade: string[] = wordsOf(rules.facts.filter((f) => ['businessName', 'whatTheyDo'].includes(f.field)).map((f) => f.value).join(' '));
  const phrases = new Set(
    rules.facts.filter((f) => ![...REACH_FIELDS, SEASONAL_FIELD, 'businessName', 'whatTheyDo'].includes(f.field)).flatMap((f) => {
      const w = f.value.replace(EMAILS, ' ').replace(LINKS, ' ').match(/[\p{L}\p{N}'’]+/gu) || [];
      return w
        .slice(2)
        .map((x, i) => [w[i], w[i + 1], x])
        // a name can only be said one way
        .filter((three) => three.some((y) => !trade.includes(y.toLowerCase())) && three.filter((y) => /^\p{Lu}/u.test(y)).length < 2)
        .map((three) => three.join(' ').toLowerCase());
    })
  );
  const worn = [...phrases]
    .map((phrase) => ({ phrase, count: everyIdea.filter((p) => ` ${p} `.includes(` ${phrase} `)).length }))
    .filter((x) => x.count > 2);
  for (const { phrase, count } of worn) add('month', `"${phrase}" is in ${count} ideas`);

  // a turn of phrase of ours, post after post, that nobody there would type
  const known = [...rules.facts.map((f) => f.value), ...past.map((p) => p.text)].map((t) => ` ${wordsOf(t).join(' ')} `).join('|');
  const runs = new Map<string, number>();
  for (const idea of ideas) {
    const said = idea.posts.flatMap((p) => sentences(withoutTags(p.text))).flatMap((sentence) => {
      const w = wordsOf(sentence);
      return w.slice(2).map((x, i) => `${w[i]} ${w[i + 1]} ${x}`);
    });
    for (const run of new Set(said)) runs.set(run, (runs.get(run) || 0) + 1);
  }
  const ours = [...runs].filter(([run, count]) => count > 2 && !known.includes(` ${run} `));
  for (const [run, count] of ours) {
    // "in from 12" is the end of "we're in from"
    if (ours.some(([other]) => other !== run && other.endsWith(` ${run.split(' ').slice(0, 2).join(' ')}`))) continue;
    add('month', `"${run}" is in ${count} ideas${past.length ? ' and in none of its own posts' : ''}`);
  }

  const uses = new Map<string, string[]>();
  for (const idea of ideas) {
    for (const f of factsOf(idea.factIds.slice(0, 1), rules).filter((f) => f.field !== SEASONAL_FIELD)) uses.set(f.id, [...(uses.get(f.id) || []), idea.id]);
  }
  for (const [id, by] of uses) {
    if (by.length > 2) add('month', `${by.join(', ')} all lead with the same fact (${id})`);
    const [first, second] = by.map((x) => ideas.find((i) => i.id === x)!);
    const fact = factsOf([id], rules)[0];
    // a day that is nearly here is a reason to say it again
    if (by.length === 2 && second.day - first.day < 7 && !fact.trueUntil && !fact.trueFrom) add('month', `${by.join(' and ')} lead with the same fact in the same week (${id})`);
  }

  for (const { id } of rules.photos || []) {
    const by = ideas.filter((idea) => cardsOf(idea).some((c) => c.photoId === id)).map((idea) => idea.id);
    if (by.length > 2) add('month', `${by.join(', ')} all use the same photo (${id})`);
  }

  // the first word of a fact has a capital whatever it is
  const names = new Set(rules.facts.flatMap((f) => f.value.replace(/^\W*[\p{L}'’]+/u, '').match(/\p{Lu}[\p{L}'’]+/gu) || []));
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
      const copy = posts.slice(0, i).find((p) => shareOfWords(withoutTags(p.text), withoutTags(post.text)) > 0.4);
      if (copy) add(post.key, `says much the same as ${copy.key}`);
    });
    // too much of one thing, unless the business does it as often itself
    const own = (enough(platform) ? onItsOwn(platform) : past).map((p) => p.text);
    const often = (what: string, limit: number, has: (post: string) => boolean) => {
      const by = posts.filter((p) => has(p.text));
      if (posts.length >= 6 && by.length > posts.length * Math.max(limit, share(own, has))) {
        add('month', `${by.length} of ${posts.length} posts on ${platform} ${what}`);
      }
    };
    often('end with a question', 1 / 4, (p) => withoutTags(p).endsWith('?'));
    often('open with a line on its own and then a gap', 1 / 3, (p) => /^[^\n]{1,90}\n\s*\n/.test(withoutTags(p)));
    const info = monthPlatform(platform)!;
    for (const { what, has, tags, voice, length, onlyTold } of own.length && posts.length >= 6 && !info.videoOnly ? HABITS : []) {
      const [ours, theirs] = [posts.filter((p) => has(p.text)).length, own.filter(has).length];
      if (onlyTold || (length && forHelp) || (!voice && !enough(platform)) || (tags && tags > (info.maxHashtags ?? tags))) continue;
      // something they do now and then is missed as much as something they always do
      if (Math.abs(ours / posts.length - theirs / own.length) > 1 / 4 || (!ours && theirs / own.length > 1 / 10)) {
        add('month', `${ours} of ${posts.length} posts on ${platform} ${what}; ${theirs} of ${own.length} of its own do`);
      }
    }
    // their own short posts are no excuse here
    const short = posts.filter((p) => isShort(p.text)).length;
    if (forHelp && !info.videoOnly && posts.length >= 6 && short > posts.length / 4) {
      add('month', `${short} of ${posts.length} posts on ${platform} are ${SHORT} words or fewer, and people come to this page for the useful part`);
    }
    const endings = new Map<string, number>();
    for (const post of posts) {
      const ending = wordsOf(sentences(withoutTags(post.text)).slice(1).pop() || '').slice(0, 2).join(' ');
      if (ending) endings.set(ending, (endings.get(ending) || 0) + 1);
    }
    for (const [ending, count] of endings) {
      if (count > 2) add('month', `${count} of ${posts.length} posts on ${platform} finish with a sentence that starts "${ending}"`);
    }
    often('start by saying what isn’t so', 1 / 4, (p) => /\b(?:no|not|nothing|nobody|never|none|without|\w+n['’]t|cannot)\b/i.test(p.split(/\s+/).slice(0, 4).join(' ')));
    const reach = rules.facts
      .filter((f) => REACH_FIELDS.includes(f.field))
      .map((f) => (f.field === 'website' ? linkKey(f.value.trim()).split('/')[0] : f.value.split(',')[0]));
    const saysHow = (p: string) => reach.some((r) => p.includes(r)) || WAYS_IN.test(p);
    const told = posts.filter((p) => saysHow(p.text));
    if (posts.length >= 10 && reach.length && told.length < 2 && (!own.length || share(own, saysHow) > 0.1)) {
      add('month', `${told.length} of ${posts.length} posts on ${platform} say how to get in touch or where to come`);
    }
    often('give a way to get in touch', 1 / 3, (p) => reach.some((r) => p.includes(r)));
    often('give a price', 1 / 2, (p) => /[£€$]\s?\d/.test(p));
    often('start with "if"', 1 / 5, (p) => /^if\b/i.test(p));
    often('talk about "someone", "everybody" or "nobody"', 1 / 6, (p) => STAND_INS.test(p));
    often('join what they say with "so"', 1 / 5, (p) => JOINED_WITH_SO.test(p));
    often('say when somebody is in or open', 1 / 6, (p) => OPEN_TIMES.test(p));
    often('are about tonight or the evening', 1 / 6, (p) => EVENING.test(p));
    often('have a sentence that starts "One for" or "One to"', 1 / 10, (p) => ONE_FOR.test(p));
    often('explain what they have just said with a sentence that starts "That’s"', 1 / 10, (p) => THATS.test(p));
    if (!info.videoOnly) often('are over 80 words with no steps or list in them', 1 / 4, (p) => wordsOf(withoutTags(p)).length > 80 && !LISTED.test(p));
    for (const p of posts.filter((x) => isHeadline(x.text, names))) add(p.key, 'is typed like a headline, with no article to click');
    if (ideas.length >= MONTH_IDEAS && !info.videoOnly && posts.length < 10) add('month', `only ${posts.length} posts on ${platform}`);
  }

  for (const idea of ideas) {
    const without = idea.platforms.filter((p) => !idea.posts.some((x) => x.platform === p));
    if (without.length && idea.posts.length) add('month', `${idea.id} has no post for ${without.join(' or ')}`);
    const words = wordsOf(idea.picture?.words || '').join(' ');
    for (const post of idea.posts) {
      if (words && wordsOf(post.text.split('\n')[0]).join(' ').startsWith(words)) add(pieceKey(idea, post.platform), 'starts with the words that are on its picture');
    }
    idea.posts.forEach((post, i) => {
      const twin = idea.posts.slice(0, i).find((p) => shareOfWords(withoutTags(p.text), withoutTags(post.text)) > 0.6);
      if (twin) add(pieceKey(idea, post.platform), `is nearly a copy of its ${twin.platform} version`);
    });
  }
  return problems;
};

export const monthProblems = (month: Month, rules: MonthRules): MonthProblem[] => {
  const before = [
    ...(rules.refused || []).map((r) => ({ text: r.text, problem: `a post that was turned down: ${r.why}`, never: true })),
    ...(rules.liked || []).map((text) => ({ text, problem: 'a post they have already had', never: false })),
  ]
    .map((b) => ({ ...b, said: pairsOf(withoutTags(b.text)) }))
    // "Morning all!" is a greeting, not a post
    .filter((b) => b.said.size > (b.never ? 0 : 4));
  return [...month.ideas.flatMap((idea) => pieceProblems(idea, rules, before)), ...wholeMonthProblems(month, rules)];
};

// Pieces that still break a hard rule are taken out: a post on its own, a
// picture's words (its drawing stays, and its photo unless it is too soon for
// it), or a whole video idea, because its posts lean on it.
export const withoutPieces = (month: Month, keys: Set<string>, rules: MonthRules): Month => ({
  ...month,
  ideas: month.ideas
    .filter((idea) => !keys.has(pieceKey(idea, VIDEO_KEY)))
    .map((idea) => ({
      ...idea,
      ...(idea.picture && keys.has(pieceKey(idea, PICTURE_KEY))
        ? {
            factIds: usableThen(idea, idea.factIds, rules),
            picture: { ...idea.picture, words: '', points: [], photoId: photosTooSoon(idea, rules).length ? '' : idea.picture.photoId },
          }
        : {}),
      posts: idea.posts.filter((p) => !keys.has(pieceKey(idea, p.platform))),
    }))
    .filter((idea) => idea.posts.length),
});

// The first says no more than the second: "in Berlin" and "in 1977" are two
// facts, and "in Berlin in 1977" says them both.
const saidIn = (says: string, by: string) => {
  const [x, y] = [says, by].map((s) => new Set(wordsOf(s).filter((w) => !['a', 'an', 'the'].includes(w))));
  return [...x].every((w) => y.has(w));
};

// What the posts say that the business never told us goes with their idea, once
// each, for the owner to read before they approve.
export const withOutside = (month: Month, outside: MonthOutside[]): Month => ({
  ...month,
  ideas: month.ideas.map((idea) => ({
    ...idea,
    added: outside
      .filter((o) => o.key === idea.id || o.key.startsWith(`${idea.id}:`))
      .map((o) => o.says.trim())
      .reduce<string[]>(
        (said, says) => ([idea.advice, ...said].some((x) => saidIn(says, x)) ? said : [...said.filter((x) => !saidIn(x, says)), says]),
        []
      ),
  })),
});

// The doubts about what is left of a month. What the Checker said came from us,
// but couldn't place, goes with them, so that the owner still sees it.
export const doubtsLeft = (month: Month, gone: Set<string>, doubts: MonthProblem[], outside: MonthOutside[]): MonthProblem[] => [
  ...doubts.filter((d) => !gone.has(d.key) && (d.key === 'month' || month.ideas.some((i) => d.key.split(':')[0] === i.id))),
  ...outside.filter((o) => o.key === 'month').map((o) => ({ key: o.key, problem: `We say this in a post, and it didn’t come from you: ${o.says}`, hard: false })),
];

const ART_TAGS = ['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'];
const ART_NUMBERS = [
  'd', 'points', 'transform', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'stroke-width', 'opacity', 'fill-opacity',
];
const ART_WORDS: Record<string, string[]> = {
  'stroke-linecap': ['round', 'butt', 'square'],
  'stroke-linejoin': ['round', 'miter', 'bevel'],
};
const ART_MAX_LENGTH = 12_000;
// far outside the canvas: a huge line takes the image library minutes to draw
const ART_MAX_NUMBER = 2000;

const own = (known: object, name: string) => Object.prototype.hasOwnProperty.call(known, name);
const allUnder = (s: string, most: number) => all(s, /\d*\.?\d+(?:e[-+]?\d+)?/gi).every((n) => Number(n) <= most);

// The drawing, rebuilt from the shapes, numbers and colour names we know.
// Everything else in it is left behind: no text, images, links or styles. Nor
// are dashes, or shapes blown up, which can take minutes to draw.
export const artShapes = (raw: string, colours: Record<string, string>) => {
  const open: string[] = [];
  let body = '';
  for (const [, close, tag, attributes, self] of raw.slice(0, ART_MAX_LENGTH).matchAll(/<(\/?)([a-z]+)([^<>]*?)(\/?)>/gi)) {
    if (!ART_TAGS.includes(tag)) continue;
    if (close) {
      if (open[open.length - 1] === tag) body += `</${open.pop()}>`;
      continue;
    }
    // in either kind of quotes: some models write the single ones
    const kept = [...attributes.matchAll(/([a-z0-9-]+)\s*=\s*(["'])([^]*?)\2/gi)].flatMap(([, name, , value]) => {
      if (name === 'fill' || name === 'stroke') {
        const colour = value === 'none' ? 'none' : own(colours, value) && colours[value];
        return colour ? [`${name}="${colour}"`] : [];
      }
      if (ART_NUMBERS.includes(name)) {
        const blownUp = /matrix|skew/i.test(value) || !all(value, /scale\([^)]*/gi).every((scale) => allUnder(scale, 1));
        return !blownUp && allUnder(value, ART_MAX_NUMBER) && /^[-+.,\d\sa-z()]*$/i.test(value) ? [`${name}="${value}"`] : [];
      }
      return own(ART_WORDS, name) && ART_WORDS[name].includes(value) ? [`${name}="${value}"`] : [];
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

// characters nobody can see, which the image library can't draw
const UNSEEN = /[\u0000-\u0009\u000B-\u001F\u007F\u200B\u2060\uFEFF]/g;
// A cut in the middle of an emoji leaves half of it, and the database refuses
// a whole month for that.
export const cutTo = (value: string, max: number) => value.slice(0, max).replace(/\p{Cs}/gu, '');
const text = (value: unknown, max = 5000) =>
  cutTo((typeof value === 'object' ? '' : String(value ?? '')).replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim(), max);
const line = (value: unknown) => text(value, 200).replace(/\s+/g, ' ');
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

// Whatever a maker returned, in our own shape: unknown kinds, formats, facts
// and days outside the month are put right or left out, never trusted.
export const readMonth = (raw: any, rules: MonthRules): Month => {
  const known = new Set(rules.facts.map((f) => f.id));
  const ids = (value: unknown) => [...new Set(list(value).map(String).filter((id) => known.has(id)))];
  const photos = new Set((rules.photos || []).map((p) => p.id));
  const card = (c: any): MonthCard => ({
    words: line(c?.words),
    points: list(c?.points).map(line).filter(Boolean),
    ordered: c?.ordered === true,
    art: text(c?.art, 200),
    photoId: photos.has(String(c?.photoId)) ? String(c.photoId) : '',
  });
  const taken = new Set<string>();
  const ownId = (id: string, n: number): string => {
    const free = /^[\w-]+$/.test(id) && !taken.has(id) ? id : `i${String(n + 1).padStart(2, '0')}`;
    if (taken.has(free)) return ownId('', n + MONTH_DAYS);
    taken.add(free);
    return free;
  };
  const ideas = list(raw?.ideas)
    .slice(0, MONTH_DAYS)
    .filter((i) => Number.isInteger(i?.day) && i.day >= 0 && i.day < MONTH_DAYS)
    .sort((a, b) => a.day - b.day)
    .map((i, n): MonthIdea => {
      const format = MONTH_FORMATS.find((f) => f === i.format) || 'text';
      const allowed = platformsFor(format, rules.platforms);
      const chosen = allowed.filter((p) => list(i.platforms).includes(p));
      const platforms = chosen.length ? chosen : allowed;
      return {
        id: ownId(text(i.id, 20), n),
        day: i.day,
        kind: MONTH_KINDS.find((k) => k.key === i.kind)?.key || 'useful',
        shape: MONTH_SHAPES.find((s) => s.key === i.shape)?.key || 'plain',
        time: MONTH_TIMES.find((t) => t.key === i.time)?.key || 'teatime',
        like: Number.isInteger(i.like) && rules.pastPosts?.[i.like - 1] ? i.like : 0,
        title: text(i.title, 120),
        angle: text(i.angle, 600),
        gives: text(i.gives, 200),
        format,
        platforms,
        factIds: ids(i.factIds),
        advice: text(i.advice, 600),
        photoWish: text(i.photoWish, 200),
        picture: format === 'picture' ? card(i.picture) : null,
        scenes:
          format === 'video'
            ? list(i.scenes).map((s) => ({ ...card(s), seconds: Math.max(1, Math.round(Number(s?.seconds) || 0)) }))
            : [],
        posts: platforms.flatMap((platform) => {
          const post = list(i.posts).find((p) => p?.platform === platform && text(p?.text));
          return post ? [{ platform, text: text(post.text), factIds: ids(post.factIds) }] : [];
        }),
      };
    });
  return {
    followedFor: MONTH_FOLLOWED.find((f) => f.key === text(raw?.followedFor).toLowerCase())?.key || 'help',
    voice: list(raw?.voice).map((v) => text(v, 400)).filter(Boolean).slice(0, 10),
    ideas,
    drawings: list(raw?.drawings)
      .map((d) => ({ shows: text(d?.shows, 200), svg: text(d?.svg, 20_000) }))
      .filter((d) => d.shows && d.svg),
    held: list(raw?.held)
      .map((h) => ({ what: text(h?.what, 200), needs: text(h?.needs, 400) }))
      .filter((h) => h.what && h.needs)
      .slice(0, MONTH_HELD),
    questions: list(raw?.questions).map((q) => text(q, 400)).filter(Boolean).slice(0, MONTH_QUESTIONS),
  };
};
