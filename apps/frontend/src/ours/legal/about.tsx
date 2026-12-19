// OURS: public "About" page, served at /about.html. It is the website address
// we give Meta and LinkedIn for the app: what the service does, which social
// accounts it connects and what it does with each, and links to the legal
// pages. Describes features only, never claims about customers or results.
import { FC } from 'react';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { LegalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import {
  Email,
  LegalPage,
  List,
  Section,
  Table,
} from '@gitroom/frontend/ours/legal/legal.page';

export const About: FC<{ facts: LegalFacts }> = ({ facts }) => {
  const name = brand.name;
  const link = (href: string, text: string) => (
    <a href={href} className="text-btnPrimary underline underline-offset-2">
      {text}
    </a>
  );
  return (
    <LegalPage
      title={`How ${name} helps small businesses`}
      current={legalPaths.about}
      facts={facts}
      plain
    >
      <p>
        {name} drafts social media posts for small businesses. You choose
        which posts to schedule. Nothing is published until the business owner has
        approved it.
      </p>

      <p>
        <a
          href="/auth/login"
          className="inline-block rounded-full bg-btnPrimary px-[18px] py-[10px] font-[600] text-white"
        >
          Log in
        </a>
      </p>

      <Section id="how" title="How it works">
        <List>
          <li>
            <strong>Your business profile.</strong> We read your website and
            build a short profile of your business. Every fact shows where it
            came from, and you can edit it.
          </li>
          <li>
            <strong>A week of posts.</strong> We use your profile to draft
            captions and simple branded graphics for the week.
          </li>
          <li>
            <strong>You review.</strong> Check the facts, edit the words or ask
            for a rewrite. Approving a weekly draft doesn’t schedule it on your
            business accounts.
          </li>
          <li>
            <strong>You choose what to share.</strong> Copy the words you want
            into the calendar, choose an account and a time, then schedule
            the post there.
          </li>
        </List>
      </Section>

      <Section id="accounts" title="The social accounts you can connect">
        <p>
          You connect your business&apos;s accounts yourself, through each
          platform&apos;s own login screen. You can disconnect them at any
          time.
        </p>
        {/* Which platforms are open to customers: keep in step with
            ours/site/pages/company.mjs ('now' and 'next'). */}
        <h3 className="font-[600]">Available now</h3>
        <Table
          head={['Platform', 'What we do with it']}
          rows={[
            [
              'Facebook Page',
              'List the Pages you manage so you can choose one, publish the posts you schedule there, add a first comment if you wrote one, and show you reach and engagement for those posts.',
            ],
            [
              'Instagram professional account (linked to a Facebook Page)',
              'Publish the posts you schedule, add a first comment if you wrote one, and show you reach and engagement for those posts.',
            ],
            [
              'X account',
              'Publish the posts you schedule and any replies you write under them. Suggest public accounts when you type @ to mention someone.',
            ],
            [
              'Tumblr blog',
              'Publish the posts you schedule to the blog you choose and show you their likes, reblogs and notes.',
            ],
            [
              'Discord server',
              'Publish the posts you schedule to the text channel you choose. Our bot doesn’t read messages in your server.',
            ],
          ]}
        />
        <h3 className="font-[600]">Waiting for the platform&apos;s approval</h3>
        <p>
          These appear in the app while the platform reviews {name}. Customers
          can connect them once the platform has approved us.
        </p>
        <Table
          head={['Platform', 'What we will do with it']}
          rows={[
            [
              'Threads profile',
              'Publish the posts you schedule, add any follow-up replies you wrote, and show you views and engagement for those posts.',
            ],
            [
              'LinkedIn Page',
              'List the LinkedIn Pages you administer so you can choose one, publish the posts you schedule there, and show you how those posts performed.',
            ],
          ]}
        />
        <p>
          We never post anything you have not approved, never send messages on
          your behalf, and never use data from these platforms for advertising
          or to train AI models.
        </p>
      </Section>

      <Section id="privacy" title="Your data">
        <List>
          <li>{link(legalPaths.privacy, 'Privacy policy')}</li>
          <li>{link(legalPaths.terms, 'Terms of service')}</li>
          <li>{link(legalPaths.dataDeletion, 'How to delete your data')}</li>
        </List>
      </Section>

      <Section id="contact" title="Contact">
        <p>
          Email <Email address={facts.contactEmail} />.
        </p>
      </Section>
    </LegalPage>
  );
};
