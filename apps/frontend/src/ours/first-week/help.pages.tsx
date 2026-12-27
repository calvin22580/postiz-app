// OURS (2026-12-22): the short help pages of the guided first week, readable
// without signing in: /help.html and one page per job. Plain steps in our
// screens' own words. Another company's menus change without notice, so those
// steps say what to look for and link to its own help page. Money questions
// are answered on Plan and usage and in the terms, never here.
import { FC, ReactNode } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { Email, LegalPage, List, Section, Steps } from '@gitroom/frontend/ours/legal/legal.page';
import { support } from '@gitroom/frontend/ours/support/support';
import { CHANNEL_NEEDS } from '@gitroom/frontend/ours/first-week/first.week.content';
import { firstWeekFrom } from '@gitroom/nestjs-libraries/ours/first-week/first.week.config';

const Link: FC<{ href: string; children: ReactNode }> = ({ href, children }) => (
  <a
    href={href}
    className="rounded-[4px] text-btnPrimary underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2"
  >
    {children}
  </a>
);

// What to have ready: the same words as the First week page.
const Before: FC<{ channel: string }> = ({ channel }) => (
  <List>{CHANNEL_NEEDS[channel].before.map((line) => <li key={line}>{line}</li>)}</List>
);

const firstWeek = <Link href="/first-week">Your first week</Link>;

interface HelpPage {
  path: string;
  title: string;
  // the line under it on the Help page
  about: string;
  body: () => ReactNode;
}

export const HELP_PAGES = {
  facebook: {
    path: '/help-facebook.html',
    title: 'Connect a Facebook Page',
    about: 'What you need, the steps, and what to do if your Page is missing.',
    body: () => (
      <>
        <Section id="before" title="Before you start">
          <Before channel="facebook" />
        </Section>
        <Section id="steps" title="Connect it">
          <Steps>
            <li>Open {firstWeek}, choose Facebook Page and then Connect.</li>
            <li>Sign in to Facebook with the login that manages your Page.</li>
            <li>Tick the Page you want and leave the permissions on. We use them to list your Pages, publish the posts you schedule and show you how they did.</li>
            <li>Back in {brand.name}, choose the Page and save. It’s now a channel.</li>
          </Steps>
        </Section>
        <Section id="missing" title="If your Page isn’t in the list">
          <List>
            <li>Check you signed in with the Facebook login that manages the Page, not another one saved on your phone or computer.</li>
            <li>Check the Page was ticked when Facebook asked. If not, connect again and tick it.</li>
            <li>If someone else set the Page up, ask them to give your login permission to post on it.</li>
          </List>
        </Section>
      </>
    ),
  },
  instagram: {
    path: '/help-instagram.html',
    title: 'Connect Instagram',
    about: 'The two things Instagram needs first, then the steps.',
    body: () => (
      <>
        <Section id="before" title="Before you start">
          <Before channel="instagram" />
          <p>
            Instagram explains how to{' '}
            <Link href="https://help.instagram.com/502981923235522">switch to a professional account</Link> and how to{' '}
            <Link href="https://help.instagram.com/790156881117411">link it to a Facebook Page</Link>.
          </p>
        </Section>
        <Section id="steps" title="Connect it">
          <Steps>
            <li>Open {firstWeek}, choose Instagram and then Connect.</li>
            <li>Sign in to Facebook, with the login that manages the linked Page. This is how Instagram business accounts are connected.</li>
            <li>Tick both the Page and the Instagram account, and leave the permissions on.</li>
            <li>Back in {brand.name}, choose the Instagram account and save.</li>
          </Steps>
        </Section>
        <Section id="missing" title="If your account isn’t in the list">
          <List>
            <li>Check it’s a business or creator account, not a personal one.</li>
            <li>Check it’s linked to a Page, and that you signed in with a login that manages that Page.</li>
            <li>Connect again and tick both the Page and the Instagram account.</li>
          </List>
        </Section>
      </>
    ),
  },
  others: {
    path: '/help-tumblr-discord.html',
    title: 'Connect Tumblr or Discord',
    about: 'What each one needs and how to connect it.',
    body: () => (
      <>
        <Section id="tumblr" title="Tumblr">
          <Before channel="tumblr" />
          <p>Open {firstWeek}, choose Tumblr and then Connect. Sign in to Tumblr and allow access. Back in {brand.name}, choose the blog and save.</p>
        </Section>
        <Section id="discord" title="Discord">
          <Before channel="discord" />
          <p>
            Open {firstWeek}, choose Discord and then Connect. Choose your server and add the bot. You pick the text channel
            each time you write a post.
          </p>
          <p>If a post doesn’t arrive, check in Discord that the bot can see that text channel and send messages in it.</p>
        </Section>
      </>
    ),
  },
  forms: {
    path: '/help-bluesky-wordpress.html',
    title: 'Connect Bluesky or WordPress',
    about: 'How to make the separate password each one needs, and what to type where.',
    body: () => (
      <>
        <Section id="bluesky" title="Bluesky">
          <Before channel="bluesky" />
          <Steps>
            <li>Make the app password in Bluesky and copy it straight away. Bluesky shows it only once.</li>
            <li>Open {firstWeek}, choose Bluesky and then Connect.</li>
            <li>Leave Bluesky server as it is. Type your Bluesky handle and paste the app password.</li>
          </Steps>
          <p>If it isn’t accepted, check the handle for typing mistakes, then make a new app password and try that.</p>
        </Section>
        <Section id="wordpress" title="WordPress">
          <Before channel="wordpress" />
          <Steps>
            <li>Make the application password in WordPress and copy it straight away. WordPress shows it only once.</li>
            <li>Open {firstWeek}, choose WordPress and then Connect.</li>
            <li>Type your website address, starting with https://, and your WordPress username. Then paste the application password.</li>
          </Steps>
          <p>
            If there’s no Application Passwords part on your profile, or the password isn’t accepted, a security plugin may have
            turned it off. Ask whoever looks after your website, and show them{' '}
            <Link href="https://developer.wordpress.org/advanced-administration/security/application-passwords/">WordPress’s own guide</Link>.
          </p>
        </Section>
      </>
    ),
  },
  post: {
    path: '/help-first-post.html',
    title: 'Write and schedule your first post',
    about: 'From a starter or an empty page to a post in your calendar.',
    body: () => (
      <>
        <Section id="steps" title="The steps">
          <Steps>
            <li>Open {firstWeek} and pick a starter. Fill in the gaps with your own words, or start with an empty post.</li>
            <li>In the editor, read it through and change anything you like. Add a photo if you have one. Instagram always needs a photo or video.</li>
            <li>Pick the day and time it should go out.</li>
            <li>Choose Schedule. On a phone, choose Post, then Schedule. The post is now in your calendar.</li>
          </Steps>
          <p>It goes out at that time on its own. You don’t need to be online.</p>
        </Section>
        <Section id="change" title="Change or remove it">
          <p>Open your <Link href="/launches">calendar</Link> and choose the post. You can edit it, move it or delete it until it goes out.</p>
        </Section>
        <Section id="ideas" title="What to write about">
          <List>
            <li>Who you are and what you do.</li>
            <li>Something you’ve made, fixed or finished, with a photo.</li>
            <li>A question customers often ask, and your answer.</li>
            <li>When you’re open and how to reach you.</li>
          </List>
          <p>Only say what’s true of your business. Check prices, dates and opening hours before you schedule.</p>
        </Section>
      </>
    ),
  },
  problem: {
    path: '/help-post-problem.html',
    title: 'If a post didn’t go out',
    about: 'How to find the reason, put it right and try again.',
    body: () => (
      <>
        <Section id="reason" title="Find the reason">
          <p>
            Open your <Link href="/launches">calendar</Link>. A post that didn’t go out has a red border. Choose it to open it: the
            reason is at the top. On a phone, switch to Week first if you’re looking at the whole month.
          </p>
          <p>
            If it says the post may already be live, look at your Page or account before you do anything else. If it only says that an
            error occurred, check the causes below.
          </p>
        </Section>
        <Section id="causes" title="The usual causes">
          <List>
            <li><strong>The channel was signed out.</strong> This can happen when you change a password or remove our access. Choose the channel in the list beside your calendar and sign in again. On a phone, tap the picture beside Create Post to see the list.</li>
            <li><strong>Something was missing.</strong> Instagram needs a photo or video in every post.</li>
            <li><strong>Permission changed.</strong> Check your login can still post on that Page, account, blog or server.</li>
            <li><strong>The platform had a problem.</strong> If nothing looks wrong, wait a little and try again.</li>
          </List>
        </Section>
        <Section id="again" title="Try again">
          <p>
            First look at your Page or account, in case the post is there after all. If it isn’t, open the post in your calendar, pick a
            new time and choose Update. On a phone, choose Post, then Update.
          </p>
        </Section>
      </>
    ),
  },
} satisfies Record<string, HelpPage>;

export type HelpKey = keyof typeof HELP_PAGES;

export const helpMetadata = (key?: HelpKey): Metadata => ({
  title: `${key ? HELP_PAGES[key].title : 'Help'} | ${brand.name}`,
  description: key ? HELP_PAGES[key].about : `Short guides to getting started with ${brand.name}.`,
});

const Contact: FC = () => (
  <Section id="contact" title="Still stuck?">
    <p>
      Email <Email address={legalFacts().contactEmail} /> and say what you were trying to do and what you saw. Please don’t send
      passwords.
    </p>
    {support.chat && <p>If you’re signed in, you can also press Help in the corner of the screen and chat with us.</p>}
    <p>{support.reply}</p>
  </Section>
);

// The pages describe screens that exist only while the guided first week is on.
export const Help: FC<{ page?: HelpKey }> = ({ page }) => {
  if (!firstWeekFrom()) notFound();
  if (page) {
    const { path, title, body } = HELP_PAGES[page];
    return (
      <LegalPage title={title} current={path} facts={legalFacts()} plain>
        {body()}
        <Contact />
        <p><Link href="/help.html">All help pages</Link></p>
      </LegalPage>
    );
  }
  return (
    <LegalPage title="Help" current="/help.html" facts={legalFacts()} plain>
      <p>Short guides to getting your first posts out. To see where you’re up to, open {firstWeek}.</p>
      <ul className="flex flex-col gap-[18px]">
        {Object.values(HELP_PAGES).map(({ path, title, about }) => (
          <li key={path} className="flex flex-col">
            <span className="text-[17px] font-[600]"><Link href={path}>{title}</Link></span>
            <span>{about}</span>
          </li>
        ))}
      </ul>
      <Section id="money" title="Your trial, plan and card">
        <p>
          <Link href="/plan">Plan and usage</Link> shows your trial dates, your card and how to cancel. The{' '}
          <Link href={legalPaths.terms}>terms of service</Link> have the full details.
        </p>
      </Section>
      <Contact />
    </LegalPage>
  );
};
