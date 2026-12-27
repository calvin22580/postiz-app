// OURS: the rules a drafted reply has to pass before the owner sees it. They
// catch what does the most harm in public: figures, offers, actions and
// private things nobody gave us. The owner still reads every reply.
import { CaptionFact } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { unsupportedDetails } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { GAP } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.checks';
import { DraftedReply, NOTE_FIELD, REPLY_MAX, ReplyFact } from '@gitroom/nestjs-libraries/ours/replies/reply.plan';

// Everyday words the caption rules read as a claim ("feel free to ring us")
const EVERYDAY = /\bfeel free\b|\ball the best\b|\b(?:at|be) our best\b|\bdo our best\b|\b(?:a )?(?:great|good) deal of\b/gi;

// Something for the person's trouble is the owner's to offer. Each kind needs
// the owner or the profile to have said it, in any of its words.
const OFFERS = [
  /\brefund\w*|\breimburs\w*|\bmoney back\b|\b(?:pounds?|£[\d.,]+) back\b/i,
  /\bcompensat\w*|\bgoodwill\b|\bmake it up to you\b/i,
  /\bon the house\b|\bcomplimentary\b|(?<![-\w])free\b(?! to\b)|\b(?:no|without)(?: any| extra)? (?:charge|cost)\b|\bfor nothing\b|(?:['’]s|\bis|\bare|\bbe) on us\b/i,
  /\bdiscount\w*|\bvouchers?\b|\b(?:per ?cent|%|pounds?|half|third|quarter|something|money|£[\d.,]+) off\b/i,
];

// Something the business did, is doing or will do about it. The owner's note
// has to say so, in any of the words of that kind.
const ADVERBS = '(?:(?:\\w+ly|now|since|already|also|both|just|all|then) )*';
const ACTIONS = [
  {
    done: '(?:spoken|spoke|talked) (?:to|with)|had an? (?:quiet |serious )?(?:word|chat)|raised|contacted|rung|rang|called|emailed|messaged|passed|reported|told|reminded|warned|apologised',
    doing: '(?:speak|talk)(?:ing)? (?:to|with) (?!you\\b)|hav(?:e|ing) a (?:word|chat) with (?!you\\b)|pass(?:ing)?\\b|rais(?:e|ing)\\b|remind(?:ing)?\\b|contact(?:ing)? you|(?:ring|call|email|messag)(?:e|ing)? you',
    said: /\b(?:sp(?:eak|oke)\w*|talk\w*|word|chat\w*|rais\w*|contact\w*|r[iau]ng\w*|call\w*|phon\w*|e?mail\w*|messag\w*|pass\w*|report\w*|t[eo]ll?d?|remind\w*|warn\w*|apolog\w*|said|ask\w*)\b/i,
  },
  {
    done: 'looked (?!after|forward)|checked|investigated|reviewed',
    doing: 'look(?:ing)? (?:into|at)|check(?:ing)?\\b|investigat(?:e|ing)|review(?:ing)?\\b',
    said: /\b(?:look\w*|check\w*|investigat\w*|review\w*|found|turn(?:s|ed) out|watch\w*|went (?:back|through))\b/i,
  },
  {
    done: 'fixed|changed|updated|(?:re)?trained|replaced|dealt with|sorted|resolved|made (?:some |a few |a number of )?changes|taken (?:steps|action)|sacked|dismissed|disciplined|suspended|let \\w+ go',
    doing: 'fix(?:ing)?\\b|chang(?:e|ing)|updat(?:e|ing)|(?:re)?train(?:ing)?\\b|replac(?:e|ing)|deal(?:ing)? with|sort(?:ing)?\\b|mak(?:e|ing) (?:changes|sure)|ensur(?:e|ing)|tak(?:e|ing) (?:steps|action)',
    said: /\b(?:fix\w*|chang\w*|updat\w*|(?:re)?train\w*|replac\w*|deal\w*|sort\w*|resolv\w*|new|sack\w*|dismiss\w*|disciplin\w*|suspend\w*|let \w+ go|left|mak\w+ sure|ensur\w*|from now on|no longer|stopp?\w*|repair\w*|mend\w*)\b/i,
  },
].map(({ done, doing, said }) => ({
  said,
  claim: new RegExp(
    `\\b(?:we|i)(?:['’]ve| have|['’]d| had)? ${ADVERBS}(?:${done})` +
      `|\\b(?:we|i)(?:['’]ll| will|['’]re|['’]m| are| am)(?: be)? ${ADVERBS}(?:${doing})` +
      `|\\b(?:has|have|was|were) (?:been )?${ADVERBS}(?:${done})`,
    'i'
  ),
}));

const ASKING = '\\b(?:please|(?:could|would|can|might) you|you(?:[\'’]d| would| might| could)? (?:re)?consider|hope (?:that )?you|(?:grateful|appreciate it|great|lovely|love it) if|(?:like|love|ask|want) you to)\\b';
const REVIEW = '\\b(?:reviews?|ratings?|stars?|comments?|feedback|post|what you wrote)\\b';
const ALTER = '\\b(?:chang|updat|amend|edit|remov|delet|tak(?:e|ing) down|taken down|reconsider|revis|leav|left)\\w*';
const NEAR = '[^.!?\\n,]{0,40}';
// asking for a kinder review isn't fair to the next customer, and Google and
// UK consumer law don't allow paying for one
const ABOUT_THE_REVIEW = new RegExp(
  `${ASKING}${NEAR}${ALTER}${NEAR}${REVIEW}` +
    `|${ASKING}${NEAR}${REVIEW}${NEAR}${ALTER}` +
    `|${ASKING}${NEAR}\\btak(?:e|ing)\\b[^.!?\\n,]{0,20}${REVIEW}[^.!?\\n,]{0,10}\\bdown\\b` +
    `|${ASKING}${NEAR}\\bgiv\\w+\\b[^.!?\\n,]{0,25}\\b(?:stars?|reviews?|ratings?)\\b`,
  'i'
);

const OWED = /\b(?:owe[sd]?|owing|unpaid|invoices?|outstanding (?:balance|bill|payment))\b/i;

// what would tell a stranger that somebody is a patient or a client
const PRIVATE = /\b(?:your|last|next|recent) (?:\w+ )?(?:appointment|treatment|diagnosis|condition|case|visit|session|surgery|operation|procedure|therapy|consultation|records?|file|care|results?)\b|\b(?:as|being|having you as) (?:a|an|our)(?: \w+)? (?:patient|client)\b|\b(?:treat|see|look(?:ing)? after|car(?:e|ing) for|help)(?:ing)? you again\b|\b(?:treating|seeing|representing|looking after|caring for) you\b/i;

// The caption rules know the usual endings of a web address; what somebody
// pasted in can hold any ("bit.ly/…", "wa.me/…")
const ADDRESS = /(?<![@\w.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s)]*)?/gi;

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY = '(mon|tue|wed|thu|fri|sat|sun)[a-z]*';
// The days the facts speak about, "Mon to Fri" and "weekends" included.
const daysIn = (words: string) => {
  const at = (day: string) => DAYS.findIndex((d) => d.toLowerCase().startsWith(day));
  const days = new Set([...words.matchAll(new RegExp(`\\b${DAY}\\b`, 'g'))].map((m) => at(m[1])));
  for (const [, from, to] of words.matchAll(new RegExp(`\\b${DAY}\\s*(?:to|until|till|-|–|—)\\s*${DAY}\\b`, 'g'))) {
    for (let i = at(from); i !== at(to); i = (i + 1) % 7) days.add(i);
  }
  if (/\bweekdays?\b/.test(words)) [0, 1, 2, 3, 4].forEach((i) => days.add(i));
  if (/\bweekends?\b/.test(words)) [5, 6].forEach((i) => days.add(i));
  if (/\b(?:every ?day|daily|(?:7|seven) days)\b/.test(words)) DAYS.forEach((_, i) => days.add(i));
  return days;
};

// The parts of the note that don't say no: "don't offer a refund" is not one.
const NOT = /\b(?:not|no|never|nothing|without|refus\w*|\w+n['’]?t)\b/i;
const NOT_A_NO = /\b(?:no|without)(?: any| extra)? (?:charge|cost)\b|\bfor nothing\b|\bno longer\b/gi;
const agreedTo = (note: string) =>
  note
    .split(/[.!?\n;]+/)
    .filter((part) => !NOT.test(part.replace(NOT_A_NO, ' ')))
    .join('\n');

// Why a reply can't be shown, in words the writer can act on. The first try
// is written again with these; nothing that still has one reaches the owner.
export const replyProblems = ({ reply, cares }: Pick<DraftedReply, 'reply' | 'cares'>, facts: ReplyFact[], stars?: number) => {
  const note = facts.find((f) => f.field === NOTE_FIELD)?.value || '';
  const profile = facts.filter((f) => f.field !== NOTE_FIELD).map((f: Pick<CaptionFact, 'value'>) => f.value).join('\n');
  const known = `${note}\n${profile}`.toLowerCase();
  const problems: string[] = [];
  if (reply.length < 10) problems.push('It is empty or too short.');
  if (reply.length > REPLY_MAX) problems.push(`It is longer than ${REPLY_MAX} characters.`);
  if (GAP.test(reply)) problems.push('It has a gap to fill in.');

  // the stars they gave are a fact, and nobody claims anything by "feel free"
  const plain = reply.replace(EVERYDAY, ' ').replace(stars ? new RegExp(`\\b${stars}[- ]stars?\\b`, 'gi') : /$^/, ' ');
  const details = unsupportedDetails(plain, facts);
  for (const address of plain.match(ADDRESS) || []) {
    const bare = address.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[.,;:!?/]+$/, '');
    if (!known.includes(bare) && !details.some((d) => d.includes(address))) details.push(address);
  }
  const days = daysIn(known);
  DAYS.forEach((day, i) => {
    if (new RegExp(`\\b${day}s?\\b`).test(reply) && !days.has(i)) details.push(day);
  });
  if (details.length) problems.push(`These aren’t in the facts: ${details.map((d) => `"${d}"`).join(', ')}.`);

  const agreed = `${agreedTo(note)}\n${profile}`;
  for (const offer of OFFERS) {
    const made = plain.match(offer);
    if (made && !offer.test(agreed)) problems.push(`The owner hasn’t offered this: "${made[0]}".`);
  }
  for (const { claim, said } of ACTIONS) {
    const claimed = reply.match(claim);
    if (claimed && !said.test(note)) problems.push(`Nobody told you the business did this, or will: "${claimed[0]}".`);
  }
  if (ABOUT_THE_REVIEW.test(reply)) problems.push('It asks them to leave, change or remove a review or a comment.');
  if (OWED.test(reply)) problems.push('It brings up money they owe, which isn’t for the public.');
  const hint = cares.includes('private') && reply.match(PRIVATE);
  if (hint) problems.push(`It hints that they are a patient or client: "${hint[0]}".`);
  return problems;
};
