// OURS: checks our legal pages print the company's facts, never guess the
// missing ones, and cover what Meta, LinkedIn and Google ask a privacy policy
// to say.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createElement, FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  LegalFacts,
  legalFacts,
  legalPaths,
  missingFacts,
} from '@gitroom/frontend/ours/legal/legal';
import { PrivacyPolicy } from '@gitroom/frontend/ours/legal/privacy.policy';
import { TermsOfService } from '@gitroom/frontend/ours/legal/terms.of.service';
import { DataDeletion } from '@gitroom/frontend/ours/legal/data.deletion';
import { About } from '@gitroom/frontend/ours/legal/about';
import defaults from '@gitroom/frontend/ours/legal/legal.defaults.json';
import { STANDARD_TRIAL_DAYS } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { INVITE_DAYS, LEFT_DAYS } from '@gitroom/nestjs-libraries/ours/team/team.invites';

const complete: Record<string, string> = {
  NEXT_PUBLIC_LEGAL_COMPANY_NUMBER: '01234567',
  NEXT_PUBLIC_LEGAL_REGISTERED_ADDRESS: '1 Test Street, Testtown, TE1 1ST',
  NEXT_PUBLIC_LEGAL_ICO_NUMBER: 'ZA000000',
  NEXT_PUBLIC_LEGAL_LAST_UPDATED: '01/12/2026',
  NEXT_PUBLIC_LEGAL_EFFECTIVE_DATE: '02/12/2026',
  NEXT_PUBLIC_LEGAL_IN_FORCE: 'true',
  NEXT_PUBLIC_LEGAL_REVIEWED: 'true',
};

const render = (page: FC<{ facts: LegalFacts }>, facts: LegalFacts) =>
  renderToStaticMarkup(createElement(page, { facts }));

const pages = [PrivacyPolicy, TermsOfService, DataDeletion];

describe('legal facts', () => {
  it('uses the defaults and lists what is still to be filled in', () => {
    const facts = legalFacts({});
    expect(facts.companyName).toBe('Steady Lamp Ltd');
    expect(facts.contactEmail).toBe('support@kanosena.com');
    expect(facts.reviewed).toBe(false);
    expect(facts.companyNumber).toBe('17533499');
    expect(facts.registeredAddress).toBe('128 City Road, London, EC1V 2NX');
    expect(facts.lastUpdated).toBe('29/12/2026');
    // paidPlans turns on with live sales (stripe-rollout.md), so follow the file
    expect(facts.paidPlans).toBe(defaults.paidPlans);
    expect(facts.effectiveDate).toBe('19/11/2026');
    expect(facts.inForce).toBe(true);
    // the ICO number is optional, so nothing is missing
    expect(missingFacts(facts)).toEqual([]);
  });

  it('takes every value from the environment when set', () => {
    const facts = legalFacts({
      ...complete,
      NEXT_PUBLIC_LEGAL_CONTACT_EMAIL: 'privacy@example.co.uk',
      NEXT_PUBLIC_LEGAL_PAID_PLANS: 'true',
    });
    expect(missingFacts(facts)).toEqual([]);
    expect(facts.contactEmail).toBe('privacy@example.co.uk');
    expect(facts.reviewed).toBe(true);
    expect(facts.paidPlans).toBe(true);
    expect(facts.effectiveDate).toBe('02/12/2026');
  });
});

describe('legal pages', () => {
  it('are published as final with an effective date by default', () => {
    for (const page of pages) {
      const html = render(page, legalFacts({}));
      expect(html).not.toContain('data-testid="legal-draft"');
      expect(html).not.toContain('[FILL IN');
      expect(html).not.toMatch(/not yet in force/);
      expect(html).toContain('Effective from:');
      expect(html).toContain('19/11/2026');
    }
  });

  it('never claim an ICO registration that has not been set', () => {
    const html = render(PrivacyPolicy, legalFacts({}));
    expect(html).not.toContain('registration number');
    expect(render(PrivacyPolicy, legalFacts(complete))).toContain(
      'registration number ZA000000'
    );
  });

  it('mark missing facts and the draft status instead of guessing', () => {
    const facts = { ...legalFacts({}), companyNumber: '' };
    expect(missingFacts(facts)).toEqual(['companyNumber']);
    for (const page of pages) {
      expect(render(page, facts)).toContain('data-testid="legal-draft"');
    }
    expect(render(PrivacyPolicy, facts)).toContain('[FILL IN: company number]');
    expect(
      render(PrivacyPolicy, legalFacts({ NEXT_PUBLIC_LEGAL_IN_FORCE: 'false' }))
    ).toContain('data-testid="legal-draft"');
  });

  it('print the facts once they are set', () => {
    const facts = legalFacts(complete);
    const html = render(PrivacyPolicy, facts);
    expect(html).toContain('01234567');
    expect(html).toContain('ZA000000');
    expect(html).not.toContain('[FILL IN: company number]');
    expect(html).not.toContain('data-testid="legal-draft"');
  });

  it('privacy policy covers what Meta, LinkedIn and Google ask for', () => {
    const html = render(PrivacyPolicy, legalFacts({}));
    // how users request deletion (Meta Platform Terms 4.b, LinkedIn 5.1)
    expect(html).toContain(`href="${legalPaths.dataDeletion}"`);
    expect(html).toContain('mailto:support@kanosena.com');
    // what we process from the platforms, and the limits on it
    expect(html).toContain('Data from Facebook, Instagram, LinkedIn, Google and TikTok');
    expect(html).toContain('We do not sell, license or buy platform data.');
    // LinkedIn covered by name, with what we receive and how we use it
    expect(html).toContain('<strong>LinkedIn:</strong>');
    expect(html).toContain('We use LinkedIn data only to manage the LinkedIn Pages');
    expect(html).toContain('https://www.linkedin.com/legal/privacy-policy');
    // Google Business Profile covered by name, with the User Data Policy
    // and Limited Use statement Google's brand verification looks for
    expect(html).toContain('<strong>Google Business Profile:</strong>');
    expect(html).toContain('We use Google data only to manage the Business Profiles');
    expect(html).toContain(
      'https://developers.google.com/terms/api-services-user-data-policy'
    );
    expect(html).toContain('including the Limited Use requirements');
    expect(html).toContain('https://policies.google.com/privacy');
    // one "Google user data" block with Google's own headings (brand check)
    expect(html).toContain('id="google-user-data"');
    for (const heading of [
      'What we access:',
      'How we use it:',
      'Who we share it with:',
      'How we store and protect it:',
      'How long we keep it:',
      'Removing our access:',
      'Limited Use:',
    ]) {
      expect(html).toContain(`<strong>${heading}</strong>`);
    }
    expect(html).toContain('AI-generated non-consensual intimate imagery');
    expect(html).toContain('href="#google-user-data"');
    // TikTok covered by name (TikTok app review guidelines)
    expect(html).toContain('<strong>TikTok:</strong>');
    expect(html).toContain('https://www.tiktok.com/legal/page/eea/privacy-policy/en');
    // payments go through Stripe, which is listed as a provider
    expect(html).toContain('Stripe Payments UK, Ltd.');
    // plans, trials and usage are tracked by Autumn, listed as a provider
    expect(html).toContain('Recase, Inc. (Autumn)');
    // service emails go through Cloudflare Email Sending, listed as a provider
    expect(html).toContain('Cloudflare, Inc. (Email Sending)');
    expect(html).not.toContain('We do not use an email delivery provider yet');
    // AI disclosures (LinkedIn developer AI policy, section III)
    expect(html).toContain('AI can still make mistakes');
    // the right to complain to the ICO
    expect(html).toContain('ico.org.uk/make-a-complaint');
  });

  it('terms ban sexual or intimate images, as Google asks of apps', () => {
    const terms = render(TermsOfService, legalFacts({}));
    expect(terms).toContain(
      'make, change or share sexual or intimate images of any person'
    );
    expect(terms).toContain('including images made or altered with AI');
  });

  it('covers YouTube, Pinterest and Bluesky before they are offered', () => {
    const privacy = render(PrivacyPolicy, legalFacts({}));
    expect(privacy).toContain('<strong>YouTube:</strong>');
    expect(privacy).toContain('<strong>Pinterest:</strong>');
    expect(privacy).toContain('<strong>Bluesky:</strong>');
    // YouTube API Services Developer Policies, section III.A
    expect(privacy).toContain('uses YouTube API Services');
    expect(privacy).toContain('https://policies.google.com/privacy');
    expect(privacy).toContain(
      'https://security.google.com/settings/security/permissions'
    );
    expect(privacy).toContain('within 7 days');
    // the limits in section 5 apply to them too
    expect(privacy).toContain(
      'Everything in this section applies equally to what we receive from Threads, YouTube, Pinterest, Bluesky, X, Telegram, Discord, Mastodon, Tumblr, Reddit, Slack, Twitch, Kick, Dribbble, MeWe, Whop, DEV, WordPress and Listmonk.'
    );
    expect(privacy).toContain('We never ask for your main Bluesky password.');
    expect(privacy).toContain(
      'https://policy.pinterest.com/en-gb/privacy-policy'
    );

    const terms = render(TermsOfService, legalFacts({}));
    expect(terms).toContain('href="https://www.youtube.com/t/terms"');
    expect(terms).toContain('you agree to be bound by');
    expect(terms).toContain('Community Guidelines');

    const deletion = render(DataDeletion, legalFacts({}));
    expect(deletion).toContain('<strong>YouTube:</strong>');
    expect(deletion).toContain('<strong>Pinterest:</strong>');
    expect(deletion).toContain('<strong>Bluesky:</strong>');
    expect(deletion).toContain(
      'Data we received from YouTube is deleted within 7 days'
    );
  });

  it('covers X, Telegram, Discord and Mastodon before they are offered', () => {
    const platforms = ['X', 'Telegram', 'Discord', 'Mastodon'];
    const privacy = render(PrivacyPolicy, legalFacts({}));
    const deletion = render(DataDeletion, legalFacts({}));
    for (const platform of platforms) {
      // what we receive and what we do with it, then how to remove access
      expect(privacy).toContain(`<strong>${platform}:</strong>`);
      expect(deletion).toContain(`<strong>${platform}:</strong>`);
    }
    expect(privacy).toContain('Information from X, Telegram, Discord and Mastodon');
    // X statistics are switched off (DISABLE_X_ANALYTICS), so we say we don't read them
    expect(privacy).toContain('We do not read your timeline, your followers, the posts you have liked or statistics about your posts.');
    // looking up an account while a name is typed is switched off (ours/x/x.provider.ts)
    expect(privacy).not.toContain('matching public X accounts');
    expect(privacy).toContain('We do not keep other messages from your chat.');
    expect(privacy).toContain('It does not read the messages in your server.');
    for (const url of [
      'https://x.com/en/privacy',
      'https://telegram.org/privacy',
      'https://discord.com/privacy',
      'https://mastodon.social/privacy-policy',
    ]) {
      expect(privacy).toContain(`href="${url}"`);
    }

    const terms = render(TermsOfService, legalFacts({}));
    expect(terms).toContain(
      'not affiliated with, endorsed by or supported by X, Telegram, Discord or Mastodon'
    );
    expect(deletion).toContain('X, Telegram, Discord and Mastodon');
  });

  // OURS (2026-12-22): the wording comes before OURS_SIGNUP_SOURCE is on
  it('describes the sign-up source label once it is switched on', () => {
    const before = render(PrivacyPolicy, legalFacts({ NEXT_PUBLIC_LEGAL_SIGNUP_SOURCE: 'false' }));
    expect(before).toContain('the page you first landed on, the website that referred you');
    expect(before).toContain('and the sign-up source described in section 2');
    const after = render(PrivacyPolicy, legalFacts({ NEXT_PUBLIC_LEGAL_SIGNUP_SOURCE: 'true' }));
    expect(after).toContain('a short label showing which of our pages or adverts you came from');
    expect(after).toContain('We don’t store it in your browser or share it.');
    expect(after).not.toContain('sign-up source described in section 2');
    expect(after).not.toContain('any campaign tag in the link');
    expect(after).toContain('browser type), and the sign-up source');
    expect(before).not.toContain('browser type), and the sign-up source');
  });

  it('covers every other platform we may offer before it is offered', () => {
    const privacy = render(PrivacyPolicy, legalFacts({}));
    const deletion = render(DataDeletion, legalFacts({}));
    const terms = render(TermsOfService, legalFacts({}));
    for (const platform of [
      'Tumblr',
      'Reddit',
      'Slack',
      'Twitch',
      'Kick',
      'Dribbble',
      'MeWe',
      'Whop',
      'DEV (dev.to)',
      'WordPress',
      'Listmonk',
    ]) {
      // what we receive and what we do with it
      expect(privacy).toContain(`<strong>${platform}:</strong>`);
    }
    for (const platform of [
      'Tumblr',
      'Reddit',
      'Slack',
      'Twitch',
      'DEV',
      'WordPress',
      'Listmonk',
      'Kick, Dribbble, MeWe and Whop',
    ]) {
      // how to remove our access on the platform
      expect(deletion).toContain(`<strong>${platform}:</strong>`);
    }
    // Tumblr's API agreement: say we use Tumblr and that Tumblr did not build or endorse us
    expect(privacy).toContain('uses the Tumblr API, but was not built or endorsed');
    expect(terms).toContain('uses the Tumblr API, but was not built or endorsed');
    // keys and passwords are never the main password, and are stored encrypted
    expect(privacy).toContain('application password (never your main');
    expect(privacy).toContain('We store it encrypted');
    expect(privacy).toContain('We do not read your subscribers&#x27;');
    expect(terms).toContain('such as a subreddit&#x27;s rules on self-promotion');
    expect(deletion).toContain('WordPress application password or Listmonk API token');
    for (const url of [
      'https://www.tumblr.com/privacy',
      'https://www.reddit.com/policies/privacy-policy',
      'https://slack.com/trust/privacy/privacy-policy',
      'https://legal.twitch.com/legal/privacy-notice/',
      'https://kick.com/privacy-policy',
      'https://dribbble.com/privacy',
      'https://whop.com/privacy',
      'https://dev.to/privacy',
    ]) {
      expect(privacy).toContain(`href="${url}"`);
    }
  });

  it('covers Threads, with how to remove access in Threads', () => {
    const privacy = render(PrivacyPolicy, legalFacts({}));
    expect(privacy).toContain('<strong>Threads:</strong>');
    expect(privacy).toContain('Threads is part of Meta');

    const terms = render(TermsOfService, legalFacts({}));
    expect(terms).toContain('applies equally to Threads');

    const deletion = render(DataDeletion, legalFacts({}));
    expect(deletion).toContain('<strong>Threads:</strong>');
    expect(deletion).toContain('Website permissions');

    const about = render(About, legalFacts({}));
    expect(about).toContain('Threads profile');
  });

  it('covers the AI features and their providers before they are switched on', () => {
    const privacy = render(PrivacyPolicy, legalFacts({}));
    // brand memory: what we keep, what for, and the owner's controls
    expect(privacy).toContain('Learning how you like posts written.');
    expect(privacy).toContain('never facts about');
    expect(privacy).toContain('change, switch off or delete any');
    expect(privacy).toContain(
      'Lessons you switch off or delete are kept out of sight'
    );
    // photo touch-ups go to Google, search figures to DataForSEO
    expect(privacy).toContain('<strong>Photo touch-ups.</strong>');
    expect(privacy).toContain('SynthID');
    expect(privacy).toContain('Google (Gemini API, a paid Google Cloud service)');
    expect(privacy).toContain('DataForSEO OÜ');
    expect(privacy).toContain('<strong>Searches you watch:</strong>');
    expect(privacy).toContain('blog posts');

    const terms = render(TermsOfService, legalFacts({}));
    expect(terms).toContain('4. AI drafts and other AI features');
    expect(terms).toContain('Blog posts are drafts for your own website.');
    expect(terms).toContain('Only touch up photos you took');
    expect(terms).toContain('promise any position in search results');
    // UK GDPR Article 28(3): the details a processor contract must set out
    expect(terms).toContain('<strong>What and how long:</strong>');
    expect(terms).toContain('<strong>Kinds of personal data:</strong>');
    expect(terms).toContain('<strong>Whose data:</strong>');
    expect(terms).toContain('tell you by email before');
  });

  it('every page links to every public page and never names upstream', () => {
    for (const page of pages) {
      const html = render(page, legalFacts({}));
      for (const path of Object.values(legalPaths)) {
        expect(html).toContain(`href="${path}"`);
      }
      // the repository URL (postiz-app) is fine; the product name is not
      expect(html).not.toMatch(/\bPostiz\b/);
    }
  });
});

describe('about page', () => {
  it('is a plain public page that links to the legal pages and log-in', () => {
    const html = render(About, legalFacts({}));
    // the website address given to Meta and LinkedIn: not a draft legal page
    expect(html).not.toContain('data-testid="legal-draft"');
    expect(html).not.toContain('[FILL IN');
    for (const path of Object.values(legalPaths)) {
      expect(html).toContain(`href="${path}"`);
    }
    expect(html).toContain('href="/auth/login"');
    expect(html).toContain('mailto:support@kanosena.com');
    expect(html).not.toMatch(/\bPostiz\b/);
  });

  it('says what each connected platform is used for', () => {
    const html = render(About, legalFacts({}));
    for (const platform of ['Facebook Page', 'Instagram professional account', 'LinkedIn Page']) {
      expect(html).toContain(platform);
    }
    expect(html).toContain('Nothing is published until the business owner has');
    expect(html).toContain('Approving a weekly draft doesn’t schedule it');
    expect(html).toContain('calendar');
    expect(html).not.toMatch(/we handle the rest|approved posts go out|only approved posts are scheduled/i);
  });
});

// QA pass 10/12/2026: the app's About page listed Threads and LinkedIn as
// connectable while kanosena.com said they are on the way.
describe('platforms on the About page and in the terms', () => {
  // the unpaid wording, whatever the default is once live sales open
  const facts = legalFacts({ ...complete, NEXT_PUBLIC_LEGAL_PAID_PLANS: 'false' });
  it('separates the platforms customers can connect from those waiting for approval', () => {
    const html = render(About, facts);
    const available = html.indexOf('Available now');
    const waiting = html.indexOf('Waiting for the platform');
    expect(available).toBeGreaterThan(-1);
    expect(waiting).toBeGreaterThan(available);
    for (const platform of [
      'Facebook Page',
      'Instagram professional account',
      'X account',
      'Tumblr blog',
      'Discord server',
    ]) {
      const at = html.indexOf(platform);
      expect(at).toBeGreaterThan(available);
      expect(at).toBeLessThan(waiting);
    }
    for (const platform of ['Threads profile', 'LinkedIn Page']) {
      expect(html.indexOf(platform)).toBeGreaterThan(waiting);
    }
  });

  it('says in the terms which platforms are available now', () => {
    const html = render(TermsOfService, facts);
    // the app's own list is the source; the terms never name a fixed set
    expect(html).toContain('The app lists the platforms you can choose');
    expect(html).not.toContain('Facebook and Instagram are available now');
    expect(html).not.toContain('Facebook, Instagram, LinkedIn and Google Business Profile accounts you connect');
  });

  // the app gives every business a 14-day trial (OURS_TRIAL_DAYS); the terms
  // must explain the no-card trial, expiry pause, and unavailable paid plans
  // without test-payment placeholder text, upgrading or plan-page pricing claims
  it('explains the no-card free trial and what happens when it ends', () => {
    const html = render(TermsOfService, facts);
    const fees = html.match(/<section id="fees"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(fees).toContain('14-day free trial');
    expect(fees).toContain('do not need a payment card');
    expect(fees).toContain('will not charge you automatically or move you to a paid plan');
    expect(fees).toContain('writing and scheduling new posts pause');
    expect(fees).toContain('posts you have already scheduled still go out unless you cancel them');
    expect(fees).toContain('Paid plans are not currently available to new customers');
    expect(fees).toContain('Prices shown for new plans are provisional');
    expect(fees).toContain('will not charge you for a new plan without first');
    expect(fees).toContain('showing you the price and terms and getting your separate agreement');
    expect(fees).not.toMatch(/£\d+/);
    expect(html).not.toMatch(/while we test|test mode/i);
    expect(html).not.toMatch(
      /payment screen|takes no real money|not taking payments yet|early access|test payment|contact you before you can pay/i
    );
    expect(html).not.toMatch(
      /until you choose a paid plan|choose a paid plan|choose a plan|upgrade|upgrading|buy a plan|pay for a plan/i
    );
    expect(html).not.toMatch(
      /Plan and usage|monthly prices are shown|plans and monthly prices/i
    );
  });
});

// Launch wording (20/12/2026): the AI assistant connector (on since
// 10/12/2026), what Stripe tells us, sign-in limits, what deletion keeps, and
// the paid-plan terms that only show once live sales are on.
describe('launch wording', () => {
  it('privacy policy covers connected AI assistants and sign-in limits', () => {
    const html = render(PrivacyPolicy, legalFacts({}));
    expect(html).toContain('If you connect an AI assistant');
    expect(html).toContain('It can never publish or schedule a post');
    expect(html).toContain('With the AI assistant apps you connect,');
    expect(html).toContain('as a separate controller, not as our service provider');
    expect(html).toContain('Counts of recent sign-in attempts');
    expect(html).toContain('Let the AI assistant apps you connect read your account');
    expect(html).toContain('and to the AI assistant apps you connect, at your');
    expect(html).toContain('15 minutes');
    expect(html).toContain('Stripe also asks for your billing address');
    expect(html).toContain('the currency you pay in');
  });

  it('data deletion page says which one-way codes stay', () => {
    const html = render(DataDeletion, legalFacts({}));
    const keep = html.match(/<section id="what-we-keep"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(keep).toContain('One-way codes (hashes)');
    expect(keep).toContain('the ID of any account you sign in with');
    expect(keep).toContain('a free trial cannot be');
  });

  it('terms describe paid plans only once paid plans are switched on', () => {
    const fees = (facts: LegalFacts) =>
      render(TermsOfService, facts).match(/<section id="fees"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    const off = fees(legalFacts({ NEXT_PUBLIC_LEGAL_PAID_PLANS: 'false' }));
    expect(off).toContain('Paid plans are not currently available to new customers');
    expect(off).not.toContain('renews automatically');
    expect(off.replace(/\s+/g, ' ')).toContain('You do not need a payment card to start it. When the trial ends, we will not charge you automatically');
    const on = fees(legalFacts({ NEXT_PUBLIC_LEGAL_PAID_PLANS: 'true', NEXT_PUBLIC_LEGAL_BIGGER_PLANS: 'false' }));
    expect(on).not.toContain('Paid plans are not currently available');
    expect(on).toContain(`${STANDARD_TRIAL_DAYS}-day free trial`);
    expect(on).toContain('renews automatically each month until you cancel it');
    // the free trial takes a card and charges at the end
    expect(on).not.toContain('need a payment card');
    expect(on).toContain('add a payment card to start it and pay nothing during it');
    expect(on).toContain('automatically, then every month, unless you cancel before the');
    expect(on.replace(/\s+/g, ' ')).toContain('a reminder 4 to 2 days before your first payment, and then before a payment about every six months, 8 to 5 days before it');
    // OURS (2026-12-25): one that started when it was 14 days
    expect(on.replace(/\s+/g, ' ')).toContain('If your trial was 14 days long when you started it, it stays 14 days long, and we will email your reminders on the days we told you then.');
    // 14 days, in the words of the plan screen (autumn/agreement.ts)
    expect(on).toContain('Full refund in the first 14 days');
    expect(on).toContain('Cancel for a full refund');
    const said = on.replace(/\s+/g, ' ');
    expect(said).toContain('if you cancel within 14 days of your first payment, we refund it in full');
    expect(said).toContain('or email ');
    expect(said).toContain('We take nothing off for the days you used');
    expect(said).toContain('not available if we have already given you the full refund for the first 14 days');
    expect(said).toContain('If your last payment failed, we may still try to take it');
    expect(said).toContain('the price shown is all you pay us');
    expect(on).toContain('If your trial started without a card, it');
    expect(on).toContain('cancel at any time on the Plan page');
    expect(on).toContain('at least 30 days before a new price applies');
    expect(on).toContain('within 120 days of your last payment');
    expect(on).toContain('not registered');
    expect(on).toContain('still try to publish posts you have');
    // the price itself lives on the Plan page, never in the terms
    expect(on).not.toMatch(/[£€$]\d+/);
  });

  // OURS (2026-12-24)
  it('terms cover paying by the year and changing plan only once those are on sale', () => {
    const terms = (on: string) =>
      render(TermsOfService, legalFacts({ NEXT_PUBLIC_LEGAL_PAID_PLANS: 'true', NEXT_PUBLIC_LEGAL_BIGGER_PLANS: on })).replace(/<!-- -->/g, '').replace(/\s+/g, ' ');
    const off = terms('false');
    expect(off).not.toMatch(/by the year|or year|Changing your plan/);
    const on = terms('true');
    expect(on).toContain('every month (or every year, if you chose to pay by the year), unless you cancel');
    expect(on).toContain('If you pay by the year, we will email you two reminders before each renewal: one 35 to 28 days before it, and one 8 to 5 days before it. If you start with a free trial, we will email you two before your first yearly payment too: one 6 to 5 days before it, and one 4 to 2 days before it. If you ask to move');
    expect(on).toContain('If you ask to move to another plan with less notice than that, the email that confirms the move takes the place of any reminder there is no longer time for. If your trial');
    expect(off).toContain('unless you cancel before the trial ends. We will email you a reminder 4 to 2 days before your first payment, and then before a payment about every six months, 8 to 5 days before it. If your trial');
    expect(on).toContain('already scheduled, unless you cancel them. This does not apply when we refund only what you paid to move to a bigger plan.');
    expect(on).toContain('Your plan renews automatically each month or each year until you cancel it.');
    expect(on).toContain('from your first yearly payment, and from each renewal. If you were paying by the month before that, we also refund what we took off the year for the rest of that month.');
    expect(on).toContain('not refund the month or year you are in');
    expect(on).toContain('if you pay by the month and ask within 120 days');
    expect(on).toContain('If you change from paying by the month to paying by the year, that starts straight away too: you pay for the year that day, less the part of the month you have paid for and not used. Any other move happens when the month or year you have paid for ends, and you pay the new price from then. You cannot change plan during a free trial, only once it has ended. You can take back a move that has not happened yet.');
    expect(on).toContain('we will put you back on the plan you had and refund what you paid to move');
    expect(on.match(/any part of a month or year you have paid for/g)).toHaveLength(3);
    // no space lost or doubled where the words change
    expect(on).not.toMatch(/ [,.]|yearyou|monthyou/);
  });

  // OURS (2026-12-23)
  it('terms are for anyone, and a private customer keeps their legal rights', () => {
    const html = render(TermsOfService, legalFacts({ NEXT_PUBLIC_LEGAL_BIGGER_PLANS: 'false' })).replace(/\s+/g, ' ');
    expect(html).toContain('for a business, an organisation or yourself');
    expect(html).not.toContain('is for businesses');
    // the limits come after the heading for business customers only
    const section = (id: string) => html.match(new RegExp(`<section id="${id}"[^>]*>[\\s\\S]*?</section>`))?.[0] ?? '';
    const [privately, business] = section('liability').split('for a business or organisation</p>');
    expect(privately).toContain('The limits below do not apply to you.');
    expect(privately.match(/negligence, or for fraud|negligence, for fraud/g)).toHaveLength(2);
    expect(privately).toContain('reasonable care and skill');
    for (const limit of ['£100', 'loss of profits', 'cover our reasonable losses']) {
      expect(privately).not.toContain(limit);
      expect(business).toContain(limit);
    }
    expect(section('who')).toContain('Nothing in these terms takes them away');
    expect(section('platforms')).toContain('unless that is our fault');
    expect(section('ending').match(/we will refund any part of a month/g)).toHaveLength(2);
    expect(section('changes')).toContain('We will email you at least 30 days before a significant change');
    expect(section('changes')).toContain('we will refund any part of a month you have paid for and do not use');
    const general = section('general');
    expect(general).toMatch(/If you use \S+ for a business or organisation, its courts have exclusive jurisdiction/);
    expect(general).toMatch(/If you use \S+ for a business or organisation, these terms, our privacy policy and the plan details/);
    expect(general).toContain('what we told you before you agreed counts as well');
    expect(general).toContain('courts of the country you live in');
  });

  it('terms name the countries our plans are closed in only once plans are sold', () => {
    const who = (on: string) => render(TermsOfService, legalFacts({ NEXT_PUBLIC_LEGAL_PAID_PLANS: on })).replace(/\s+/g, ' ');
    expect(who('true')).toContain('our plans, including the free trial, in every country');
    expect(who('true')).toContain('do not offer them in the EU, Iceland, Liechtenstein or Norway');
    expect(who('false')).not.toMatch(/Liechtenstein|before you give a card/);
    for (const on of ['true', 'false']) expect(who(on)).toContain('where sanctions or other laws forbid us');
  });

  it('privacy policy covers private customers and the country we ask for', () => {
    const html = render(PrivacyPolicy, legalFacts({})).replace(/\s+/g, ' ');
    expect(html).toMatch(/If you use \S+ for a business or organisation and put other people&#x27;s personal data into it/);
    expect(html).toContain('for yourself, we are the controller of the personal data about other people');
    expect(html).toContain('On plans that include it, it also reads your public website');
    expect(html).toContain('Ask which country you are in, suggest one from your internet connection');
    expect(html).toContain('The country you chose before starting a plan');
    expect(html).toContain('the one made from your email address when you start a free trial');
  });
});

// The guided first week (22/12/2026): how far a new owner gets, two questions
// and the reminders they ask for. The words show only once switched on.
describe('guided first week wording', () => {
  it('shows on the pages only once it is switched on', () => {
    const words = (on: string) => {
      const facts = legalFacts({ NEXT_PUBLIC_LEGAL_FIRST_WEEK: on });
      const html = render(PrivacyPolicy, facts) + render(DataDeletion, facts);
      return [
        'Your first steps:',
        'Answers to our questions:',
        'Your choice about reminders:',
        'See how far new customers get',
        'Email you up to three reminders about your first post',
        'Keep your address on a block list',
        'Amazon Web Services EMEA SARL (Amazon SES)',
        'Your first steps, your answers to our questions',
        'on the block list for reminders',
        'your answers to our questions and your choice about reminders;',
        'Your email address on a block list',
      ].map((text) => html.includes(text));
    };
    expect(words('false')).not.toContain(true);
    expect(words('true')).not.toContain(false);
  });

  it('is published before the live site uses any of it', () => {
    const wrangler = readFileSync(
      new URL('../../../../../ours/deploy/cloudflare/wrangler.jsonc', import.meta.url),
      'utf8'
    );
    const live = (name: string) => new RegExp(`^\\s*"${name}":\\s*"([^"]*)"`, 'm').exec(wrangler)?.[1];
    expect(live('EMAIL_PROVIDER')).toBe('nodemailer');
    // the default for kanosena.com's copies, and what the app's own pages use
    const published = defaults.firstWeek &&
      legalFacts({ NEXT_PUBLIC_LEGAL_FIRST_WEEK: live('NEXT_PUBLIC_LEGAL_FIRST_WEEK') }).firstWeek;
    if (!published) expect(wrangler).not.toMatch(/"OURS_FIRST_WEEK_\w*"\s*:/);
    // the words name Amazon SES in Sweden: another sender or region needs its own
    const sender = live('OURS_FIRST_WEEK_REMINDERS');
    if (sender) expect([sender, live('SES_REGION')]).toEqual(['ses', 'eu-north-1']);
  });
});

// OURS (2026-12-24): invitations by email, and accounts with no business left.
describe('team invitation wording', () => {
  it('shows only once it is switched on, and says what the code does', () => {
    const words = (on: string) => {
      const html = render(PrivacyPolicy, legalFacts({ NEXT_PUBLIC_LEGAL_TEAM_INVITES: on })).replace(/\s+/g, ' ');
      return [
        'Invitations:',
        'we got your address from the person named in the email',
        `for 30 days after it runs out. An invitation lasts ${INVITE_DAYS} days`,
        `Closed for you after ${LEFT_DAYS} days`,
      ].map((text) => html.includes(text));
    };
    expect(words('false')).not.toContain(true);
    expect(words('true')).not.toContain(false);
  });

  it('is published before the live site sends any', () => {
    const wrangler = readFileSync(
      new URL('../../../../../ours/deploy/cloudflare/wrangler.jsonc', import.meta.url),
      'utf8'
    );
    const own = /^\s*"NEXT_PUBLIC_LEGAL_TEAM_INVITES":\s*"([^"]*)"/m.exec(wrangler)?.[1];
    const published = defaults.teamInvites && legalFacts({ NEXT_PUBLIC_LEGAL_TEAM_INVITES: own }).teamInvites;
    if (!published) expect(wrangler).not.toMatch(/^\s*"OURS_TEAM_INVITES"\s*:\s*"true"/m);
  });
});

// OURS (2026-12-27): public link pages (ours/link-page).
describe('link page wording', () => {
  it('shows on the three pages only once it is switched on', () => {
    const words = (on: string) => {
      const facts = legalFacts({ NEXT_PUBLIC_LEGAL_LINK_PAGE: on });
      const [privacy, terms, deletion] = pages.map((page) => render(page, facts).replace(/\s+/g, ' '));
      return [
        privacy.includes('Your link page:'),
        privacy.includes('If you open a customer&#x27;s link page'),
        privacy.includes('Show your link page to the people who open it'),
        privacy.includes('With anyone who opens your link page.'),
        privacy.includes('The log of visits to link pages'),
        privacy.includes('the page also links to its latest posts. We never pass it to other customers'),
        terms.includes('is public while it is online'),
        terms.includes('Link pages, and how to report one'),
        terms.includes('showing your link page to the people who open it, and passing'),
        deletion.includes('address stops working as soon as your account is deleted'),
        deletion.includes('Report this page'),
      ];
    };
    expect(words('false')).not.toContain(true);
    expect(words('true')).not.toContain(false);
    // off, the sentences it joins read as before
    expect(render(PrivacyPolicy, legalFacts({ NEXT_PUBLIC_LEGAL_LINK_PAGE: 'false' })).replace(/\s+/g, ' ')).toContain(
      'the permissions you allow (see section 2). We never pass it to other customers.'
    );
    expect(render(TermsOfService, legalFacts({ NEXT_PUBLIC_LEGAL_LINK_PAGE: 'false' })).replace(/\s+/g, ' ')).toContain(
      'publishing what you approve to the accounts you connect, and passing it to the AI assistant apps'
    );
  });

  it('is published before the live site has any', () => {
    const wrangler = readFileSync(
      new URL('../../../../../ours/deploy/cloudflare/wrangler.jsonc', import.meta.url),
      'utf8'
    );
    const own = /^\s*"NEXT_PUBLIC_LEGAL_LINK_PAGE":\s*"([^"]*)"/m.exec(wrangler)?.[1];
    const published = defaults.linkPage && legalFacts({ NEXT_PUBLIC_LEGAL_LINK_PAGE: own }).linkPage;
    if (!published) expect(wrangler).not.toMatch(/^\s*"OURS_LINK_PAGE"\s*:\s*"true"/m);
  });
});

// OURS (2026-12-28): PostHog and what our ChatGPT adverts led to, each only
// after a yes (ours/docs/visitors.md).
describe('visitor analytics and advert wording', () => {
  const policy = (analytics: string, adverts: string) =>
    render(PrivacyPolicy, legalFacts({
      NEXT_PUBLIC_LEGAL_VISITOR_ANALYTICS: analytics, NEXT_PUBLIC_LEGAL_ADVERT_RESULTS: adverts,
    })).replace(/\s+/g, ' ');
  const analytics = ['only if you say yes:</strong> the pages you open', 'PostHog, Inc. (PostHog Cloud EU)', '1 year at PostHog', 'Names starting ph_'];
  const adverts = ['What our ChatGPT adverts lead to, only if you say yes', 'With OpenAI, only if you say yes', 'ours_ad_click (cookie)'];
  const found = (html: string, texts: string[]) => texts.map((text) => html.includes(text));

  it('describes each only once it is switched on', () => {
    const off = policy('false', 'false');
    expect(found(off, [...analytics, ...adverts, 'ours_cookie_choice', 'Cookie settings'])).not.toContain(true);
    expect(off).toContain('We do not use advertising cookies or third-party analytics.');

    const one = policy('true', 'false');
    expect(found(one, [...analytics, 'ours_cookie_choice', 'Cookie settings'])).not.toContain(false);
    expect(found(one, adverts)).not.toContain(true);
    expect(one).toContain('Until then nothing is stored or sent for them.');
    expect(one).not.toContain('We do not use advertising cookies');
    expect(one).toContain('href="https://kanosena.com/#cookie-settings"');

    const other = policy('false', 'true');
    expect(found(other, [...adverts, 'ours_cookie_choice', 'Cookie settings'])).not.toContain(false);
    expect(found(other, analytics)).not.toContain(true);
  });

  it('is published before the live site or website uses either', () => {
    const read = (file: string) => readFileSync(new URL(`../../../../../ours/${file}`, import.meta.url), 'utf8');
    const wrangler = read('deploy/cloudflare/wrangler.jsonc');
    const website = read('site/build-pages.mjs');
    const live = (name: string) => new RegExp(`^\\s*"${name}":\\s*"([^"]*)"`, 'm').exec(wrangler)?.[1];
    const facts = legalFacts({
      NEXT_PUBLIC_LEGAL_VISITOR_ANALYTICS: live('NEXT_PUBLIC_LEGAL_VISITOR_ANALYTICS'),
      NEXT_PUBLIC_LEGAL_ADVERT_RESULTS: live('NEXT_PUBLIC_LEGAL_ADVERT_RESULTS'),
    });
    // the default for kanosena.com's copy, and what the app's own page uses
    if (!defaults.visitorAnalytics || !facts.visitorAnalytics) {
      expect(live('OURS_POSTHOG_KEY') ?? '').toBe('');
      expect(website).toContain("const LIVE_POSTHOG_KEY = '';");
    }
    if (!defaults.advertResults || !facts.advertResults) {
      expect(live('OURS_OPENAI_ADS_PIXEL_ID') ?? '').toBe('');
      expect(website).toContain('const LIVE_ADVERT_RESULTS = false;');
    }
    // The policy's "Cookie settings" link opens kanosena.com's, so what the app
    // has on, the website has too.
    expect(/^const LIVE_POSTHOG_KEY = '([^']*)';$/m.exec(website)?.[1]).toBe(live('OURS_POSTHOG_KEY') ?? '');
    expect(/^const LIVE_ADVERT_RESULTS = (\w+);$/m.exec(website)?.[1]).toBe(String(!!live('OURS_OPENAI_ADS_PIXEL_ID')));
    // a secret, never a setting in the public repository
    expect(wrangler).not.toMatch(/"OURS_OPENAI_ADS_API_KEY"\s*:/);
  });
});

// OURS (2026-12-27): Photos to posts sends an owner's photos to Anthropic, and
// one press is their approval. The policy says both before the live site does.
describe('photos to posts wording', () => {
  it('is published before the live site offers it', () => {
    const html = render(PrivacyPolicy, legalFacts({})).replace(/\s+/g, ' ');
    const published = [
      'send the photos you choose, any note you add and what we know about your business to Anthropic',
      'pressing &quot;Create and schedule&quot; is your approval',
      'look at the photos you choose for Photos to posts',
    ].every((text) => html.includes(text));
    expect(published).toBe(true);
  });
});
