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
  CampaignBrief,
  CampaignFact,
  CampaignMoment,
  smallPrint,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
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

const text = (s: unknown) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const line = (s: unknown) => text(s).replace(/\s+/g, ' ');
const chars = (s: string) => [...s].length;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = 'Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday';
const SAID_DATE = new RegExp(
  `(?:\\b(${WEEKDAYS})s?,?\\s+(?:the\\s+)?)?\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${MONTHS.join('|')})\\b`,
  'gi'
);

// A date in a piece has to be one the facts give, on its own weekday: "10"
// and "January" may both be in the facts without 10 January being.
export const wrongDates = (piece: string, facts: Pick<CampaignFact, 'value'>[]) => {
  const given = new Map<string, string | undefined>();
  for (const f of facts) {
    for (const [, weekday, day, month] of f.value.matchAll(SAID_DATE)) {
      const key = `${Number(day)} ${month.toLowerCase()}`;
      given.set(key, given.get(key) || weekday?.toLowerCase());
    }
  }
  return [...piece.matchAll(SAID_DATE)]
    .filter(([, weekday, day, month]) => {
      const key = `${Number(day)} ${month.toLowerCase()}`;
      const its = given.get(key);
      return !given.has(key) || (!!weekday && !!its && weekday.toLowerCase() !== its);
    })
    .map(([said]) => said.trim());
};

const PRICE_SAID = '[£$€]\\s?(\\d+(?:\\.\\d{2})?)';
const WAS = new RegExp(`\\b(?:was|were|usually|normally|usual price|instead of|down from|before)\\b[^.!?£$€]{0,25}${PRICE_SAID}`, 'gi');
const NOW = new RegExp(`\\b(?:now|just|only|yours for)\\s+(?:just |only )?${PRICE_SAID}`, 'gi');

// The old price sold as the new one, or the other way round.
export const pricesSwapped = (piece: string, b: Pick<CampaignBrief, 'price' | 'usualPrice'>) => {
  if (!b.price || !b.usualPrice) return false;
  const is = (m: RegExpMatchArray, price: string) => Number(m[1]) === Number(price);
  return (
    [...piece.matchAll(WAS)].some((m) => is(m, b.price!)) ||
    [...piece.matchAll(NOW)].some((m) => is(m, b.usualPrice!))
  );
};

// Hurry that nothing backs up. "Last few days" is true near the end, so it is
// left to the last posts; the rest only when the owner said so themselves.
const HURRY =
  /\b(?:hurry|act (?:now|fast)|don['’]t miss(?: out)?|selling fast|going fast|won['’]t last|almost gone|nearly gone|running out|while (?:stocks?|supplies|they) last|limited (?:time|spaces?|places|availability|stock|numbers?)|only a few|few (?:left|remaining|spaces|places)|final hours|once in a lifetime|never again)\b/gi;
const LAST_CALL = /\b(?:last chance|last call|last few days|final (?:days?|chance|call)|last days?|ending soon|ends soon)\b/gi;

export const falseHurry = (piece: string, facts: Pick<CampaignFact, 'value'>[], lastCall = false) => {
  const given = facts.map((f) => f.value.toLowerCase()).join('\n');
  const said = [...(piece.match(HURRY) || []), ...(lastCall ? [] : piece.match(LAST_CALL) || [])];
  return said.filter((s) => !given.includes(s.toLowerCase()));
};

// "today", "tomorrow" and "this weekend" are only right on the day they were
// written for, and an advert or a moved post is seen on others.
const LOOSE_DAY = /\b(?:today|tonight|tomorrow|yesterday|this (?:week|weekend|morning|afternoon|evening)|next week|(?:one|two|three|four|five|six|seven|\d+) days? (?:left|to go))\b/i;

// [Your name], {offer}: a gap nobody filled
const GAP = /\[[^\]]*\]|\{[^}]*\}|\bxx+\b|\blorem\b/i;

// Every rule that holds for every piece. '' when it may be used.
export const pieceProblem = (piece: string, b: CampaignBrief, facts: CampaignFact[], lastCall = false) => {
  const unsupported = unsupportedDetails(piece, facts);
  if (unsupported.length) return `not in the facts: ${unsupported.join(', ')}`;
  const dates = wrongDates(piece, facts);
  if (dates.length) return `wrong date: ${dates.join(', ')}`;
  if (pricesSwapped(piece, b)) return 'prices swapped';
  const hurry = falseHurry(piece, facts, lastCall);
  if (hurry.length) return `hurry: ${hurry.join(', ')}`;
  if (LOOSE_DAY.test(piece)) return 'a day that moves';
  if (GAP.test(piece)) return 'a gap';
  return '';
};

const PICTOGRAPH = /\p{Extended_Pictographic}/u;
// Google turns an advert down for shouting, tricks with punctuation, phone
// numbers in the words and "click here"
const googleProblem = (s: string, headline: boolean, facts: CampaignFact[]) => {
  if (PICTOGRAPH.test(s)) return 'emoji';
  if (/[!?.,]{2,}|[*~_^|<>•→]/.test(s) || (s.match(/!/g) || []).length > (headline ? 0 : 1)) return 'punctuation';
  if (/\bclick here\b/i.test(s)) return 'click here';
  if (/\+?\d[\d\s().-]{7,}\d/.test(s)) return 'phone number';
  const given = facts.map((f) => f.value).join('\n');
  const shouted = (s.match(/\b[A-Z]{4,}\b/g) || []).filter((w) => !given.includes(w));
  return shouted.length ? 'capitals' : '';
};

// Meta doesn't allow an advert that says or hints it knows something personal
// about the reader (health, money, beliefs, age).
const PERSONAL =
  /\b(?:you|your|you['’]re)\b[^.!?\n]{0,60}\b(?:overweight|obes\w+|diabet\w+|depress\w+|anxiety|anxious|disab\w+|pregnan\w+|divorced?|in debt|debts?|bankrupt\w*|criminal record|pensioners?|religio\w+|over \d\d)\b/i;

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
// post on X still says something.
export const printFor = (b: CampaignBrief, platform: CaptionPlatform) => {
  const max = CAPTION_PLATFORMS.find((p) => p.key === platform)!.maxLength;
  return smallPrint(b, Math.floor(max / 3));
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
        (b.kind === 'event' && !new RegExp(`\\b${dayjs(b.startsOn).date()}(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MONTHS[dayjs(b.startsOn).month()]}\\b`, 'i').test(written)
          ? 'no date'
          : '') ||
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
  const print = smallPrint(b, GOOGLE.description);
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
