// OURS (2026-12-22): the short help pages of the guided first week, readable
// without signing in: /help.html and one page per job. Plain steps in our
// screens' own words. Another company's menus change without notice, so those
// steps say what to look for and link to its own help page.
// OURS (2026-12-25): the pages about the trial, refunds and deleting an account
// say no price or date (Plan and usage does), and nothing the terms don't.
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

// OURS (2026-12-27): what Facebook's sign-in asks for, and what each part is
// for. In step with the scopes in facebook.provider.ts and instagram.provider.ts.
const MetaAllows: FC<{ instagram?: boolean }> = ({ instagram }) => (
  <Section id="permissions" title="What Facebook asks you to allow, and why">
    <p>You sign in on Facebook’s own page, so we never see your password. Facebook then lists what {brand.name} would like to do:</p>
    <List>
      <li><strong>See your Pages, and the business account they may belong to.</strong> So you can choose the right one from a list.</li>
      <li><strong>Create posts.</strong> So the posts you schedule can go out. Nothing is posted until you schedule it.</li>
      <li><strong>Manage comments.</strong> So a first comment or reply you write with your own post goes under it.</li>
      <li><strong>Read {instagram ? 'your account’s' : 'your Page’s'} posts and results.</strong> So you can see how your posts did.</li>
      <li><strong>Read user content on your Page.</strong> Facebook adds this to the list itself. We don’t read or keep what other people write on your Page.</li>
    </List>
    <p>Leave them all on. If you turn one off, the channel may not connect.</p>
    <p>
      To stop, open your calendar, choose the three dots beside the channel, then Delete. This also removes its posts from your
      calendar, and scheduled ones won’t go out. {instagram ? 'Your Instagram account' : 'Your Page'} and what’s already on it stay
      as they are. Or remove {brand.name} in your Facebook settings, under Apps and business integrations. If Facebook offers to
      delete the posts we published for you, leave that box unticked, or they’ll go too.{' '}
      <Link href={legalPaths.dataDeletion}>How to delete your data</Link> has the other platforms.
    </p>
  </Section>
);

const firstWeek = <Link href="/first-week">Your first week</Link>;
const plan = <Link href="/plan">Plan and usage</Link>;
// OURS (2026-12-25): words about paying by the year and changing plan, shown
// with the terms' own (biggerPlans in legal.ts)
const bigger = () => legalFacts().biggerPlans;
const period = () => (bigger() ? 'month or year' : 'month');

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
        <MetaAllows />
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
        <MetaAllows instagram />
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
  trial: {
    path: '/help-trial-payment.html',
    title: 'Your free trial and first payment',
    about: 'What happens when you start, when you pay, and what to do if a payment fails.',
    body: () => (
      <>
        <Section id="start" title="Start your free trial">
          <Steps>
            <li>Sign in, open {plan} and choose your {bigger() && 'plan and your '}country.</li>
            <li>Read “Before you start”. It shows the price and the date of your first payment.</li>
            <li>Choose the button that starts your free trial. Stripe’s secure page opens. Add your card there. You pay nothing that day.</li>
          </Steps>
          <p>The trial lasts 7 days, and there’s one for each owner.</p>
          <p>
            If your trial was 14 days long when you started it, it stays 14 days long, and we’ll email your reminders on the days we told
            you then.
          </p>
        </Section>
        <Section id="payment" title="Your first payment">
          <List>
            <li>When the trial ends, your plan carries on. We take the first payment from your card that day, then one every {period()} until you cancel.</li>
            <li>We email you a reminder 4 to 2 days before the first payment.{bigger() && ' If you pay by the year, we also send an earlier one, 6 to 5 days before it.'}</li>
            <li>{plan} shows the date your trial ends. To be sure you won’t be charged, cancel by the end of the day before (UK time).</li>
            {bigger() && (
              <li>You can’t change plan during the trial. If you don’t want to pay for the one you chose, cancel it before the trial ends, then choose another plan when it does.</li>
            )}
          </List>
          <p>You also have 14 days after your first payment to <Link href="/help-cancel-refund.html#refund">cancel for a full refund</Link>.</p>
        </Section>
        <Section id="failed" title="If a payment doesn’t go through">
          <p>
            Open {plan}, choose Card and billing details and update your card. Until the payment goes through, you can’t schedule new
            posts or connect channels. We’ll still try to publish posts you’ve already scheduled.
          </p>
        </Section>
      </>
    ),
  },
  cancel: {
    path: '/help-cancel-refund.html',
    title: 'Cancel your plan or get a refund',
    about: 'How to cancel, what you get back, and what happens to your posts.',
    body: () => (
      <>
        <Section id="trial" title="During your free trial">
          <p>
            Open {plan}, choose Cancel plan, then Cancel my plan. You can carry on using {brand.name} until the trial ends, and you
            won’t be charged.
          </p>
        </Section>
        <Section id="refund" title={`In the 14 days after your first payment${bigger() ? ', or a payment for a year' : ''}`}>
          <p>
            Open {plan}, choose Cancel for a full refund, then Cancel and refund me. Your plan ends straight away. The whole payment
            goes back to the card you paid with, within 14 days. We take nothing off for the days you used.
          </p>
          <p>
            {bigger()
              ? 'If you pay by the month, this is for your first payment only, not later ones. If you pay by the year, you have the same 14 days each time you pay for a year.'
              : 'This is for the first payment of a plan, not later ones.'}
          </p>
        </Section>
        <Section id="later" title="After those 14 days">
          <p>
            Open {plan}, choose Cancel plan, then Cancel my plan. Your plan carries on until the end of the {period()} you’ve paid for,
            then ends. That {period()} isn’t refunded when you cancel. If your last payment failed, we may still try to take it, because
            it’s for the {period()} you’re in.
          </p>
          <p>
            {bigger() ? 'If you pay by the month, you can' : 'You can'} also ask for a refund within 120 days of your last payment. We’ll refund
            at most one month’s fee, once per account, unless we’ve already given you the 14-day refund. Email{' '}
            <Email address={legalFacts().contactEmail} /> from the email address on your account. A refund ends your plan.
          </p>
        </Section>
        {bigger() && (
          <Section id="moved" title="If you changed your plan">
            <List>
              <li>If the change hasn’t happened yet, you can take it back. Open {plan} and choose the Stay on or Keep paying button.</li>
              <li>
                If you moved to a bigger plan and still pay the same way, by the month or by the year, you can change your mind within 14
                days of moving. Email <Email address={legalFacts().contactEmail} />. We’ll put you back on the plan you had and refund what
                you paid to move.
              </li>
              <li>
                If you moved from paying by the month to paying by the year, choose Cancel for a full refund within 14 days of paying for the
                year. We also refund what we took off the year for the rest of your month. Your plan ends straight away.
              </li>
              <li>If you moved from paying by the year to paying by the month, the 14 days don’t start again.</li>
            </List>
          </Section>
        )}
        <Section id="email" title="You can cancel by email too">
          <p>
            Email <Email address={legalFacts().contactEmail} /> and tell us you’re cancelling. You don’t need to give a reason. The{' '}
            <Link href={`${legalPaths.terms}#fees`}>terms of service</Link> have the full details.
          </p>
        </Section>
        <Section id="after" title="Your posts, and changing your mind">
          <List>
            <li>When your plan ends, you can’t schedule new posts or connect channels. We’ll still try to publish posts you’ve already scheduled. To stop one, open it in your <Link href="/launches">calendar</Link> and delete it.</li>
            <li>If you chose Cancel plan, you can choose Keep my plan any time before it ends. Your payments then carry on.</li>
            <li>Cancelling doesn’t delete your account. For that, see <Link href="/help-delete-account.html">Delete your account</Link>.</li>
          </List>
        </Section>
      </>
    ),
  },
  access: {
    path: '/help-account-access.html',
    title: 'If you think someone got into your account',
    about: 'How to lock them out, what to check, and how to change your password.',
    body: () => (
      <>
        <Section id="password" title="Change your password first">
          <Steps>
            <li>If you’re signed in, open <Link href="/settings">Settings</Link>, then Global Settings, and choose Change password. If you’re not, open <Link href="/auth/forgot">Forgot Password</Link>.</li>
            <li>Open the link we email you. It works for 20 minutes.</li>
            <li>Choose a password you don’t use anywhere else, of at least 12 characters. A few unrelated words work well.</li>
          </Steps>
          <p>If you sign in with another account, such as Google, change the password of that account instead. That doesn’t sign anyone out of Kanosena, so email <Email address={legalFacts().contactEmail} /> too.</p>
          <p>A new password here signs you out everywhere and disconnects your AI assistants, so nobody can use the old one. Your channels and scheduled posts stay as they are.</p>
          <p>If someone may have got into your email too, change that password before this one.</p>
        </Section>
        <Section id="check" title="Then check these">
          <List>
            <li>Your <Link href="/launches">calendar</Link>, for posts you didn’t schedule. Delete any that aren’t yours.</li>
            <li>The channels beside it, for any you didn’t connect or that are missing.</li>
            <li>The people in your business, if you own it: open Settings, then Teams. Remove anyone you don’t recognise, and withdraw any invitation you didn’t send. Your new password doesn’t do that.</li>
            <li>Your Pages and accounts themselves, for posts you didn’t make. Delete those there.</li>
          </List>
        </Section>
        <Section id="removed" title="If you want to remove our access straight away">
          <p>
            You can do that on Facebook and the other platforms themselves. <Link href={legalPaths.dataDeletion}>How to delete your data</Link>{' '}
            shows where. Your Pages stay as they are, but scheduled posts can’t go out until you connect them again.
          </p>
        </Section>
      </>
    ),
  },
  account: {
    path: '/help-delete-account.html',
    title: 'Delete your account',
    about: 'What to do first, the steps, and what happens to your posts.',
    body: () => (
      <>
        <Section id="before" title="Before you start">
          <List>
            <li>Deleting your account can’t be undone. If the business is yours, it’s deleted from {brand.name} too, with its channels and posts. Scheduled posts won’t go out, and anyone you invited loses access.</li>
            <li>If the business is yours and you’ve paid for a plan, <Link href="/help-cancel-refund.html">cancel it</Link> first. If you’re due a refund, ask for it before you delete your account. Any days left on your plan end with your account.</li>
            <li>If you’re on a free trial, you don’t need to cancel. Deleting your account ends the trial and you won’t be charged.</li>
            <li>If you want a copy of your posts and photos, email <Email address={legalFacts().contactEmail} /> first and wait for it. We can’t get them back afterwards.</li>
            <li>If someone invited you to their business, that business isn’t deleted. You leave it, and its plan, channels and posts stay. Don’t cancel its plan.</li>
          </List>
        </Section>
        <Section id="steps" title="Delete it">
          <Steps>
            <li>Open <Link href="/settings">Settings</Link>, then Global Settings.</li>
            <li>Choose Delete Account, then Yes, delete my account.</li>
          </Steps>
          <p>If it says your organisation still has a subscription, cancel your plan, then choose Check again. If your last payment failed, email us instead.</p>
          <p>
            If you can’t sign in, or it still won’t let you, email <Email address={legalFacts().contactEmail} /> from the email address
            on your account, with the subject “Delete my data”.
          </p>
        </Section>
        <Section id="after" title="What’s left afterwards">
          <List>
            <li>Posts that are already published stay on Facebook, Instagram and anywhere else they went. Delete those there.</li>
            <li>We keep a few things, such as billing records. <Link href={legalPaths.dataDeletion}>How to delete your data</Link> lists them, and shows how to remove our access on each platform.</li>
          </List>
        </Section>
        <Section id="channel" title="If you only want to remove one channel">
          <p>
            Open your <Link href="/launches">calendar</Link>, choose the three dots beside the channel, then Delete. This also deletes
            its posts from your calendar, and scheduled ones won’t go out. Only the owner or an admin can do this.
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
      <p>Short guides to your first posts, your plan and your account. To see where you’re up to, open {firstWeek}.</p>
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
