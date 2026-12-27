// OURS: our terms of service, for businesses, organisations and private
// customers in any country we sell to. Covers what
// LinkedIn's API Terms (section 5.1 and 8.1), Meta's Platform Terms and
// TikTok's app review guidelines expect an app's own user terms to say. Sources are listed in SOURCES.md (this folder).
import { FC } from 'react';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { LegalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import {
  Email,
  Fact,
  LegalPage,
  List,
  Section,
} from '@gitroom/frontend/ours/legal/legal.page';

export const TermsOfService: FC<{ facts: LegalFacts }> = ({ facts }) => {
  const name = brand.name;
  const email = <Email address={facts.contactEmail} />;
  const link = (href: string, text: string) => (
    <a href={href} className="text-btnPrimary underline underline-offset-2">
      {text}
    </a>
  );
  return (
    <LegalPage title="Terms of service" current={legalPaths.terms} facts={facts}>
      <p>
        These terms are an agreement between you and{' '}
        {facts.companyName} (company number{' '}
        <Fact value={facts.companyNumber} label="company number" />,
        registered office{' '}
        <Fact value={facts.registeredAddress} label="registered office address" />
        ), which provides {name}. In these terms, &quot;we&quot; and
        &quot;us&quot; means {facts.companyName}, and &quot;you&quot; means
        the person, business or organisation that uses {name}. By creating an
        account you agree to them, so please read them.
      </p>

      <Section id="service" title="1. The service">
        <p>
          {name} publishes the posts you approve to the social media accounts
          you connect, at the times you choose. On plans that include it, it
          also reads your public website, builds a profile from it and drafts
          posts from that profile with AI. The app shows what your plan
          includes. The app lists the platforms you
          can choose. Some, such as LinkedIn and Google Business Profile, may
          not work for every account until that platform has approved {name}.
        </p>
        <p>
          Any test or sandbox channel in {name} is labelled as such. Posts to a
          sandbox channel are recorded in {name} only and are never sent to a
          real platform.
        </p>
      </Section>

      <Section id="who" title="2. Who can use it">
        <List>
          <li>
            You can use {name} for a business, an organisation or yourself. You
            must be at least 18.
          </li>
          <li>
            If you use it for a business or organisation, you must have the
            authority to accept these terms for it.
          </li>
          <li>
            If you use it mainly for purposes outside a trade, business or
            profession, you are a &quot;private customer&quot;. You keep all
            the rights the consumer law of the country you live in gives you.
            Nothing in these terms takes them away.
          </li>
          {facts.paidPlans && (
            <li>
              We cannot offer our plans, including the free trial, in every
              country. For now we do not offer them in the EU, Iceland,
              Liechtenstein or Norway. The Plan page tells you before you give
              a card, and you can email {email} to ask us to open in yours.
            </li>
          )}
          <li>
            You must not use {name} where
            sanctions or other laws forbid us to provide it to you.
          </li>
          <li>
            You must give accurate details when you sign up and keep your
            password safe. You are responsible for what happens in your
            account, including what the team members you invite do.
          </li>
          <li>
            Tell us straight away at {email} if you think someone has got into
            your account.
          </li>
        </List>
      </Section>

      <Section id="approval" title="3. Nothing is published without your approval">
        <List>
          <li>
            We only publish a post after you, or a team member you have
            authorised, approves it in {name}.
          </li>
          <li>
            Once you approve a post and choose a time, we publish it at that
            time. You can change or cancel it at any time before it goes out.
          </li>
          <li>
            You are responsible for the posts you approve, including whether
            they are accurate and lawful.
          </li>
        </List>
      </Section>

      <Section id="ai" title="4. AI drafts and other AI features">
        <List>
          <li>
            Drafts are written with the help of AI and are labelled as such.
            We base them only on your business profile: what your website says
            and what you tell us. We do not ask the AI to invent prices,
            offers, reviews, qualifications or other claims about you or your
            business.
          </li>
          <li>
            AI can make mistakes. Check every draft before you approve it, and
            edit or reject anything that is wrong. You can edit any draft
            before it is published.
          </li>
          <li>
            We learn from the changes you make to drafts so that new drafts
            suit you better. You can see, change, switch off or delete what we
            have learned at any time.
          </li>
          <li>
            Blog posts are drafts for your own website. You publish them there
            yourself, and you are responsible for what appears on your site.
          </li>
          <li>
            Only touch up photos you took or have the right to use and edit.
            A touch-up improves a real photo: do not use it to show something
            that is not true, such as work you did not do or a product that
            looks different in real life.
          </li>
          <li>
            Search figures in &quot;Searches that matter&quot; are estimates
            from a third-party data provider. They can be wrong, and we do not
            promise any position in search results.
          </li>
          <li>
            You must not use {name} to make claims you cannot back up, to post
            fake reviews or testimonials, or to mislead people. The advertising
            and consumer protection rules of the UK, or of the country you
            post from, apply to your posts.
          </li>
          <li>
            Please report inaccurate, harmful or offensive AI output to{' '}
            {email}.
          </li>
        </List>
      </Section>

      <Section
        id="platforms"
        title="5. Facebook, Instagram, LinkedIn, Google and TikTok"
      >
        <List>
          <li>
            When you connect an account, you allow {name} to publish to it and
            read the information described in our{' '}
            {link(legalPaths.privacy, 'privacy policy')}. You can disconnect
            it at any time.
          </li>
          <li>
            Your use of those platforms is also governed by their own terms
            and policies, which you must follow.
          </li>
          <li>
            {name} is not affiliated with, endorsed by or supported by Meta,
            LinkedIn, Google or TikTok. We, not they, are responsible for supporting
            you with{' '}
            {name}.
          </li>
          <li>
            The platforms decide what they accept and can change or withdraw
            their services. We are not responsible for a platform rejecting,
            removing or limiting a post, or for a platform being unavailable,
            unless that is our fault.
          </li>
          <li>
            All of this applies equally to Threads, YouTube, Pinterest and
            Bluesky accounts you connect. {name} is not affiliated with,
            endorsed by or supported by Pinterest or Bluesky.
          </li>
          <li>
            It also applies to X, Telegram, Discord and Mastodon accounts,
            channels, groups and servers you connect. {name} is not affiliated
            with, endorsed by or supported by X, Telegram, Discord or Mastodon.
          </li>
          <li>
            It also applies to Tumblr blogs, Reddit communities, Slack
            workspaces, Twitch and Kick channels, and Dribbble, MeWe, Whop and
            DEV accounts you connect, and to your own WordPress site or
            Listmonk server. {name} is not affiliated with, endorsed by or
            supported by any of them. {name} uses the Tumblr API, but was not
            built or endorsed by Tumblr. You must have the right to post where
            you connect, and you must follow each community&apos;s own rules,
            such as a subreddit&apos;s rules on self-promotion. If you send
            email campaigns through Listmonk, you are responsible for having
            your subscribers&apos; consent.
          </li>
          <li>
            <strong>YouTube:</strong> {name} uses YouTube API Services. By
            connecting a YouTube channel to {name}, you agree to be bound by
            the{' '}
            {link('https://www.youtube.com/t/terms', 'YouTube Terms of Service')}
            . By approving a video for YouTube, you confirm that it follows
            YouTube&apos;s{' '}
            {link(
              'https://www.youtube.com/about/policies/#community-guidelines',
              'Community Guidelines'
            )}
            .
          </li>
        </List>
      </Section>

      <Section id="content" title="6. Your content">
        <List>
          <li>
            You keep ownership of your content: the material you upload, the
            details you add, and the posts you approve.
          </li>
          <li>
            You give us permission to store, copy, adapt (for example resize
            an image to fit a platform) and publish your content, only as
            needed to provide {name} to you.
          </li>
          <li>
            You confirm that you have the right to use everything you upload
            or approve, including other people&apos;s photos, names and words,
            and that the website you ask us to read is your own, or you
            have permission to use it.
          </li>
          {facts.linkPage && (
            <>
              <li>
                <strong>Your link page</strong> is public while it is online:
                anyone with its address can open it. You choose what is on it
                and are responsible for it, including the latest posts it shows
                from the channel you pick. Keep it up to date.
              </li>
              <li>
                If your plan ends, your link page stays online until you take
                it down, but you need a plan to change it. Its address cannot
                be changed once the page has been online. When your account is
                deleted, the page stops working straight away, and someone else
                may use the address later, so take it out of your bio and off
                anything you print.
              </li>
            </>
          )}
        </List>
      </Section>

      <Section id="acceptable-use" title="7. Acceptable use">
        <p>You must not use {name} to:</p>
        <List>
          <li>post anything unlawful, defamatory, hateful or harassing;</li>
          <li>
            make, change or share sexual or intimate images of any person,
            including images made or altered with AI;
          </li>
          <li>infringe anyone&apos;s copyright, trade marks or privacy;</li>
          <li>send spam, or post on accounts you are not authorised to manage;</li>
          <li>
            try to get around our security, overload the service, or access
            other customers&apos; data;
          </li>
          <li>read websites you have no right to ask us to read.</li>
        </List>
        {facts.linkPage && (
          <>
            <p className="font-[600]">Link pages, and how to report one</p>
            <List>
              <li>
                A link page must be about you or a business you are allowed to
                speak for. You must not use one to pretend to be someone else
                or to send people to scams or harmful software.
              </li>
              <li>
                Illegal content is not allowed on a link page, or behind its
                links. That includes terrorism content, child sexual abuse
                material, and other illegal content such as fraud, threats,
                hate, and selling illegal drugs or weapons. When we find out
                about any, we take the page down as quickly as we can.
              </li>
              <li>
                <strong>To report a page,</strong> press &quot;Report this
                page&quot; at the bottom of it, or email {email} with its
                address and what is wrong. You do not need an account. A person
                looks at every report, and we take down pages that are illegal
                or break these terms.
              </li>
              <li>
                <strong>If we take your page down,</strong> the Link page
                screen tells you. If you think we got it wrong, or you are
                unhappy with what we did about a report, email {email}. We will
                look again and tell you what we decided.
              </li>
            </List>
          </>
        )}
        <p>
          The software behind {name} is open source, published under the GNU
          Affero General Public License version 3. Nothing in these terms
          limits your rights under that licence. The{' '}
          {link(brand.sourceCodeUrl, 'source code')} is available to every
          user.
        </p>
      </Section>

      <Section id="fees" title="8. Fees">
        {/* keep the trial length in step with TRIAL_DAYS (ours/autumn/catalogue.ts)
            and the kanosena.com homepage; without paid plans, with OURS_TRIAL_DAYS */}
        {facts.paidPlans ? (
          <>
            <p>
              New customers can start one 7-day free trial of {name}. You
              add a payment card to start it and pay nothing during it. When
              the trial ends, your paid plan starts and we charge your card
              automatically, then every month{facts.biggerPlans && <>{' '}(or every year, if
              you chose to pay by the year)</>}, unless you cancel before the
              trial ends. {facts.biggerPlans
                ? <>If you pay by the month, we will email you a reminder 4 to 2 days
                  before your first payment after a free trial, and then before a
                  payment about every six months, 8 to 5 days before it. If you pay by the year, we will
                  email you two reminders before each renewal: one 35 to 28 days
                  before it, and one 8 to 5 days before it. If you start with a free trial, we
                  will email you two before your first yearly payment too: one 6 to 5
                  days before it, and one 4 to 2 days before it. If you ask to move to another
                  plan with less notice than that, the email that confirms the move
                  takes the place of any reminder there is no longer time for.</>
                : <>We will email you a reminder 4 to 2
                  days before your first payment, and then before a payment about
                  every six months, 8 to 5 days before it.</>} If your trial was 14 days
              long when you started it, it stays 14 days long, and we will email your
              reminders on the days we told you then. If your trial started without a
              card, it ends by itself and we will not charge you.
            </p>
            <p>
              Before you start, the Plan page shows the plan&apos;s price, the
              currency you will pay in, the date of your first payment, how to
              cancel and what the plan includes. When a trial or plan ends,
              scheduling new posts and connecting new channels pause. Any posts
              you have already scheduled still go out unless you cancel them. Stripe
              takes the payments for us. {facts.companyName} is not registered
              for VAT, so no VAT is added to our prices. If you are a private customer, the
              price shown is all you pay us. If your card is in another
              currency, your bank may charge you for converting it. If you use {name} for a business or
              organisation, any other taxes due where it is based are yours to
              pay.
            </p>
            <List>
              <li>
                {facts.biggerPlans
                  ? <>Plans are paid in advance, by the month or by the year,
                    whichever you choose. Your plan renews automatically each month or
                    each year until you cancel it.</>
                  : <>Plans are paid monthly in advance. Your plan renews
                    automatically each month until you cancel it.</>}
              </li>
              {facts.biggerPlans && (
                <li>
                  <strong>Changing your plan:</strong> you can move to another plan on
                  the Plan page, which shows what you will pay and when before you
                  confirm. A bigger plan paid the same way, by the month or by the
                  year, starts straight away, and you pay the difference in price for the
                  rest of the month or year that day. If you change from paying by the
                  month to paying by the year, that starts straight away too: you pay for
                  the year that day, less the part of the month you have paid for and not
                  used. Any other move happens when
                  the month or year you have paid for ends, and you pay the new price from
                  then. You cannot change plan during a free trial, only once it has
                  ended. You can take back a move that has not happened yet. If you move
                  to a bigger plan paid the same way and change your mind within 14 days,
                  email {email}: we will put you back on the plan you had and refund what you paid to move.
                </li>
              )}
              <li>
                You pay in the currency shown when you first subscribe, and
                later payments stay in that currency.
              </li>
              <li>
                You can cancel at any time on the Plan page, or by emailing{' '}
                {email}. You do not need to give a reason or any notice. Your
                plan then runs to the end of your free trial or of the month{facts.biggerPlans && ' or year'}{' '}
                you have paid for, and does not renew. If your last payment
                failed, we may still try to take it, because it is for the month{facts.biggerPlans && ' or year'}{' '}
                you are in.
              </li>
              <li>
                <strong>Full refund in the first 14 days:</strong> if you
                cancel within 14 days of your first payment, we refund it in
                full. Choose &quot;Cancel for a full refund&quot; on the Plan
                page, or email {email} and tell us you are cancelling.
                Your plan ends straight away and the money goes back to the
                card you paid with, within 14 days. We take nothing off for
                the days you used. This is for everyone{facts.biggerPlans
                  ? <>. If you pay by the month, it is for the first payment only, not later ones.
                    If you pay by the year, you have the same 14 days each time you pay for a year:
                    from your first yearly payment, and from each renewal. If you were paying by the
                    month before that, we also refund what we took off the year for the rest of that month.</>
                  : <>, and for the first payment
                    of a plan only, not later ones.</>}
              </li>
              <li>
                If a payment fails, is refunded or is disputed, you cannot
                schedule new posts or connect new channels until the plan is
                paid for again, at the latest from the end of the period that
                payment covered. We will still try to publish posts you have
                already scheduled, unless you cancel them.{facts.biggerPlans && <>{' '}This does
                not apply when we refund only what you paid to move to a bigger
                plan.</>}
              </li>
              <li>
                After those 14 days, cancelling stops future payments but does
                not refund the month{facts.biggerPlans && ' or year'} you are in.
              </li>
              <li>
                <strong>Refunds after those 14 days:</strong> if you {facts.biggerPlans && 'pay by the month and '}ask within
                120 days of your last payment, we will refund at most one
                month&apos;s fee, once per account. This one is not available if we
                have already given you the full refund for the first 14 days. A
                refund ends your plan. Ask by emailing {email} from the email
                address on your account. We may give other refunds at our
                discretion, and nothing here affects your rights in law, such as a
                right to a refund or to withdraw that the consumer law of
                your country gives you, or if we charged you by mistake.
              </li>
              <li>
                We may change our prices for future {facts.biggerPlans ? 'payments' : 'months'}. We will tell you
                by email at least 30 days before a new price applies to your
                plan, so you can cancel before it does.
              </li>
            </List>
          </>
        ) : (
          <>
          <p>
            New customers start with a 14-day free trial of {name}. You do not
            need a payment card to start it. When the trial ends, we will not
            charge you automatically or move you to a paid plan. At that point,
            writing and scheduling new posts pause. Any posts you have already
            scheduled still go out unless you cancel them.
          </p>
          <p>
            Paid plans are not currently available to new customers. Prices
            shown for new plans are provisional. We will not charge you for a
            new plan without first showing you the price and terms and getting
            your separate agreement.
          </p>
          </>
        )}
      </Section>

      <Section id="availability" title="9. Availability and changes">
        <p>
          We work to keep {name} running and secure, but we cannot promise it
          will always be available or free of errors. We may need to pause it
          for maintenance or to fix problems. We may change features to improve
          them, keep them secure, follow the law or keep up with the platforms.
          We will email you before a change that significantly affects you, as
          section 13 describes.
        </p>
      </Section>

      <Section id="data" title="10. Personal data">
        <p>
          Our {link(legalPaths.privacy, 'privacy policy')} explains how we
          use personal data about you and your team.
        </p>
        <p>
          If you use {name} for a business or organisation and put other
          people&apos;s personal data into it, such as
          a customer in a photo, you are the controller of that data and we
          process it for you. The details of that processing are:
        </p>
        <List>
          <li>
            <strong>What and how long:</strong> providing {name} to you, for as
            long as your account is open, then deleting the data as our{' '}
            {link(legalPaths.privacy, 'privacy policy')} describes;
          </li>
          <li>
            <strong>What we do with it:</strong> storing it, drafting and
            checking posts with AI, learning from your changes how you like
            posts written, touching up photos you choose, publishing what
            you approve to the accounts you connect,{facts.linkPage && <>{' '}showing
            your link page to the people who open it,</>} and passing it to the AI
            assistant apps you connect, with the permissions you allow;
          </li>
          <li>
            <strong>Kinds of personal data:</strong> names, photos, contact
            details and anything else about a person that you put in your
            business profile, drafts, posts, blog posts, photos{facts.linkPage && ', link page'} or messages to
            us;
          </li>
          <li>
            <strong>Whose data:</strong> your customers, your staff and anyone
            else who appears in your content.
          </li>
        </List>
        <p>When we process it, we will:</p>
        <List>
          <li>use it only to provide {name}, on your documented instructions;</li>
          <li>make sure our staff are bound to keep it confidential;</li>
          <li>keep it secure with appropriate technical and organisational measures;</li>
          <li>
            use only the providers listed in our privacy policy, under
            contracts with the same protections, and tell you by email before
            we add or replace one so you can object;
          </li>
          <li>
            transfer it outside the UK only with the safeguards our privacy
            policy describes;
          </li>
          <li>
            help you respond to requests from people exercising their rights,
            and with security, breach notification and impact assessments;
          </li>
          <li>tell you without undue delay if we become aware of a breach affecting it;</li>
          <li>
            delete or return it when you close your account, unless the law
            requires us to keep it;
          </li>
          <li>
            give you the information you need to show that these obligations
            are met, and allow for reasonable audits.
          </li>
        </List>
      </Section>

      <Section id="ending" title="11. Ending the agreement">
        <List>
          <li>
            You can stop using {name} and close your account at any time by
            emailing {email}. See{' '}
            {link(legalPaths.dataDeletion, 'how to delete your data')}.
          </li>
          <li>
            We may suspend or close your account if you seriously or
            repeatedly break these terms, if a platform requires it, or if we
            must do so by law. Where we reasonably can, we will warn you first
            and give you a chance to put things right. If we close your account
            for a reason that is not your fault, we will refund any part of a
            month{facts.biggerPlans && ' or year'} you have paid for and cannot use.
          </li>
          <li>
            We may stop providing {name} altogether by giving you at least 30
            days&apos; notice. If we do, we will refund any part of a month{facts.biggerPlans && ' or year'}{' '}
            you have paid for and cannot use.
          </li>
          <li>
            When the agreement ends, scheduled posts will not be published and
            we will delete your data as our privacy policy describes. Ask us
            before then if you want a copy of your content.
          </li>
        </List>
      </Section>

      <Section id="liability" title="12. Our responsibility to you">
        <p className="font-[600]">For everyone</p>
        <List>
          <li>
            Nothing in these terms limits our liability for death or personal
            injury caused by our negligence, for fraud, or for anything else
            the law does not allow us to limit.
          </li>
        </List>
        <p className="font-[600]">If you are a private customer</p>
        <List>
          <li>
            The law says we must provide {name} with reasonable care and
            skill, and that digital content must be as described, fit for
            purpose and of satisfactory quality. If it is not, you may be
            entitled to have it put right, or to some or all of your money
            back.
          </li>
          <li>
            If we break these terms or do not use reasonable care and skill,
            we are responsible for the loss you suffer that we could both have
            expected. We are not responsible for loss we could not have
            expected, or for business losses.
          </li>
          <li>
            The limits below do not apply to you. Nothing here limits our
            responsibility where the law does not allow it, such as for death
            or injury caused by our negligence, or for fraud.
          </li>
        </List>
        <p className="font-[600]">
          If you use {name} for a business or organisation
        </p>
        <List>
          <li>
            We are not liable for loss of profits, revenue, business, goodwill
            or data, or for any indirect or consequential loss.
          </li>
          <li>
            We are not liable for content you approve, or for what a platform
            does with a post.
          </li>
          <li>
            Otherwise, our total liability to you in any 12-month period is
            limited to the greater of the fees you paid us in that period and
            £100.
          </li>
          <li>
            You agree to cover our reasonable losses if a third party makes a
            claim against us because of content you uploaded or approved.
          </li>
        </List>
      </Section>

      <Section id="changes" title="13. Changes to these terms">
        <p>
          We may update these terms when our service, the law or a
          platform&apos;s rules change, or to make them clearer. We will email
          you at least 30 days before a significant change to these terms or to
          what your plan includes, unless the law or security means it has to
          be sooner. If you do not agree, you can cancel your plan and close
          your account. If you leave because of the change, we will refund any
          part of a month{facts.biggerPlans && ' or year'} you have paid for and do not use.
        </p>
      </Section>

      <Section id="general" title="14. General">
        <List>
          <li>
            If you use {name} for a business or organisation, these terms, our
            privacy policy and the plan details you agreed to are the whole
            agreement between us about {name}. If you are a private customer,
            what we told you before you agreed counts as well.
          </li>
          <li>
            We may transfer this agreement to another business that takes over{' '}
            {name}. If you are a private customer, this will not reduce your
            rights. You may not transfer it without our written agreement.
          </li>
          <li>
            Nobody else has a right to enforce these terms under the Contracts
            (Rights of Third Parties) Act 1999.
          </li>
          <li>
            If a court finds part of these terms unenforceable, the rest still
            applies.
          </li>
          <li>
            These terms are governed by the law of{' '}
            <Fact value={facts.jurisdiction} label="governing law" />. If you use {name} for a
            business or organisation, its courts have exclusive jurisdiction.
          </li>
          <li>
            If you are a private customer, you can also bring a claim in the
            courts of the country you live in, and you keep any protection its
            law gives you that a contract cannot take away.
          </li>
          <li>
            If something has gone wrong, please email {email} first. We reply
            to complaints within 5 working days.
          </li>
        </List>
      </Section>

      <Section id="contact" title="15. Contact us">
        <p>
          Email {email}, or write to {facts.companyName},{' '}
          <Fact value={facts.registeredAddress} label="registered office address" />
          .
        </p>
      </Section>
    </LegalPage>
  );
};
