// OURS: "Promote something". One thing the owner wants people to know about
// (an offer, an event, something new, quiet days to fill) becomes a whole
// campaign: dated posts, a Google advert, a Facebook and Instagram advert, an
// email and words for the website and the window. This file holds what isn't
// left to the writer: what the owner told us as facts, which days the posts
// go out, and the small print (the last day and the conditions).
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  CaptionFact,
  CaptionPlatform,
  scheduledFor,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';

dayjs.extend(utc);
dayjs.extend(timezone);

export const CAMPAIGN_KINDS = ['offer', 'event', 'new', 'quiet'] as const;
export type CampaignKind = (typeof CAMPAIGN_KINDS)[number];

export const HEADLINE_MAX = 90;
export const DETAILS_MAX = 600;
export const CONDITIONS_MAX = 160;
export const PRICE_MAX = 12;
export const LINK_MAX = 300;
// a campaign longer than this is several campaigns, and what started longer
// ago than this isn't new
const LONGEST_DAYS = 60;
// how far ahead a campaign can be planned
const FURTHEST_DAYS = 180;

// What the owner told us, as they typed it. Dates are calendar dates
// (YYYY-MM-DD) in the organisation's time zone.
export interface CampaignBrief {
  kind: CampaignKind;
  // the thing itself, in one line
  headline: string;
  details?: string;
  // the full price a customer pays, and what it usually costs, in pounds and
  // pence without a sign ("45", "7.50")
  price?: string;
  usualPrice?: string;
  // the owner said the usual price is what it really sold for
  usualPriceReal?: boolean;
  startsOn: string;
  endsOn?: string;
  // who can have it, how many there are, what doesn't count
  conditions?: string;
  link?: string;
}

// The owner's words are facts for this campaign: their own claims about their
// own business, like the news they give for a blog post.
export const CAMPAIGN_FIELD = 'campaign';
// the fact on a campaign's post that holds the small print it went out with
export const SMALL_PRINT_ID = 'campaign.smallPrint';
export type CampaignFact = Omit<CaptionFact, 'field'> & {
  field: CaptionFact['field'] | typeof CAMPAIGN_FIELD;
};

// "Sunday 10 January": how a date is said everywhere in a campaign. The year
// is left out: nothing runs for longer than two months.
export const dayInWords = (date: string) => dayjs(date).format('dddd D MMMM');

// What the owner is told when they can't have another one yet.
export const campaignsUsedMessage = (limit: number, trial: boolean) => {
  const many = `${limit} ${limit === 1 ? 'campaign' : 'campaigns'}`;
  return trial
    ? limit
      ? `Your free trial comes with ${many}. You can have more once your paid plan starts.`
      : 'You can have campaigns written once your paid plan starts.'
    : `You’ve had ${many} in the last 30 days, which is as many as we can write for now.`;
};

// What a business's own prices are in: pounds, unless OURS_DEFAULT_CURRENCY
// says otherwise (as OURS_DEFAULT_TIMEZONE does for times).
export const campaignCurrency = () => process.env.OURS_DEFAULT_CURRENCY || 'GBP';

export const money = (amount: string, currency = campaignCurrency()) => {
  const value = Number(amount);
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
};

// What the customer saves, worked out here so the writer never does sums. A
// percentage is given only when it is a whole number.
const saving = (price: string, usual: string) => {
  const pence = Math.round(Number(usual) * 100) - Math.round(Number(price) * 100);
  const percent = (pence / Math.round(Number(usual) * 100)) * 100;
  return `The customer saves ${money((pence / 100).toFixed(2))}${Number.isInteger(percent) ? `, which is ${percent}% off` : ''}.`;
};

// Money off, in the owner's own words: "20% off haircuts on weekdays", "was
// £30, now £20", "3 for 2", "our Boxing Day sale". Not "tickets on sale now",
// "£5 off-peak", "no discounts", "a table for two for one night" or what a
// customer saves on something else ("cut your bills, saving £200 a year").
const MONEY = '[£$€]\\s?\\d[\\d.,]*';
const FEW = 'one|two|three|four|five|six|\\d';
const MONEY_OFF = new RegExp(
  [
    '\\d\\s?(?:%|per ?cent)\\s+(?:off|less|discount|cheaper|reduction)',
    `(?:${MONEY}|\\bmoney)[\\s-]+(?:off|less|cheaper|cash ?back)\\b(?![- ]peak)`,
    `\\bsav(?:e|es|ing|ings)\\b[^.!?\\n£$€\\d]{0,15}(?:${MONEY}|\\d+\\s?(?:%|per ?cent))(?![\\d.,]|\\s+(?:a|per|each|every) (?:year|month|week))`,
    `\\b(?:was|were|usually|normally|instead of|rather than|down from|(?:reduced|cut|slashed)(?: from| to| by)?)\\s+${MONEY}`,
    '\\b(?:reduced|cut|slashed|half) prices?\\b|\\bprices? (?:cuts?|reduced|slashed)\\b',
    '\\b(?:half|third|quarter)[- ](?:price|off)\\b(?![- ](?:peak|road))',
    '(?<!\\b(?:no|not|never|without)\\s(?:\\w+\\s)?)\\bdiscount(?:s|ed)?\\b',
    `\\b(?:two|three|four|five|six|[2-9])[- ]for[- ](?:the price of[- ])?(?:one|two|three|four|five|[1-5])\\b(?!\\s+(?:hours?|nights?|days?|weeks?|people|children|adults))|\\bbogof\\b`,
    `\\bbuy (?:${FEW})\\b[^.\\n]{0,20}\\bget\\b`,
    '\\bspecial offers?\\b|\\b(?:january|new year|spring|easter|summer|autumn|half[- ]term|bank holiday|black friday|cyber monday|christmas|boxing day|mid[- ]season|end[- ]of[- ]season|clearance|closing[- ]down) (?:sales?|deals?|offers?)\\b',
  ].join('|'),
  'i'
);

// Something is an offer when the owner says so, when it costs less than usual
// or when they describe money off: all come with a last day and small print.
// An event has a price, not a price cut.
export const isOffer = (b: Pick<CampaignBrief, 'kind' | 'usualPrice' | 'headline' | 'details' | 'conditions'>) =>
  b.kind === 'offer' ||
  (b.kind !== 'event' && (!!b.usualPrice || [b.headline, b.details, b.conditions].some((s) => s && MONEY_OFF.test(s))));

// The first fact is the campaign itself. Its label goes above it on the
// posts' graphics, so a picture of an offer always shows its last day. The
// price goes with it, unless the first line has it already.
const campaignLabel = (b: CampaignBrief) => {
  const amount = b.price && Number(b.price) ? money(b.price) : '';
  // whole amounts: "£45.50" doesn't have £45 in it
  const said = !!amount && b.headline.split(amount).slice(1).some((rest) => !/^(?:\d|[.,]\d)/.test(rest));
  const price = said ? '' : amount;
  const priced = (label: string) => (price ? `${label}, ${price}` : label);
  if (isOffer(b) && b.endsOn) return `${price ? `${price} until` : 'Until'} ${dayInWords(b.endsOn)}`;
  if (b.kind === 'new') return priced('New');
  return priced(
    b.endsOn && b.endsOn !== b.startsOn
      ? `${dayInWords(b.startsOn)} to ${dayInWords(b.endsOn)}`
      : dayInWords(b.startsOn)
  );
};

// `from`: the day it is written (YYYY-MM-DD). Its posts go out later, so what
// started by then is said as already on, never as a day still to come.
export const factsFromBrief = (b: CampaignBrief, from: string): CampaignFact[] => {
  const begun = b.startsOn <= from && b.endsOn !== b.startsOn;
  const last = b.endsOn ? `, and the last day is ${dayInWords(b.endsOn)}` : '';
  const one = !b.endsOn || b.endsOn === b.startsOn;
  const values = [
    ...(b.details || '').split('\n').map((l) => l.trim()).filter(Boolean),
    b.price ? `Price: ${money(b.price)}.` : '',
    b.price && b.usualPrice ? `Usual price: ${money(b.usualPrice)}. ${saving(b.price, b.usualPrice)}` : '',
    isOffer(b) ? 'This is a special offer.' : '',
    begun
      ? `It has already started${last}.`
      : b.kind === 'event'
      ? one
        ? `It happens on ${dayInWords(b.startsOn)}.`
        : `It runs from ${dayInWords(b.startsOn)} to ${dayInWords(b.endsOn!)}.`
      : one && !b.endsOn
        ? `It starts on ${dayInWords(b.startsOn)}.`
        : `It starts on ${dayInWords(b.startsOn)} and the last day is ${dayInWords(b.endsOn!)}.`,
    b.conditions ? `Conditions: ${b.conditions.trim()}` : '',
    b.link ? `Web page for it: ${b.link}` : '',
  ].filter(Boolean);
  return [
    { id: 'campaign.0', field: CAMPAIGN_FIELD, value: b.headline.trim(), label: campaignLabel(b) },
    ...values.map((value, i) => ({ id: `campaign.${i + 1}`, field: CAMPAIGN_FIELD, value }) as CampaignFact),
  ];
};

export const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

// UK advertising rules (CAP Code 8.17 and 8.18): an offer's advert says when
// it ends and gives the conditions that matter, and where space is short it
// says as much as fits and where to find the rest. Written here, word for
// word, and added to every piece, so no piece can go out without it.
// `room`: the most characters it may take.
export const smallPrint = (b: CampaignBrief, room = 400): string => {
  const ends =
    b.endsOn && b.kind !== 'event' ? `${isOffer(b) ? 'Offer ends' : 'Until'} ${dayInWords(b.endsOn)}.` : '';
  const terms = b.conditions?.trim() ? sentence(b.conditions) : '';
  const full = [ends, terms].filter(Boolean).join(' ');
  if (full.length <= room || !terms) return full;
  return [ends, 'Terms apply, ask us for details.'].filter(Boolean).join(' ');
};

export type MomentRole = 'announce' | 'remind' | 'last';

export interface CampaignMoment {
  // YYYY-MM-DD
  date: string;
  role: MomentRole;
}

const days = (from: string, to: string) => dayjs(to).diff(dayjs(from), 'day');
const plus = (date: string, n: number) => dayjs(date).add(n, 'day').format('YYYY-MM-DD');
const later = (a: string, b: string) => (a > b ? a : b);

export const today = (tz: string, now: Date = new Date()) => dayjs(now).tz(tz).format('YYYY-MM-DD');

// The days a campaign's posts go out: the news, reminders in between and a
// last call, never on the same day and never after it is over. An offer is
// only posted while people can have it; an event and quiet days are told
// ahead. Tomorrow at the earliest, so there is time to look at the posts.
export const campaignMoments = (b: CampaignBrief, tz: string, now: Date = new Date()): CampaignMoment[] => {
  const tomorrow = plus(today(tz, now), 1);
  let from: string;
  let to: string;
  if (b.kind === 'event') {
    from = later(tomorrow, plus(b.startsOn, -14));
    // the day before; on the day itself only when it lasts longer
    to = b.endsOn && b.endsOn !== b.startsOn ? plus(b.endsOn, -1) : plus(b.startsOn, -1);
  } else if (b.kind === 'quiet' && !isOffer(b)) {
    from = later(tomorrow, plus(b.startsOn, -7));
    to = plus(b.endsOn || plus(b.startsOn, 14), -1);
  } else {
    from = later(tomorrow, b.startsOn);
    // without a last day, news is told for two weeks
    to = b.endsOn ? (b.endsOn === b.startsOn ? b.endsOn : plus(b.endsOn, -1)) : plus(from, 10);
  }
  if (to < from) {
    // starting tomorrow with one day left: post on that day while it lasts
    const lastDay = b.kind === 'event' ? (b.endsOn && b.endsOn !== b.startsOn ? b.endsOn : null) : b.endsOn;
    if (!lastDay || lastDay < from) return [];
    to = from;
  }
  const length = days(from, to);
  const count = length === 0 ? 1 : length === 1 ? 2 : length < 12 ? 3 : 4;
  // news without a last day has no last call
  const ends = !!b.endsOn || b.kind === 'event';
  return Array.from({ length: count }, (_, i): CampaignMoment => ({
    date: count === 1 ? from : plus(from, Math.round((length * i) / (count - 1))),
    role: i === 0 ? 'announce' : i === count - 1 && ends ? 'last' : 'remind',
  }));
};

// When to run its adverts, in words for the steps beside them: from the day
// its first post goes out (an event is advertised before it happens, an offer
// from its first day) to the day it is over. No start once that day has come.
export const advertDays = (b: CampaignBrief, firstPost: string | undefined, tz: string, now: Date = new Date()) => {
  const from = firstPost && firstPost < b.startsOn ? firstPost : b.startsOn;
  const until = b.endsOn || (b.kind === 'event' ? b.startsOn : null);
  return { from: from > today(tz, now) ? dayInWords(from) : null, until: until && dayInWords(until) };
};

// Two hours off the platform's usual time, so a campaign's post doesn't go out
// in the same minute as that day's weekly post.
export const campaignPostTime = (date: string, platform: CaptionPlatform, tz: string) => {
  const usual = dayjs(scheduledFor(date, 0, platform, tz));
  return usual.add(usual.tz(tz).hour() < 17 ? 2 : -2, 'hour').toDate();
};

// "today", "tomorrow" and "this weekend" are only right on the day they were
// written for, and an advert or a moved post is seen on others.
export const LOOSE_DAY =
  /\b(?:today|tonight|tomorrow|yesterday|this (?:week|weekend|morning|afternoon|evening)|next week|(?:one|two|three|four|five|six|seven|\d+) days? (?:left|to go))\b/i;

const DATE = /^\d{4}-\d\d-\d\d$/;
const isDate = (s: string | undefined): s is string =>
  !!s && DATE.test(s) && dayjs(s).isValid() && dayjs(s).format('YYYY-MM-DD') === s;
const PRICE = /^\d{1,6}(?:\.\d{2})?$/;
// Prices people see include VAT (CAP Code 3.18). "No VAT to pay" is fine: it
// says the price is the whole price.
const BEFORE_VAT =
  /(?:\+|\b(?:plus|exc?(?:l\w*)?\.?(?:\s+of)?|not including|before|net of|without))\s*v\.?a\.?t\b(?!\s+to\b)|\bv\.?a\.?t\.?\s+(?:is\s+)?(?:not\s+inc\w*|extra|on top|excluded|(?:to be )?added)\b/i;

const clean = (s: string | undefined) => (s || '').replace(/\r\n?/g, '\n').trim();
// "£1,200" is 1200; "7,50" stays as it is, and is asked about
const plainPrice = (s: string | undefined) => s?.replace(/[£$€\s]/g, '').replace(/,(?=\d{3}(?:\D|$))/g, '');

// The form as sent, tidied. Empty answers are left out.
export const cleanBrief = (input: CampaignBrief): CampaignBrief => {
  const text = (s: string | undefined) => clean(s) || undefined;
  const price = plainPrice(text(input.price));
  // an event has a price, not a price cut
  const usualPrice = input.kind === 'event' ? undefined : plainPrice(text(input.usualPrice));
  const link = text(input.link);
  return {
    kind: input.kind,
    headline: clean(input.headline).replace(/\s+/g, ' '),
    details: text(input.details),
    price,
    usualPrice,
    usualPriceReal: usualPrice ? !!input.usualPriceReal : undefined,
    startsOn: input.startsOn,
    endsOn: text(input.endsOn),
    conditions: text(input.conditions)?.replace(/\s+/g, ' '),
    link: link && !/^https?:\/\//i.test(link) ? `https://${link}` : link,
  };
};

export const validLink = (link: string) => {
  try {
    const url = new URL(link);
    return !/[<>]/.test(link) && /^https?:$/.test(url.protocol) && !url.username && !url.password && /\.[a-z]{2,}$/i.test(url.hostname);
  } catch {
    return false;
  }
};

// What is wrong with the answers, in words the owner can act on, or ''.
export const briefProblem = (b: CampaignBrief, tz: string, now: Date = new Date()): string => {
  const todayIs = today(tz, now);
  if (b.headline.length < 5) return 'Tell us what you’d like to promote, in one line.';
  // "<10", "->" and "<3" mean different things, so the owner says which
  if ([b.headline, b.details, b.conditions].some((s) => s && /[<>]/.test(s))) {
    return 'Write it in words, without the signs < and >. For example “under 10” or “from £100 to £75”.';
  }
  // the first line goes on every post's picture, on different days
  if (LOOSE_DAY.test(b.headline)) {
    return 'Leave words like “today” or “this weekend” out of the first line. Posts go out on different days, and we add the dates for you.';
  }
  // the conditions go on every piece, word for word
  if (b.conditions && LOOSE_DAY.test(b.conditions)) {
    return 'Leave words like “tomorrow” or “this week” out of the conditions. They go on every post, and posts go out on different days. Give the date instead.';
  }
  if ([b.headline, b.details, b.conditions].some((s) => s && BEFORE_VAT.test(s))) {
    return 'Give the full price your customer pays, with any VAT in it. An advert can’t show a price before VAT.';
  }
  if (b.price && !PRICE.test(b.price)) return 'Write the price as a number, for example 45 or 7.50.';
  if (b.usualPrice) {
    if (!PRICE.test(b.usualPrice)) return 'Write the usual price as a number, for example 60 or 9.50.';
    if (!b.price) return 'Add the price people pay now, as well as the usual price.';
    if (Number(b.usualPrice) <= Number(b.price)) return 'The usual price needs to be higher than the price now.';
    if (!b.usualPriceReal) return 'Confirm that the usual price is what it really sold for. If it isn’t, leave it out.';
  }
  if (!isDate(b.startsOn)) return b.kind === 'event' ? 'Add the day it happens.' : 'Add the day it starts.';
  if (b.endsOn && !isDate(b.endsOn)) return 'Check the last day.';
  if (b.endsOn && b.endsOn < b.startsOn) return 'The last day is before the first day.';
  if (!b.endsOn && (isOffer(b) || b.kind === 'quiet')) {
    return isOffer(b) ? 'Add the last day. An offer’s advert has to say when it ends.' : 'Add the last day you’d like to fill.';
  }
  if ((b.endsOn || (b.kind === 'event' ? b.startsOn : todayIs)) < todayIs) return 'That’s already over. Check the dates.';
  if (b.endsOn && days(later(b.startsOn, todayIs), b.endsOn) > LONGEST_DAYS) {
    return `Keep it to ${LONGEST_DAYS} days or fewer. You can promote it again afterwards.`;
  }
  if (b.kind === 'new' && !b.endsOn && days(b.startsOn, todayIs) > LONGEST_DAYS) {
    return 'That started a while ago. Pick the day it became new, within the last two months.';
  }
  if (days(todayIs, b.startsOn) > FURTHEST_DAYS) return 'That’s more than six months away. Come back nearer the time.';
  if (b.link && !validLink(b.link)) return 'Check the web address. It should look like www.yourbusiness.co.uk/offer.';
  if (!campaignMoments(b, tz, now).length) {
    return 'There isn’t a day left to post about this. Posts go out from tomorrow, so pick a later date.';
  }
  return '';
};

// words for a label in a web address
export const slug = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// The owner's page with a label on it, so their website's statistics (and
// ours, later) can say which piece brought each visit.
export const taggedLink = (link: string | undefined, source: string, medium: string, b: Pick<CampaignBrief, 'headline' | 'startsOn'>) => {
  if (!link) return null;
  const url = new URL(link);
  const name = `${slug(b.headline).slice(0, 40).replace(/-+$/, '')}-${b.startsOn}`;
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', medium);
  url.searchParams.set('utm_campaign', name);
  return url.toString();
};
