// OURS: the facts our legal pages print about the company behind the service.
// Every value can be overridden with an environment variable, like the brand.
// An empty value is shown on the page as a visible [FILL IN] marker, never
// guessed. The optional ICO number is left out of the page while empty. See ours/README.md ("Legal pages").
import defaults from './legal.defaults.json';
import supportDefaults from '@gitroom/frontend/ours/support/support.defaults.json';
import { chatId } from '@gitroom/frontend/ours/support/support';

export type LegalFacts = {
  companyName: string;
  companyNumber: string;
  registeredAddress: string;
  icoNumber: string;
  contactEmail: string;
  jurisdiction: string;
  lastUpdated: string;
  effectiveDate: string;
  // The pages are published and in force. While false, a "Draft" notice shows.
  inForce: boolean;
  // Paid plans are on sale. While false, the terms say paid plans are not
  // available yet. Turn on together with live sales, never before.
  paidPlans: boolean;
  // We read a new owner's whole website and blog, with their say-so, to learn
  // facts about the business and how they write. While false, the pages don't
  // mention it. Turn on before it (ours/docs/business-learning.md).
  businessLearning: boolean;
  // Firecrawl opens some of those pages for us. Turn on before it.
  firecrawl: boolean;
  // The bigger plans and paying by the year are on sale (OURS_BIGGER_PLANS).
  // While false, the terms only describe one plan paid by the month. Turn on
  // before the switch, never after.
  biggerPlans: boolean;
  // The new wording for the sign-up source label (section 2 and section 11 of
  // the privacy policy). Turn on before OURS_SIGNUP_SOURCE, never after.
  signupSource: boolean;
  // The guided first week is on: it notes how far a new owner gets, asks two
  // questions and sends the reminders they ask for. While false, the pages
  // don't mention it. Turn on before it (ours/docs/guided-first-week.md).
  firstWeek: boolean;
  // Customers can open a live chat. The privacy policy says what that shares
  // only while this is on: it follows the chat the Help button uses.
  liveChat: boolean;
  // Owners can invite people by email (OURS_TEAM_INVITES). While false, the
  // privacy policy doesn't say how long an invitation is kept. Turn on before
  // the switch, never after (ours/README.md, "Team invitations").
  teamInvites: boolean;
  // PostHog shows us how people use the website and app, after a yes. While
  // false, the privacy policy says we use no third-party analytics. Turn on
  // before OURS_POSTHOG_KEY, never after (ours/docs/visitors.md).
  visitorAnalytics: boolean;
  // We tell OpenAI what our ChatGPT adverts led to, after a yes. Turn on
  // before OURS_OPENAI_ADS_PIXEL_ID, never after (ours/docs/visitors.md).
  advertResults: boolean;
  // A solicitor has reviewed the pages. A record only; nothing on the pages
  // depends on it.
  reviewed: boolean;
};

export const legalFacts = (
  env: Record<string, string | undefined> = process.env
): LegalFacts => ({
  companyName: env.NEXT_PUBLIC_LEGAL_COMPANY_NAME || defaults.companyName,
  companyNumber: env.NEXT_PUBLIC_LEGAL_COMPANY_NUMBER || defaults.companyNumber,
  registeredAddress:
    env.NEXT_PUBLIC_LEGAL_REGISTERED_ADDRESS || defaults.registeredAddress,
  icoNumber: env.NEXT_PUBLIC_LEGAL_ICO_NUMBER || defaults.icoNumber,
  contactEmail: env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || defaults.contactEmail,
  jurisdiction: env.NEXT_PUBLIC_LEGAL_JURISDICTION || defaults.jurisdiction,
  lastUpdated: env.NEXT_PUBLIC_LEGAL_LAST_UPDATED || defaults.lastUpdated,
  effectiveDate:
    env.NEXT_PUBLIC_LEGAL_EFFECTIVE_DATE || defaults.effectiveDate,
  inForce:
    (env.NEXT_PUBLIC_LEGAL_IN_FORCE || String(defaults.inForce)) === 'true',
  paidPlans:
    (env.NEXT_PUBLIC_LEGAL_PAID_PLANS || String(defaults.paidPlans)) ===
    'true',
  businessLearning:
    (env.NEXT_PUBLIC_LEGAL_BUSINESS_LEARNING ||
      String(defaults.businessLearning)) === 'true',
  firecrawl:
    (env.NEXT_PUBLIC_LEGAL_FIRECRAWL || String(defaults.firecrawl)) === 'true',
  biggerPlans:
    (env.NEXT_PUBLIC_LEGAL_BIGGER_PLANS || String(defaults.biggerPlans)) ===
    'true',
  signupSource:
    (env.NEXT_PUBLIC_LEGAL_SIGNUP_SOURCE || String(defaults.signupSource)) ===
    'true',
  firstWeek:
    (env.NEXT_PUBLIC_LEGAL_FIRST_WEEK || String(defaults.firstWeek)) ===
    'true',
  liveChat: !!chatId(env.NEXT_PUBLIC_SUPPORT_CHAT || supportDefaults.chat),
  teamInvites:
    (env.NEXT_PUBLIC_LEGAL_TEAM_INVITES || String(defaults.teamInvites)) ===
    'true',
  visitorAnalytics:
    (env.NEXT_PUBLIC_LEGAL_VISITOR_ANALYTICS || String(defaults.visitorAnalytics)) ===
    'true',
  advertResults:
    (env.NEXT_PUBLIC_LEGAL_ADVERT_RESULTS || String(defaults.advertResults)) ===
    'true',
  reviewed:
    (env.NEXT_PUBLIC_LEGAL_REVIEWED || String(defaults.reviewed)) === 'true',
});

// The values a published page must not go out without. The ICO registration
// number is optional: the privacy policy only mentions it once it is set.
const REQUIRED: Array<keyof LegalFacts> = [
  'companyName',
  'companyNumber',
  'registeredAddress',
  'contactEmail',
  'jurisdiction',
  'lastUpdated',
  'effectiveDate',
];

export const missingFacts = (facts: LegalFacts) =>
  REQUIRED.filter((key) => !facts[key]);

// Where the pages live. Top-level paths ending in .html are skipped by the
// frontend proxy, so signed-in and signed-out visitors (and Meta's crawler)
// all reach them without an upstream change.
export const legalPaths = {
  about: '/about.html',
  privacy: '/privacy.html',
  terms: '/terms.html',
  dataDeletion: '/data-deletion.html',
};
