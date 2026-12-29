// OURS: "never invent facts", for captions. Whatever the writer returns, a
// caption is kept only if it is based on profile facts and every specific
// detail in it (numbers, prices, emails, links, handles, offer or award words)
// is in the business profile. Anything else is dropped, never saved.
// Milestone 6: a caption may also cite a sourced UK date, but it still needs
// at least one profile fact; a date alone isn't about the business.
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  CaptionPlatformInfo,
  isCaptionPlatform,
  isLearnedFact,
  isSeasonalFact,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { RawCaptionPlan } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { countLength } from '@gitroom/helpers/utils/count.length';
import dayjs from 'dayjs';

export interface CheckedCaption {
  day: number;
  platform: CaptionPlatform;
  theme: string;
  text: string;
  facts: CaptionFact[];
}

const NUMBER = /\d+(?:[.,:]\d+)*/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const LINK = /\b(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:co\.uk|org\.uk|com|uk|net|org|io)\b[^\s]*/gi;
const HANDLE = /(?:^|\s)@[A-Za-z0-9_.]{2,}/g;
const HASHTAG = /(?:^|[^\p{L}\p{N}_])#[\p{L}\p{N}_]+/gu;
// a phone number: seven or more digits, perhaps split by spaces, dots,
// dashes or brackets
const PHONE = /\+?\d[\d\s().-]{5,}\d/g;
// Words that make a claim about prices, offers, quality or credentials.
const CLAIM_WORDS = [
  'free',
  'discount',
  'discounts',
  'sale',
  'deal',
  'deals',
  'voucher',
  'vouchers',
  'cheapest',
  'cheap',
  'award',
  'awards',
  'award-winning',
  'winner',
  'guarantee',
  'guaranteed',
  'certified',
  'accredited',
  'qualified',
  'licensed',
  'insured',
  'best',
  'number one',
  'no. 1',
  'rated',
  'reviews',
  'testimonial',
  '5-star',
  'five-star',
];

// "Gift vouchers" in the profile support "a voucher" in a post. The other
// words stay as written: "we deal with all makes" is no deal, and "shortlisted
// for two awards" is no award.
const VOUCHER = /^vouchers?$/;

// "Offer" is a claim only as a noun ("a special offer", "on offer", "offer
// ends Friday"). As a verb it is how businesses describe what they do ("we
// offer puncture repairs"), so that use is allowed.
const OFFER_CLAIM = /\b(?:an|this|our|special|limited|exclusive|introductory|seasonal|christmas|weekly|monthly|latest|great|amazing|winter|spring|summer|autumn)\s+offers?\b|\boffers?\s+(?:on|ends?|code|available)(?![-\w])|\bon offer\b/;

const digitsOf = (s: string) => s.replace(/\D/g, '');
const lower = (s: string) => s.toLowerCase();
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const claimWord = (pattern: string) => new RegExp(`(^|[^a-z])${pattern}([^a-z]|$)`);
const trimPunctuation = (s: string) => s.replace(/[.,;:!?)\]}'"’]+$/, '');

// Every specific detail in the text that the facts do not support.
export const unsupportedDetails = (text: string, facts: Pick<CaptionFact, 'value'>[]) => {
  const factText = lower(facts.map((f) => f.value).join('\n'));
  const factNumbers = new Set(
    (factText.match(NUMBER) || []).map(digitsOf).filter(Boolean)
  );
  const factDigits = digitsOf(factText.replace(/\s/g, ''));
  const problems: string[] = [];

  for (const n of text.match(NUMBER) || []) {
    const d = digitsOf(n);
    // a number must be one the profile states (a phone number may be split
    // into groups, so a long group may also be part of a profile number)
    if (!factNumbers.has(d) && !(d.length >= 3 && factDigits.includes(d))) {
      problems.push(n);
    }
  }
  if (/[£$€%]/.test(text) && !/[£$€%]/.test(factText)) {
    problems.push('price or percentage');
  }
  for (const e of text.match(EMAIL) || []) {
    if (!factText.includes(lower(e))) problems.push(e);
  }
  const withoutEmails = text.replace(EMAIL, ' ');
  for (const l of withoutEmails.match(LINK) || []) {
    const bare = lower(trimPunctuation(l)).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
    if (!factText.includes(bare)) problems.push(l);
  }
  for (const h of withoutEmails.match(HANDLE) || []) {
    const handle = lower(trimPunctuation(h.trim()).slice(1));
    if (!factText.includes(handle)) problems.push(h.trim());
  }
  const words = lower(text);
  for (const w of CLAIM_WORDS) {
    const re = claimWord(escapeRegExp(w));
    const inFacts = VOUCHER.test(w) ? claimWord('vouchers?') : re;
    if (re.test(words) && !inFacts.test(factText)) problems.push(w);
  }
  if (OFFER_CLAIM.test(words) && !OFFER_CLAIM.test(factText)) problems.push('offer');
  return problems;
};

// A price to the public is the whole of what they pay (CAP Code 3.18,
// https://www.asa.org.uk/advice-online/compulsory-costs-and-charges-vat.html),
// so "£120 + VAT" can't go in a post. What we add ourselves is BEFORE_VAT.
export const BEFORE_VAT = '(before VAT)';
// VAT comes on top. This goes before anything else the words say about it.
const VAT_ON_TOP = new RegExp(
  "(?:\\+|\\d ?&|\\bplus|\\bexc?(?:l\\w*)?\\.?|\\bbefore|\\bwithout|\\bnet)[ -]?(?:of )?(?:the |any |\\d+% |(?:[\\w'’-]+,? ){1,4}(?:and|&) )?VAT\\b" +
    "|(?:\\b(?:not|never)|n['’]t)(?: \\w+)? inc\\w*\\.? (?:of )?(?:the )?VAT\\b|\\bnone of [^.,£]{1,20} inc\\w*\\.? VAT\\b" +
    "|\\bno VAT (?:is )?inc|\\bVAT (?:is not|isn['’]t|not) inc" +
    "|(?<!\\bno )\\bVAT (?:is |will be |to be )?(?:added|extra|on top|exc(?:l\\w*)?|payable|chargeable)\\b" +
    "|(?<!\\bnot |n['’]t )\\bsubject to VAT\\b",
  'i'
);
const VAT_IN_IT = /\binc(?:l|ludes?|luding|lusive)?\.? ?(?:of )?(?:the |\d+% |(?:[\w,'’-]+ ){1,6}(?:and|&) )?VAT\b(?! relief)|\bwith (?:the |\d+% )?VAT\b(?! relief)|\bVAT (?:is )?inc(?:l\w*)?\b/i;
const NO_VAT =
  /\bno VAT\b(?! (?:is )?inc)|(?:\b(?:not|never)|n['’]t)(?: \w+){0,2}? (?:VAT[- ]registered|registered for VAT|subject to VAT|charge (?:any )?VAT)\b|\bVAT does(?:n['’]t| not) apply\b|\bVAT[- ](?:free|exempt)\b|\b(?:free|exempt) (?:of|from) VAT\b|\bzero[- ]rated\b/i;
// An accountant's "£60 a month for VAT returns" says what it is for
const VAT_WORK = /(?<!(?:\+|\bplus|\bex\w*\.?) ?)\bVAT[- ](?:returns?|registrations?|advice|filings?|submissions?)\b/gi;
const vatWords = (text: string) => text.replace(/\bV\.A\.T\b\.?/gi, 'VAT').replace(VAT_WORK, ' ');
// "£12", "95p", "50 pounds", "1.5%", and 50 in "50 + VAT"
const PRICE_SAID = /[£$€]\s?\d[\d,.]*|\d[\d,.]*\s?(?:(?:p|pence|pounds|euros?|GBP|per ?cent)\b|%(?! ?VAT))|\d[\d,.]*(?=\s?\(?(?:\+|plus|ex\w*\.?)[ -]?VAT\b)/gi;
// "45 per hour + VAT"
const BARE_PRICE = /\d(?:[\d,.]*\d)?(?=[^\d.£]{1,20}(?:\+|\bplus|\bex\w*\.?|\bbefore)[ -]?VAT\b)/i;
// The words that can stand between a price and the same one with VAT in it
const SAME_THING =
  /^(?:vat|inc\w*|ex\w*|plus|with|without|before|net|added|extra|on|top|of|and|or|the|that|that['’]s|which|is|are|so|i|e|making|makes|total|totals|comes|coming|all|in|to|pay|you|your|per|an?|each|hour|day|night|week|month|year|person|people|metre|mile|pp|hr|gbp|pounds?)$/i;
// "£100 + VAT a day" and "£120 including VAT a person" are two things
const PER = /(?:\b(?:per|an?|each|every)\s|\/)\s*(hour|day|night|week|month|year|person|metre|mile)\b/i;
// Each price with the words after it
export const pricesSaid = (text: string) =>
  [...text.matchAll(PRICE_SAID)].map((m, i, all) => text.slice(m.index, all[i + 1]?.index));

// The prices the words say VAT comes on top of, each with the words after it.
// Said first ("Excluding VAT, a day is £300"), it goes for all of them.
export const pricesBeforeVat = (text: string) => {
  const words = vatWords(text);
  const said = pricesSaid(words);
  if (!said.length) return BARE_PRICE.test(words) ? [words.slice(words.search(BARE_PRICE))] : [];
  if (VAT_ON_TOP.test(words.slice(0, words.indexOf(said[0])))) return said;
  // "£120 + VAT (£144)", "£144 (£120 + VAT)" and "£144 inc VAT, £120 ex VAT"
  // give the whole price beside it
  const amount = (s: string) => parseFloat(s.replace(/^[^\d]+|,(?=\d{3})/g, ''));
  const joined = (s: string) => /[(=/]\s*$/.test(s);
  // "Survey £100 + VAT, report £120 including VAT" are two things
  const between = (a: number, b: number) => said.slice(Math.min(a, b), Math.max(a, b)).join(' ');
  const sameThing = (words: string) => (words.replace(PRICE_SAID, ' ').match(/[a-z][a-z'’]*/gi) || []).every((w) => SAME_THING.test(w));
  const samePer = (a: number, b: number) => new Set([a, b].flatMap((i) => said[i].match(PER)?.[1].toLowerCase() ?? [])).size < 2;
  const isWhole = (whole: number, part: number) =>
    Math.abs(amount(said[whole]) / amount(said[part]) - 1.2) < 0.02 &&
    ((VAT_IN_IT.test(said[whole]) && samePer(whole, part) && sameThing(between(whole, part))) || (Math.abs(whole - part) === 1 && joined(said[Math.min(whole, part)])));
  return said.filter((s, i) => VAT_ON_TOP.test(s) && !said.some((_, k) => k !== i && isWhole(k, i)));
};
// Whether all of the prices have VAT in them, or there is none to pay. "No VAT"
// goes for the price it comes after. Said first, or after the last one, it goes
// for each that says nothing about VAT itself, unless "each" has to say it.
export const saysWholePrice = (text: string, each = false) => {
  const words = vatWords(text);
  if (pricesBeforeVat(text).length) return false;
  const said = pricesSaid(words);
  if (!said.length) return NO_VAT.test(words) || VAT_IN_IT.test(words);
  const none = !each && (NO_VAT.test(words.slice(0, words.indexOf(said[0]))) || NO_VAT.test(said[said.length - 1]));
  return said.every((s) => VAT_IN_IT.test(s) || NO_VAT.test(s) || (none && !/\bVAT\b/i.test(s)));
};
// Whether a price leaves VAT out, or mentions it without saying that it doesn't
export const leavesOutVat = ({ value }: { value: string }) => {
  const words = vatWords(value);
  return !!pricesBeforeVat(value).length || pricesSaid(words).some((s) => /\bVAT\b/i.test(s) && !VAT_IN_IT.test(s) && !VAT_ON_TOP.test(s) && !NO_VAT.test(s));
};

// Milestone 6: the text with the names and dates of the UK dates it cites
// taken out ("Black Friday", "Friday 27 November", "27/11"), so the rest can
// be checked against the profile alone. A date's own numbers never support
// anything else ("27 years of baking" still has to be in the profile).
export const withoutCitedDates = (text: string, dates: Pick<CaptionFact, 'label' | 'date'>[]) => {
  let out = text;
  for (const f of dates) {
    const names = [f.label, f.label?.replace(/\s*\(.*?\)/g, '')].filter((n): n is string => !!n);
    for (const name of names) {
      out = out.replace(new RegExp(escapeRegExp(name), 'gi'), ' ');
    }
    if (!f.date) continue;
    const d = dayjs(f.date);
    const day = `0?${d.date()}(?:st|nd|rd|th)?`;
    const month = d.format('MMMM');
    const year = `(?:,?\\s+${d.year()})?`;
    for (const re of [
      `(?:${d.format('dddd')},?\\s+)?(?:the\\s+)?\\b${day}(?:\\s+of)?\\s+${month}${year}`,
      `(?:${d.format('dddd')},?\\s+)?${month}\\s+${day}${year}`,
      `\\b0?${d.date()}/0?${d.month() + 1}(?:/(?:${d.year()}|${d.format('YY')}))?\\b`,
    ]) {
      out = out.replace(new RegExp(re, 'gi'), ' ');
    }
  }
  return out;
};

// The platform's own rules: its length, counted its way (an emoji counts as
// two on X), its hashtag limit, and whether it takes links or contact details.
export const platformProblem = (platform: CaptionPlatform, text: string) => {
  const rules = CAPTION_PLATFORMS.find((p) => p.key === platform);
  return rules ? platformRulesProblem(rules, text) : 'bad platform';
};

export const platformRulesProblem = (rules: CaptionPlatformInfo, text: string) => {
  const length = countLength(rules.key, text);
  if (text.length < 20 || length > rules.maxLength) {
    return 'length';
  }
  if (rules.maxHashtags !== undefined && (text.match(HASHTAG) || []).length > rules.maxHashtags) {
    return 'too many hashtags';
  }
  if (rules.noLinks && text.replace(EMAIL, ' ').match(LINK)) {
    return 'links not allowed';
  }
  if (
    rules.noContactDetails &&
    (text.match(EMAIL) || (text.match(PHONE) || []).some((n) => digitsOf(n).length >= 7))
  ) {
    return 'contact details not allowed';
  }
  return '';
};

// platforms: the ones the plan includes this week (all when not given); a
// caption for any other platform is dropped
export const groundCaptions = (
  raw: RawCaptionPlan,
  facts: CaptionFact[],
  dayCount: number,
  platforms?: CaptionPlatform[]
) => {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const kept: CheckedCaption[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  const reasons: string[] = [];

  for (const post of raw?.posts || []) {
    for (const c of post?.captions || []) {
      const day = Number(post?.day);
      const platform = String(c?.platform || '');
      const text = String(c?.text || '').trim();
      const used = (c?.factIds || [])
        .map((id) => byId.get(String(id)))
        .filter((f): f is CaptionFact => !!f);
      const key = `${day}:${platform}`;

      // a UK date's name and date are allowed only where the caption cites
      // it, and so are the details of a learned fact: there can be dozens, so
      // one's price must never pass for another's. Everything else is checked
      // against the profile alone.
      const problems = unsupportedDetails(
        withoutCitedDates(text, used.filter(isSeasonalFact)),
        facts.filter((f) => !isSeasonalFact(f) && (!isLearnedFact(f) || used.includes(f)))
      );
      const broken = isCaptionPlatform(platform) ? platformProblem(platform, text) : '';
      const reason = !(Number.isInteger(day) && day >= 0 && day < dayCount)
        ? 'bad day'
        : !isCaptionPlatform(platform)
        ? 'bad platform'
        : platforms && !platforms.includes(platform)
        ? 'platform not on plan'
        : seen.has(key)
        ? 'duplicate'
        : broken
        ? broken
        : !used.some((f) => !isSeasonalFact(f))
        ? 'no profile facts'
        : problems.length
        ? `not in profile: ${problems.join(', ')}`
        : '';

      if (reason) {
        dropped++;
        // why, not the caption itself, so the filter can be tuned from logs
        reasons.push(`day ${post?.day} ${platform || '?'}: ${reason}`);
        continue;
      }
      seen.add(key);
      kept.push({
        day,
        platform: platform as CaptionPlatform,
        theme: String(post?.theme || '').trim().slice(0, 120),
        text,
        facts: Array.from(new Map(used.map((f) => [f.id, f])).values()),
      });
    }
  }

  kept.sort(
    (a, b) =>
      a.day - b.day ||
      CAPTION_PLATFORMS.findIndex((p) => p.key === a.platform) -
        CAPTION_PLATFORMS.findIndex((p) => p.key === b.platform)
  );
  return { captions: kept, dropped, reasons };
};
