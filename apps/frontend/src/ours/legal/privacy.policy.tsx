// OURS: our privacy policy. Written for UK GDPR and the Data Protection Act
// 2018, and for what Meta's Platform Terms (section 4), LinkedIn's API Terms
// (section 5), Google's API Services User Data Policy and TikTok's app review
// guidelines ask a privacy policy to cover. Sources are listed in SOURCES.md (this folder).
import { FC } from 'react';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { LegalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import {
  Email,
  Fact,
  LegalPage,
  List,
  Section,
  Table,
} from '@gitroom/frontend/ours/legal/legal.page';

export const PrivacyPolicy: FC<{ facts: LegalFacts }> = ({ facts }) => {
  const name = brand.name;
  const email = <Email address={facts.contactEmail} />;
  return (
    <LegalPage title="Privacy policy" current={legalPaths.privacy} facts={facts}>
      <p>
        This policy explains what personal data {name} collects, why, how long
        we keep it, who we share it with and the rights you have. {name} is a
        social media service: it publishes posts to the social media accounts you
        connect, only after you approve them. On plans that include it, it also
        reads your public website and drafts posts for you with AI.
      </p>

      <div className="rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[14px]">
        <p className="font-[600]">The short version</p>
        <List>
          <li>We only publish a post after you have approved it.</li>
          <li>
            We use your data to run the service for you. We do not sell it, and
            we do not use it to build advertising profiles.
          </li>
          <li>
            We do not use your data, or anything we receive from Facebook,
            Instagram, LinkedIn, Google or TikTok, to train AI models.
          </li>
          <li>
            If you connect a Google Business Profile, see{' '}
            <a
              href="#google-user-data"
              className="text-btnPrimary underline underline-offset-2"
            >
              how we handle Google user data
            </a>
            .
          </li>
          <li>
            You can ask us to delete your data at any time.{' '}
            <a
              href={legalPaths.dataDeletion}
              className="text-btnPrimary underline underline-offset-2"
            >
              Here is how
            </a>
            .
          </li>
        </List>
      </div>

      <Section id="who-we-are" title="1. Who we are">
        <p>
          {name} is provided by {facts.companyName}, a company registered in{' '}
          <Fact value={facts.jurisdiction} label="country of registration" />{' '}
          with company number{' '}
          <Fact value={facts.companyNumber} label="company number" />. Our
          registered office is{' '}
          <Fact value={facts.registeredAddress} label="registered office address" />
          .
        </p>
        <p>
          {facts.companyName} is the controller of the personal data described
          in this policy, except where section 9 says otherwise.
          {facts.icoNumber && (
            <>
              {' '}We are registered with the Information Commissioner&apos;s
              Office (ICO) under registration number {facts.icoNumber}.
            </>
          )}
        </p>
        <p>
          For anything about your personal data, email {email}. We have not
          appointed a Data Protection Officer, because the law does not require
          one for a business of our size and type. Questions are answered by
          the person responsible for data protection at {facts.companyName}.
        </p>
      </Section>

      <Section id="what-we-collect" title="2. What we collect">
        <p className="font-[600]">Information you give us</p>
        <List>
          <li>
            <strong>Account details:</strong> your name, email address,
            password (stored only in scrambled, hashed form), the name of your
            business or organisation (or your own, if you use {name} for
            yourself), and the team members you invite.
          </li>
          {facts.teamInvites && (
            <li>
              <strong>Invitations:</strong> the email address of each person you
              invite, what they will be able to do, who invited them and when.
              If you were invited, we got your address from the person named in
              the email.
            </li>
          )}
          <li>
            <strong>Preferences:</strong> your time zone, date and clock
            format, language and other settings.
          </li>
          <li>
            <strong>Your content:</strong> drafts, captions, blog posts, images
            and other media you upload, your posting schedule, your approvals,
            edits and rejections, the reasons you give for rejecting a draft,
            and what you ask an AI rewrite to change.
          </li>
          <li>
            <strong>Photos you touch up:</strong> if you use photo touch-ups,
            the photos you upload for them and the touched-up copies. We remove
            location and camera details from a photo when you upload it.
          </li>
          <li>
            <strong>Searches you watch:</strong> if you use &quot;Searches that
            matter&quot;, the search phrases we suggest and you choose to
            watch, and their monthly search figures where we have them.
          </li>
          <li>
            <strong>Business details you add or correct</strong> in your
            business profile.
          </li>
          <li>
            <strong>Messages to us:</strong> what you send when you contact
            support.
            {facts.liveChat && (
              <>
                {' '}If you open our live chat, that includes the contact
                details you give there and technical details such as your IP
                address, rough location and browser.
              </>
            )}
          </li>
          {facts.firstWeek && (
            <>
              <li>
                <strong>Answers to our questions:</strong> what you pick and
                write if you answer the short questions we ask during and after
                your free trial. You can skip them. If you do, we note that so
                we do not ask again.
              </li>
              <li>
                <strong>Your choice about reminders:</strong> whether you asked
                us to email you about your first post, when, and the words you
                agreed to.
              </li>
            </>
          )}
        </List>

        <p className="font-[600]">Information from your website</p>
        <p>
          When you give us your website address, we read a small number of its
          public pages (we respect the site&apos;s robots.txt) and build a
          business profile from what they say: for example what you do, where
          you are, your services, your opening hours and the contact details
          you publish. Every item in the profile is linked to the page it came
          from. If your website names people, such as staff, their names may
          appear in the text we read.
        </p>
        {facts.businessLearning && (
          <>
            <p>
              If you ask us to get to know your business, and tell us we may
              read your website, we read more of it: up to 60 of its public
              pages, of which up to 40 can be blog posts. From these we make
              a list of facts about your business for you to check, and short lessons
              about how you write. We keep the address, title and date of each
              page we read, and a short extract to show where each fact or
              lesson came from. We try to leave out customer reviews,
              comments, and people&apos;s names and contact details, but some
              may still appear in the text we read.
            </p>
            <p>
              You can also paste in posts you have written, so that we can
              learn how you sound from them. We never publish them.
            </p>
          </>
        )}

        <p className="font-[600]">
          Information from Facebook, Instagram, LinkedIn, Google and TikTok
        </p>
        <p>
          When you connect a social media account, you sign in on that
          platform&apos;s own page and choose what to allow. We never see your
          password for those platforms. From every platform you connect, we
          receive:
        </p>
        <List>
          <li>
            an access token that lets us post for you, and its expiry date;
          </li>
          <li>the ID of and link to each post we publish for you;</li>
          <li>
            statistics about your posts and pages, such as reach, likes and
            comment counts, where the platform provides them and you use the
            analytics features.
          </li>
        </List>
        <p>And, depending on the platform and what you allow:</p>
        <List>
          <li>
            <strong>Facebook:</strong> your Facebook user ID and name, and the
            name, ID and profile picture of the Facebook Pages you manage and
            choose to connect.
          </li>
          <li>
            <strong>Instagram:</strong> the username, ID and profile picture of
            the Instagram professional account linked to the Facebook Page you
            connect.
          </li>
          <li>
            <strong>LinkedIn:</strong> your LinkedIn member ID, name, profile
            picture and public profile name, and the name, ID and logo of the
            LinkedIn Pages you administer and choose to connect. We use your
            permission to post to those Pages (or to your own profile, if you
            connect it), and to read the posts on them and how those posts
            performed.
          </li>
          <li>
            <strong>Google Business Profile:</strong> your Google account ID,
            name, email address and profile picture, and the Business Profile
            accounts you manage, with the name, address, ID and photos of their
            business locations, so you can choose which to connect. We use
            your permission to publish the posts you approve to the profiles
            you connect, and to read how those profiles performed, such as
            website clicks, calls, direction requests and map views.
          </li>
          <li>
            <strong>TikTok:</strong> your TikTok user ID, display name, profile
            picture and username, and, each time you prepare a TikTok post, the
            account&apos;s posting settings (who can see your posts, whether
            comments, Duet and Stitch are allowed, and the longest video you
            can post). We use your permission to publish the posts you approve
            to that account and to check that they were published.
          </li>
        </List>
        <p className="font-[600]">
          Information from Threads, YouTube, Pinterest and Bluesky
        </p>
        <p>
          If you connect one of these accounts, we receive the same kinds of
          information as above (an access token or sign-in, post IDs and links,
          and statistics), and:
        </p>
        <List>
          <li>
            <strong>Threads:</strong> your Threads user ID, username and
            profile picture. We use your permission to publish the posts you
            approve to that profile, with any follow-up replies you wrote for
            them, and to read how your profile and those posts performed, such
            as views, likes, replies, reposts and quotes.
          </li>
          <li>
            <strong>YouTube:</strong> your Google account ID, name and profile
            picture, and the name, ID, picture, web address and subscriber
            count of the YouTube channels on that account, so you can choose
            one. {name} uses YouTube API Services: with your permission we
            upload the videos you approve to that channel, with the title,
            description, privacy setting and thumbnail you set, check that
            YouTube has finished processing them, and read their view, like
            and comment counts. We do not edit or delete your other videos.
          </li>
          <li>
            <strong>Pinterest:</strong> your Pinterest username, ID and profile
            picture, and the names and IDs of your boards, so you can choose
            one. We use your permission to publish the pins you approve to that
            board, and to read how your account and those pins performed, such
            as impressions, saves and clicks.
          </li>
          <li>
            <strong>Bluesky:</strong> your Bluesky handle, display name, profile
            picture and account ID, and the app password you create for us,
            which we store encrypted and use only to sign in to Bluesky to
            publish the posts you approve and read their like, repost, reply
            and quote counts. We never ask for your main Bluesky password. You
            can delete the app password in Bluesky at any time.
          </li>
        </List>
        <p className="font-[600]">
          Information from X, Telegram, Discord and Mastodon
        </p>
        <p>
          If you connect one of these, we receive an access token (for
          Telegram, the ID of your channel or group instead), the ID of and
          link to each post we publish for you, and:
        </p>
        <List>
          <li>
            <strong>X:</strong> your X user ID, name, username and profile
            picture, and whether your account is verified, which sets how long
            your posts can be. We use your permission to publish the posts you
            approve, with any replies you wrote under them. We do not read your
            timeline, your followers, the posts you have liked or statistics
            about your posts.
          </li>
          <li>
            <strong>Telegram:</strong> the name, ID, public username and
            picture of the Telegram channel or group you add our bot to. Our
            bot publishes the posts you approve there. While you connect, it
            looks for the code you post in the chat, and deletes that message
            if it is allowed to. In a group, we keep the Telegram ID of whoever
            posts the code for up to an hour, to check that they are an admin.
            We do not keep other messages from your chat.
          </li>
          <li>
            <strong>Discord:</strong> your Discord user ID and username, the
            ID, name and icon of the server you add our bot to, and the names of
            its text channels, so you can choose where each post goes. Our bot
            publishes the posts you approve to the channel you choose. It does
            not read the messages in your server.
          </li>
          <li>
            <strong>Mastodon:</strong> your account ID, display name, username
            and profile picture on mastodon.social. We use your permission to
            publish the posts you approve, with their pictures, and read the
            public favourite, boost, reply and quote counts of those posts.
          </li>
        </List>
        <p className="font-[600]">
          Information from Tumblr, Reddit, Slack, Twitch, Kick, Dribbble, MeWe
          and Whop
        </p>
        <p>
          If you connect one of these, we receive an access token, the ID of
          and link to each post we publish for you, and:
        </p>
        <List>
          <li>
            <strong>Tumblr:</strong> your Tumblr username, and the name, title,
            web address and picture of your blogs, so you can choose one. We
            use your permission to publish the posts you approve to that blog,
            and read the like, reblog and note counts of those posts.
          </li>
          <li>
            <strong>Reddit:</strong> your Reddit username, ID and picture. We
            use your permission to search communities (subreddits) by name and
            read their rules and post flairs, so you can choose where to post,
            to publish the posts and comments you approve, to find the link to
            each post in your recent posts, and to read the score, comment
            count and upvote ratio of those posts.
          </li>
          <li>
            <strong>Slack:</strong> the name and picture of our app in your
            workspace, and the names of your workspace&apos;s public channels,
            so you can choose one. Our app joins the channel you choose and
            publishes the posts you approve there. It does not read the
            messages in your workspace.
          </li>
          <li>
            <strong>Twitch:</strong> your Twitch user ID, display name, login
            name and profile picture. We use your permission to publish the
            messages you approve to your own channel&apos;s chat, as a chat
            message or an announcement. We do not read or keep your chat.
          </li>
          <li>
            <strong>Kick:</strong> your Kick user ID, name and profile picture,
            and your channel&apos;s details. We use your permission to publish
            the messages you approve to your own channel&apos;s chat. We do not
            read or keep your chat.
          </li>
          <li>
            <strong>Dribbble:</strong> your Dribbble user ID, name, username
            and picture, and the teams you belong to. We use your permission to
            publish the shots (images) you approve.
          </li>
          <li>
            <strong>MeWe:</strong> your MeWe user ID, name and handle, and the
            names of your groups, so you can choose where to post. We use your
            permission to publish the posts you approve to your timeline or
            the group you choose.
          </li>
          <li>
            <strong>Whop:</strong> your Whop user ID, name, username and
            picture, and the names of the companies you run on Whop and their
            forums, so you can choose one. We use your permission to publish
            the posts you approve, with any replies you wrote, to that forum.
            Whop also shares your email address when you sign in; we do not
            store it.
          </li>
        </List>
        <p className="font-[600]">
          Information from DEV, WordPress and Listmonk
        </p>
        <p>
          These connect with a key or password that you create for us on that
          service, not by signing in on its page. We store it encrypted and use
          it only for the things below. You can delete the key or password on
          that service at any time.
        </p>
        <List>
          <li>
            <strong>DEV (dev.to):</strong> your API key, your DEV user ID,
            name, username and picture, the organisations you have published
            under, and the list of tags, so you can choose them. We use the key
            to publish the articles you approve and read their view, reaction
            and comment counts.
          </li>
          <li>
            <strong>WordPress:</strong> your site&apos;s address, your
            WordPress username and an application password (never your main
            password), your user ID, name and picture on that site, and its
            post types, categories and tags, so you can choose them. We use
            them to upload the pictures and publish the posts you approve on
            your site.
          </li>
          <li>
            <strong>Listmonk:</strong> the address of your Listmonk server and
            the API user name and token you create for us, your Listmonk
            site&apos;s name and logo, and the names of your mailing lists and
            templates, so you can choose them. We use them to create and send
            the email campaigns you approve, and to read how many were sent,
            viewed, clicked and bounced. We do not read your subscribers&apos;
            details. You are the controller of your subscriber list (see
            section 9).
          </li>
        </List>
        <p>
          Section 5 explains the limits we put on how we use this information.
        </p>

        <p className="font-[600]">If you connect an AI assistant</p>
        <p>
          You can connect an AI assistant app, such as Claude or ChatGPT, on
          the &quot;AI assistants&quot; page. If you do, we keep the name and
          return address the app registered with us, which account and person
          allowed it, the permissions you allowed, and the access code
          we gave it. With your permission the app, and the company behind it,
          can see your business name, your connected channels and their posting
          rules, the status of your channels and whether your plan can save
          drafts, your calendar posts, including ones not published yet, your media, and your
          business profile where the &quot;AI assistants&quot; page says it is
          shared. The profile can include contact details and your writing
          preferences. If you tick &quot;Allow draft saves&quot;, it can save
          drafts that wait for your approval and look up your Discord channels
          and Pinterest boards. We may open the media links in a draft to check
          them. Only if you tick those choices too can it permanently delete
          waiting drafts saved by any AI assistant for your business, or import
          media from a web address. Anyone with the link to an imported copy can
          view it. It can never publish or schedule a post. What the app
          receives is handled by the company that provides it, under your own
          agreement with them and their privacy policy, not by us (see
          section 6). You can disconnect an app at any time on the &quot;AI
          assistants&quot; page, which stops its access straight away. Each
          connection is disconnected separately.
        </p>

        <p className="font-[600]">Information collected automatically</p>
        <List>
          <li>
            <strong>Sign-in and security data:</strong> your IP address,
            browser type and when you were last active.
          </li>
          <li>
            <strong>Sign-up source:</strong>{' '}
            {facts.signupSource
              ? 'a short label showing which of our pages or adverts you came from when you created your account, such as the name of a guide. It comes from the link you pressed. We don’t store it in your browser or share it.'
              : 'the page you first landed on, the website that referred you and any campaign tag in the link. Your browser stores these and sends them to us when you create an account.'}
          </li>
          <li>
            <strong>Service records:</strong> logs of errors and of the AI
            requests made for your account, including their size and cost.
          </li>
          {facts.firstWeek && (
            <li>
              <strong>Your first steps:</strong> when you start your free trial,
              connect a channel, schedule and publish your first posts, and pay
              or cancel.
            </li>
          )}
          {facts.visitorAnalytics && (
            <li>
              <strong>How you use our website and app, only if you say yes:</strong>{' '}
              the pages you open and when; what you click, but never its words;
              the website you came from; your browser, device, language and time
              zone; and your IP address, which is used to estimate your country
              and town. Once you sign in, it is linked to your account by an ID,
              never by your name or email. We never record your screen, what you
              type or your posts.
            </li>
          )}
          {facts.advertResults && (
            <li>
              <strong>What our ChatGPT adverts lead to, only if you say yes:</strong>{' '}
              the reference OpenAI adds to the link when you click our advert,
              and whether you then make an account, open the card page, start a
              free trial or pay.
            </li>
          )}
          <li>
            <strong>Cookies and similar storage:</strong> see section 11.
          </li>
        </List>

        <p className="font-[600]">Payments</p>
        <p>
          Autumn keeps track of your plan, free trial and usage, and paid plans
          are handled by Stripe (see section 6). You enter your
          card details on Stripe&apos;s own payment page, so we never see or
          store your card details. Stripe collects your card and billing
          details itself, under{' '}
          <a
            href="https://stripe.com/gb/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            its own privacy policy
          </a>
          . Stripe also asks for your billing address. We give Stripe your
          email address and a reference for your account. Before you add a
          card we ask which country you are in, because tax and where we can
          offer plans depend on it. We suggest one from your internet
          connection, and keep the one you choose. From what Stripe
          and Autumn tell us, we keep only your plan, your usage allowances, the
          currency you pay in, Stripe&apos;s reference numbers for you and your
          subscription, and the status, amounts and dates of your payments,
          invoices, refunds and any payment disputes.
        </p>
      </Section>

      <Section id="how-we-use-it" title="3. How we use it, and our lawful basis">
        <p>
          UK data protection law says we must have a lawful basis for each use
          of your personal data. These are ours.
        </p>
        <Table
          head={['What we do', 'Lawful basis']}
          rows={[
            [
              'Create and run your account, and provide the features you use',
              'Contract: we need it to provide the service you signed up for',
            ],
            [
              'Read your website and build your business profile',
              'Contract, because you asked us to. For other people named on your website: our legitimate interest in describing you or your business accurately',
            ],
            ...(facts.businessLearning
              ? [
                  [
                    'Read more of your website and its blog, and any posts you paste in, to learn facts about your business and how you write',
                    'Contract, because you asked us to. For other people named on your website: our legitimate interest in describing your business accurately',
                  ],
                ]
              : []),
            [
              'Draft posts and blog posts with AI from your business profile, and check drafts against it',
              'Contract',
            ],
            [
              'Learn from the changes you make to drafts how you like posts written, and show you what we learned',
              'Contract',
            ],
            [
              'Touch up the photos you choose, and look up how often people search for phrases built from your services and town, when you use those features',
              'Contract',
            ],
            [
              'Publish the posts you approve to the accounts you connect, and show how they performed',
              'Contract',
            ],
            [
              'Let the AI assistant apps you connect read your account and save drafts, with the permissions you allow',
              'Contract, because you asked us to',
            ],
            [
              'Take payment for a paid plan and keep billing records',
              'Contract, and legal obligation for the tax records we must keep',
            ],
                        [
              'Ask which country you are in, suggest one from your internet connection, and check that we can offer plans there',
              'Legitimate interests: charging the right tax and following the law where our customers live',
            ],
            [
              'Send service emails, such as sign-in links, approval reminders and notices about your account',
              'Contract',
            ],
            [
              'Keep the service secure, prevent fraud and abuse, and fix errors',
              'Legitimate interests: protecting you, other customers and our service',
            ],
            [
              'Understand which marketing brought you to us, and measure AI costs per account',
              'Legitimate interests: running our business sensibly',
            ],
            ...(facts.visitorAnalytics
              ? [
                  [
                    'See how people use our website and app, so we can make them better',
                    'Consent. We only do this if you say yes, and you can change your mind at any time in "Cookie settings"',
                  ],
                ]
              : []),
            ...(facts.advertResults
              ? [
                  [
                    'Tell OpenAI what its adverts for us led to, so it can show them to people more likely to need us',
                    'Consent. We only do this if you say yes, and you can change your mind at any time in "Cookie settings"',
                  ],
                ]
              : []),
            ...(facts.firstWeek
              ? [
                  [
                    'See how far new customers get with their first posts, ask what helped or got in the way and why they stayed or left, and use this to improve the service',
                    'Legitimate interests: making the service easier to use. Answering our questions is up to you',
                  ],
                  [
                    'Email you up to three reminders about your first post, if you ask for them',
                    'Consent. You can stop them at any time, from any of the emails or in the app',
                  ],
                  [
                    'Keep your address on a block list if a reminder cannot be delivered or is reported as spam',
                    'Legitimate interests: not emailing you again',
                  ],
                ]
              : []),
            [
              'Send news and offers',
              'Consent. We only do this if you opt in, and you can opt out at any time',
            ],
            [
              'Keep records the law requires, and respond to lawful requests from authorities',
              'Legal obligation',
            ],
          ]}
        />
        <p>
          Where we rely on legitimate interests, we have weighed them against
          your rights. You can object at any time (see section 10).
        </p>
      </Section>

      <Section id="ai" title="4. How we use AI">
        <List>
          <li>
            {name} uses AI models provided by Anthropic (see section 6) to read
            your website text and build your business profile, to draft posts
            and blog posts, and to check drafts against your business profile.
            Drafts written by AI are labelled as such in the app.
          </li>
          <li>
            <strong>Learning how you like posts written.</strong> The AI reads
            the changes you make to drafts (your edits, the drafts you reject
            and why, and what you ask a rewrite to change) and keeps short
            lessons about your style, such as &quot;no exclamation marks&quot;.
            Lessons are about wording and choice of topics, never facts about
            you or your business. You can see every lesson on the &quot;What
            we&apos;ve learned&quot; page, and change, switch off or delete any
            of them.
          </li>
          {facts.businessLearning && (
            <li>
              <strong>Getting to know your business.</strong> If you ask us to,
              the AI reads the pages and blog posts of your website, and any
              posts you paste in. It picks out facts about your business and
              how you already write. We use a fact in your drafts only after
              you have told us it is right. You can change, add or turn down
              facts, and change or switch off lessons about how you write, on
              the &quot;What we&apos;ve learned&quot; page.
            </li>
          )}
          <li>
            <strong>Photo touch-ups.</strong> If you ask for a touch-up, the
            photo, the touch-up you chose and your description of what to
            remove, if any, are sent to Google&apos;s Gemini API (see section
            6), which returns an edited copy. Touch-ups are
            told never to add people, objects or text. Google adds an invisible
            SynthID watermark to every image it edits, and posts that use a
            touched-up photo are marked as made with AI where the platform
            allows it.
          </li>
          <li>
            <strong>Photos to posts.</strong> When you use Photos to posts, we
            send the photos you choose, any note you add and what we know about
            your business to Anthropic, which writes the posts and checks the
            photos for faces, children, number plates, addresses and private
            documents.
          </li>
          <li>
            Drafts use facts from your business profile
            {facts.businessLearning && ' and the facts you have confirmed'}{' '}
            only: things your website says, or things you have told us. We do not ask the AI to
            invent prices, offers, reviews or claims about you or your business.
          </li>
          <li>
            AI can still make mistakes. Please check every draft before you
            approve it. You can edit or reject any draft.
          </li>
          <li>
            Nothing is published until you approve it. In Photos to posts,
            pressing &quot;Create and schedule&quot; is your approval. Posts we
            aren&apos;t sure about wait for you, and you can undo the rest until
            they go out. Drafts we prepare for you are covered by this policy.
          </li>
          <li>
            We do not use your data to train AI models, and we do not allow our
            AI providers to do so.
          </li>
          <li>
            We do not make decisions about you by automated means that have
            legal or similarly significant effects.
          </li>
          <li>
            If you see AI output that is inaccurate, harmful or offensive,
            please report it to {email}.
          </li>
        </List>
      </Section>

      <Section
        id="platform-data"
        title="5. Data from Facebook, Instagram, LinkedIn, Google and TikTok"
      >
        <p>
          We use information we receive from Meta (Facebook and Instagram),
          LinkedIn, Google and TikTok only to provide the features you use:
          publishing the posts you approve, showing your connected accounts, and reporting
          how your posts performed. In particular:
        </p>
        <List>
          <li>We do not sell, license or buy platform data.</li>
          <li>
            We do not use it for advertising, to build profiles of people, or
            to make decisions about anyone&apos;s eligibility for anything.
          </li>
          <li>
            We do not use it to train AI. We do not give the AI information
            about other people&apos;s accounts or posts.
          </li>
          <li>
            We show it only to you and the team members in your {name}{' '}
            account, and to the AI assistant apps you connect, at your
            direction and with the permissions you allow (see section 2). We
            never pass it to other customers.
          </li>
          <li>
            We use LinkedIn data only to manage the LinkedIn Pages, and the
            profile, that you connect. We do not combine it with data from
            other sources, and we do not use it to build profiles of LinkedIn
            members.
          </li>
          <li>
            We use Google data only to manage the Business Profiles and
            YouTube channels you connect. Our use and transfer to any other app of information
            received from Google APIs will adhere to the{' '}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              className="text-btnPrimary underline underline-offset-2"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </li>
          <li>
            For YouTube, {name} uses YouTube API Services, and the{' '}
            <a
              href="https://policies.google.com/privacy"
              className="text-btnPrimary underline underline-offset-2"
            >
              Google Privacy Policy
            </a>{' '}
            applies to the data YouTube holds. We delete the data we received
            from YouTube within 7 days of you asking us to or disconnecting the
            channel in {name}. You can also remove our access at any time on{' '}
            <a
              href="https://security.google.com/settings/security/permissions"
              className="text-btnPrimary underline underline-offset-2"
            >
              Google&apos;s security settings page
            </a>
            ; we then delete the data we received from YouTube within 30 days.
          </li>
          <li>
            We delete it when you ask us to, when you close your account, when
            we no longer need it to provide the service, or when the platform
            asks us to.
          </li>
          <li>
            Everything in this section applies equally to what we receive from
            Threads, YouTube, Pinterest, Bluesky, X, Telegram, Discord,
            Mastodon, Tumblr, Reddit, Slack, Twitch, Kick, Dribbble, MeWe, Whop,
            DEV, WordPress and Listmonk.
          </li>
        </List>
        <div id="google-user-data" className="flex flex-col gap-[8px]">
          <p className="font-[600]">Google user data</p>
          <p>
            This is how {name} handles the data it receives from Google APIs
            when you connect a Google Business Profile.
          </p>
          <List>
            <li>
              <strong>What we access:</strong> your Google account ID, name,
              email address and profile picture; the Business Profile accounts
              you manage and the name, address, ID and photos of their
              locations; the posts we publish for you; and how your profile
              performed, such as website clicks, calls, direction requests and
              map views.
            </li>
            <li>
              <strong>How we use it:</strong> only to let you choose which
              profile to connect, publish the posts you approve to it, and show
              you how it performed. Nothing is posted without your approval. We
              do not read or reply to reviews, change your business details or
              verify locations.
            </li>
            <li>
              <strong>Who we share it with:</strong> no one except the service
              providers in section 6 that run {name} for us, under contract,
              and any AI assistant app you connect yourself, at your direction
              (see section 2).
              We never sell it, use it for advertising or use it to train AI
              models.
            </li>
            <li>
              <strong>Images:</strong> we never use Google APIs or Google user
              data to create or edit images or video. {name} must never be used
              to make sexual or intimate images of anyone, including
              AI-generated non-consensual intimate imagery; our{' '}
              <a
                href={legalPaths.terms}
                className="text-btnPrimary underline underline-offset-2"
              >
                terms
              </a>{' '}
              forbid it.
            </li>
            <li>
              <strong>How we store and protect it:</strong> in our database in
              London, encrypted at rest, with access tokens stored encrypted.
              It travels only over encrypted connections (HTTPS).
            </li>
            <li>
              <strong>How long we keep it:</strong> only while the profile is
              connected and your account is open. When you disconnect the
              profile in {name}, we delete its access tokens and profile
              details straight away. Ask us to delete your data, or close your
              account, and we delete the rest within 30 days.
            </li>
            <li>
              <strong>Removing our access:</strong> disconnect the profile in{' '}
              {name}, or remove {name} on{' '}
              <a
                href="https://security.google.com/settings/security/permissions"
                className="text-btnPrimary underline underline-offset-2"
              >
                Google&apos;s third-party access page
              </a>
              . Our{' '}
              <a
                href={legalPaths.dataDeletion}
                className="text-btnPrimary underline underline-offset-2"
              >
                data deletion instructions
              </a>{' '}
              explain both.
            </li>
            <li>
              <strong>Limited Use:</strong> {name}&apos;s use and transfer to
              any other app of information received from Google APIs will
              adhere to the{' '}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                className="text-btnPrimary underline underline-offset-2"
              >
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements.
            </li>
          </List>
        </div>
        <p>
          You can remove {name}&apos;s access at any time in the settings of
          your Facebook, Instagram, LinkedIn, Google or TikTok account (look for apps,
          business integrations, permitted services or third-party
          connections). This stops us acting for you. To have the data we
          already hold deleted as well, follow{' '}
          <a
            href={legalPaths.dataDeletion}
            className="text-btnPrimary underline underline-offset-2"
          >
            our data deletion instructions
          </a>
          .
        </p>
        <p>
          {name} is not affiliated with, endorsed by or supported by Meta,
          LinkedIn, Google or TikTok. Their own privacy policies cover what they do
          with your posts once they are published: see{' '}
          <a
            href="https://www.facebook.com/privacy/policy/"
            className="text-btnPrimary underline underline-offset-2"
          >
            Meta&apos;s privacy policy
          </a>
          ,{' '}
          <a
            href="https://www.linkedin.com/legal/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            LinkedIn&apos;s privacy policy
          </a>
          ,{' '}
          <a
            href="https://policies.google.com/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Google&apos;s privacy policy
          </a>{' '}
          and{' '}
          <a
            href="https://www.tiktok.com/legal/page/eea/privacy-policy/en"
            className="text-btnPrimary underline underline-offset-2"
          >
            TikTok&apos;s privacy policy
          </a>
          .
        </p>
        <p>
          Nor are we affiliated with, endorsed by or supported by Pinterest or
          Bluesky. See{' '}
          <a
            href="https://policy.pinterest.com/en-gb/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Pinterest&apos;s privacy policy
          </a>{' '}
          and{' '}
          <a
            href="https://bsky.social/about/support/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Bluesky&apos;s privacy policy
          </a>
          . Threads is part of Meta, and YouTube is part of Google.
        </p>
        <p>
          We are not affiliated with, endorsed by or supported by X, Telegram,
          Discord or Mastodon either. See{' '}
          <a
            href="https://x.com/en/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            X&apos;s privacy policy
          </a>
          ,{' '}
          <a
            href="https://telegram.org/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Telegram&apos;s privacy policy
          </a>
          ,{' '}
          <a
            href="https://discord.com/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Discord&apos;s privacy policy
          </a>{' '}
          and{' '}
          <a
            href="https://mastodon.social/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            the privacy policy of mastodon.social
          </a>
          .
        </p>
        <p>
          Nor are we affiliated with, endorsed by or supported by Tumblr,
          Reddit, Slack, Twitch, Kick, Dribbble, MeWe, Whop, DEV, WordPress or
          Listmonk. {name} uses the Tumblr API, but was not built or endorsed
          by Tumblr. Each service&apos;s own privacy policy covers what it does
          with your posts once they are published: see{' '}
          <a
            href="https://www.tumblr.com/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Tumblr
          </a>
          ,{' '}
          <a
            href="https://www.reddit.com/policies/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Reddit
          </a>
          ,{' '}
          <a
            href="https://slack.com/trust/privacy/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Slack
          </a>
          ,{' '}
          <a
            href="https://legal.twitch.com/legal/privacy-notice/"
            className="text-btnPrimary underline underline-offset-2"
          >
            Twitch
          </a>
          ,{' '}
          <a
            href="https://kick.com/privacy-policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Kick
          </a>
          ,{' '}
          <a
            href="https://dribbble.com/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Dribbble
          </a>
          ,{' '}
          <a
            href="https://support.mewe.com/hc/en-us/articles/360052731074-mewe-s-Privacy-Policy"
            className="text-btnPrimary underline underline-offset-2"
          >
            MeWe
          </a>
          ,{' '}
          <a
            href="https://whop.com/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            Whop
          </a>{' '}
          and{' '}
          <a
            href="https://dev.to/privacy"
            className="text-btnPrimary underline underline-offset-2"
          >
            DEV
          </a>
          . Your WordPress site and Listmonk server are run by you or your host.
        </p>
      </Section>

      <Section id="sharing" title="6. Who we share it with">
        <p>
          We use the service providers below to run {name}. They act only on
          our instructions, under contracts that require them to protect your
          data.
        </p>
        <Table
          head={['Provider', 'What they do for us', 'Where']}
          rows={[
            [
              'Cloudflare, Inc. (Containers)',
              'Runs our application servers',
              "Cloudflare's network, in the data centre nearest the request (normally in Europe)",
            ],
            [
              'PlanetScale, Inc.',
              'Runs our database',
              'United Kingdom (London)',
            ],
            [
              'Temporal Technologies, Inc. (Temporal Cloud)',
              'Schedules publishing jobs; keeps job records for 1 day',
              'United Kingdom (London)',
            ],
            [
              'Anthropic, PBC',
              'AI models that read website text, draft posts and blog posts, check drafts and learn your writing style, and look at the photos you choose for Photos to posts',
              'United States, with some processing in other countries',
            ],
            ...(facts.firecrawl
              ? [
                  [
                    'SideGuide Technologies, Inc. (Firecrawl)',
                    'Opens public pages of your website for us, for example when our own reader cannot see their text. We send it the addresses of the pages, never your name, contact or account details',
                    'United States',
                  ],
                ]
              : []),
            [
              'Google (Gemini API, a paid Google Cloud service)',
              'AI model that makes the photo touch-ups you ask for. Google does not use what we send to improve its products',
              'United States and other countries where Google has facilities',
            ],
            [
              'DataForSEO OÜ',
              'Provides the monthly search figures for "Searches that matter". We send it search phrases made from the services and town in your business profile, and the country and language, never your name, contact or account details',
              'European Union (Estonia)',
            ],
            [
              'Cloudflare, Inc. (R2 storage)',
              'Stores the images and media you upload',
              'Western Europe',
            ],
            [
              'Stripe Payments UK, Ltd.',
              'Takes payments for paid plans',
              'United Kingdom, with some processing in the United States',
            ],
            [
              'Recase, Inc. (Autumn)',
              "Keeps track of your plan, free trial and usage allowances, and opens Stripe's checkout and billing portal for you. We send it your account ID, the name on your account, your email address, a one-way code made from that address so that a free trial cannot be started twice, and counts of what you use (such as posts scheduled and AI credits), never the content of your posts",
              'United States',
            ],
            [
              'Cloudflare, Inc. (Email Sending)',
              'Sends service emails, such as account activation, password resets and notices about your account',
              "Cloudflare's network",
            ],
            ...(facts.visitorAnalytics
              ? [
                  [
                    'PostHog, Inc. (PostHog Cloud EU)',
                    'Shows us how people use our website and app, only if you say yes (see section 2)',
                    'European Union (Frankfurt, Germany). PostHog, Inc. is a United States company',
                  ],
                ]
              : []),
            ...(facts.firstWeek
              ? [
                  [
                    'Amazon Web Services EMEA SARL (Amazon SES)',
                    'Sends the reminders about your first post, if you ask for them. We send it your email address and the reminder, never your posts. If your address does not work, or your email provider tells it you reported a reminder as spam, it keeps your address on a block list so that you are not emailed again',
                    'European Union (Sweden)',
                  ],
                ]
              : []),
            ...(facts.liveChat
              ? [
                  [
                    'Crisp IM SAS',
                    'Runs our live chat, only if you open it. It holds your messages, the contact details you give there, and technical details such as your IP address, rough location and browser',
                    'European Union (Netherlands and Germany, with backups in Ireland)',
                  ],
                ]
              : []),
          ]}
        />
        <p>We also share personal data:</p>
        <List>
          <li>
            <strong>With the social media platforms you choose,</strong> when
            we publish the posts you approve. Once published, a post is handled
            under that platform&apos;s own terms and privacy policy.
          </li>
          <li>
            <strong>With the AI assistant apps you connect,</strong> such as
            Claude or ChatGPT, at your direction and only with the permissions
            you allow (see section 2). The company behind each app handles
            what it receives under your agreement with them, as a separate
            controller, not as our service provider.
          </li>
          {facts.advertResults && (
            <li>
              <strong>With OpenAI, only if you say yes:</strong> its own
              reference for your click on our advert in ChatGPT, whether you
              made an account, opened the card page, started a free trial or
              paid, when, and the plan and price. Never your name, email or IP
              address, or anything you write. OpenAI handles this under its own
              terms and privacy policy, and may hold it in the United States.
            </li>
          )}
          <li>
            <strong>With your team:</strong> people you invite to your {name}{' '}
            account can see its content and connected accounts.
          </li>
          <li>
            <strong>With professional advisers,</strong> such as lawyers and
            accountants, where needed.
          </li>
          <li>
            <strong>With authorities,</strong> such as the police, HMRC or a
            court, where the law requires it.
          </li>
          <li>
            <strong>With a buyer,</strong> if our business is sold or
            restructured. They would have to respect this policy.
          </li>
        </List>
        <p>We do not sell personal data.</p>
      </Section>

      <Section id="transfers" title="7. Transfers outside the UK">
        <p>
          Some of our providers process data outside the UK, for example in
          the United States. When they do, we make sure the transfer is
          protected by UK adequacy regulations (including the UK-US data
          bridge, where the provider has signed up to it), or by the UK
          International Data Transfer Agreement or the UK Addendum to the EU
          standard contractual clauses. Email {email} for details of the
          safeguard for a particular provider.
        </p>
        <p>
          If you use {name} from outside the UK, your data comes to us in the
          UK, and to the providers in section 6 in the places listed there.
        </p>
      </Section>

      <Section id="retention" title="8. How long we keep it">
        <Table
          head={['Data', 'How long']}
          rows={[
            [
              'Account details, business profile, drafts, posts, blog posts, photos, media and the searches you watch',
              'While your account is open. Deleted within 30 days after you close it or ask us to delete it',
            ],
            [
              'Lessons we learned about how you like posts written, and the changes they came from',
              "While your account is open. Lessons you switch off or delete are kept out of sight, so we don't learn them again, until you close your account",
            ],
            ...(facts.businessLearning
              ? [
                  [
                    'Facts about your business, the list of pages we read, and posts you pasted in',
                    'While your account is open, then deleted with it. We keep the facts you turn down or change, so that we do not ask you about them again. You can take away a post you pasted in at any time',
                  ],
                ]
              : []),
            [
              'Access tokens, keys and other data from Facebook, Instagram, LinkedIn, Google, TikTok and the other platforms you connect',
              'Only while we need them to provide the service. Deleted promptly when you close your account, ask us to, or the platform asks us to',
            ],
            [
              `Sign-in and security data (IP address, browser type)${facts.signupSource ? ', and the sign-up source' : ''}`,
              'While your account is open',
            ],
            [
              'Counts of recent sign-in attempts, kept to stop password guessing. They hold only one-way codes made from the email address and network tried, never the address or IP address itself',
              '15 minutes',
            ],
            [
              'AI assistant apps you connected, and the permissions and access codes you gave them',
              "While the account is open. Disconnecting an app, or leaving or closing your own login, stops its access straight away. Its access codes are deleted when the account is closed",
            ],
            [
              'One-way codes (hashes) left in place of some details when you close your account or disconnect a channel, and the one made from your email address when you start a free trial',
              'Kept with no end date, so that a returning channel is recognised and a free trial cannot be started twice (see the data deletion page)',
            ],
            [
              'Records of usage (such as posts scheduled) and of AI use and cost',
              'While your account is open, then deleted with it, unless they form part of billing records',
            ],
            ...(facts.visitorAnalytics
              ? [
                  [
                    'How you used our website and app, if you said yes',
                    '1 year at PostHog, then deleted. PostHog also keeps a profile with your account ID until you ask us to delete it. If you change your mind, nothing more is collected, and we will delete what was collected before if you ask',
                  ],
                ]
              : []),
            ...(facts.advertResults
              ? [
                  [
                    'The advert reference and what it led to, if you said yes',
                    '30 days. Deleted sooner if you change your mind or close your account. If you change your mind while signed out, that happens the next time you sign in to our app in the same browser. OpenAI keeps what we have already sent it for as long as its own policy says',
                  ],
                ]
              : []),
            ...(facts.firstWeek
              ? [
                  [
                    'Your first steps, your answers to our questions, your choice about reminders and when we sent the last one',
                    'While your account is open, then deleted with it',
                  ],
                  [
                    'Your email address on the block list for reminders',
                    'Until you ask us to remove it, so that you are not emailed again by mistake',
                  ],
                ]
              : []),
                        [
              'The country you chose before starting a plan',
              'While your account is open, then deleted within 30 days. If you have paid us, it is kept with the billing and tax records',
            ],
            ...(facts.teamInvites
              ? [
                  [
                    'The email address of someone invited to a team',
                    'Until they join or the invitation is withdrawn, or for 30 days after it runs out. An invitation lasts 7 days',
                  ],
                  [
                    'An account you made by accepting an invitation, once you are no longer in any business',
                    'Closed for you after 30 days, then deleted within 30 days',
                  ],
                ]
              : []),
            ['Support messages', '2 years after our last contact with you'],
            [
              'Billing and tax records',
              '6 years after the end of the financial year they relate to, as UK law requires',
            ],
            [
              'Backups',
              <>
                Database backups are overwritten on a rolling basis within one
                month
              </>,
            ],
          ]}
        />
      </Section>

      <Section id="your-customers" title="9. Personal data you put into the service">
        <p>
          If you use {name} for a business or organisation and put other
          people&apos;s personal data into it, for example
          a customer&apos;s name or photo in a post, or people in a photo you
          touch up, you decide what is shared
          and are the controller of that data. We process it on your behalf,
          as set out in our{' '}
          <a
            href={legalPaths.terms}
            className="text-btnPrimary underline underline-offset-2"
          >
            terms of service
          </a>
          .
        </p>
        <p>
          If you use {name} for yourself, we are the controller of the personal
          data about other people that you put into it. We use it only to
          provide {name} to you, which is our legitimate interest, and delete it
          with the rest of your content.
        </p>
        <p>
          Either way, please make sure you have the right to share it.
        </p>
      </Section>

      <Section id="rights" title="10. Your rights">
        <p>Under UK data protection law you have the right to:</p>
        <List>
          <li>get a copy of the personal data we hold about you;</li>
          <li>have inaccurate data corrected;</li>
          <li>have your data deleted;</li>
          <li>restrict how we use your data;</li>
          <li>object to our use of your data where we rely on legitimate interests;</li>
          <li>
            receive data you gave us in a format you can take to another
            service;
          </li>
          <li>withdraw your consent, where we rely on it, at any time.</li>
        </List>
        <p>
          To use any of these rights, email {email}. We may ask you to confirm
          your identity. We will reply within one month, and tell you if we
          need longer for a complex request. There is normally no charge.
        </p>
        <p>
          <strong>Complaints.</strong> If you are unhappy with how we have
          handled your personal data, please tell us first at {email}. We will
          acknowledge your complaint within 30 days and tell you the outcome.
          You also have the right to complain to the Information
          Commissioner&apos;s Office at{' '}
          <a
            href="https://ico.org.uk/make-a-complaint/"
            className="text-btnPrimary underline underline-offset-2"
          >
            ico.org.uk/make-a-complaint
          </a>{' '}
          or on 0303 123 1113. If you live outside the UK, you may also be able to
          complain to the data protection authority where you live.
        </p>
      </Section>

      <Section id="cookies" title="11. Cookies and similar storage">
        <p>
          {facts.visitorAnalytics || facts.advertResults ? (
            <>
              We use the cookies and browser storage the service needs to work,
              and to remember your choices. We only use any others if you say
              yes. Until then nothing is stored or sent for them. Your choice
              covers our website and app together, and you can change it at any
              time with &quot;
              {/* this page has no script, so the homepage opens them */}
              <a
                href="https://kanosena.com/#cookie-settings"
                className="text-btnPrimary underline underline-offset-2"
              >
                Cookie settings
              </a>
              &quot; at the bottom of the page.
            </>
          ) : (
            'We use only the cookies and browser storage the service needs to work, and to remember your choices. We do not use advertising cookies or third-party analytics. If that changes, we will ask for your consent first.'
          )}
        </p>
        <Table
          head={['Name', 'What it is for', 'How long']}
          rows={[
            ['auth (cookie)', 'Keeps you signed in', 'Up to 1 year, or until you sign out'],
            [
              'org, showorg (cookies)',
              'Remembers which organisation you are working in, or an invitation you followed',
              'Up to 1 year',
            ],
            ['i18next (cookie)', 'Remembers your language', 'Until you clear your browser data'],
            [
              'impersonate (cookie)',
              'Set only in our own staff member\'s browser while they view your account to help you',
              'Until they leave your account',
            ],
            [
              'Browser session storage',
              'Keeps a new post you were still writing, so you can carry on if the page reloads',
              'Until you save, close or delete the post, or your browser forgets the tab',
            ],
            [
              'Browser local storage',
              `Remembers your time zone, display preferences and where to return after signing in${facts.signupSource ? '' : ', and the sign-up source described in section 2'}`,
              'Until you clear your browser data',
            ],
            ...(facts.visitorAnalytics || facts.advertResults
              ? [['ours_cookie_choice (cookie)', 'Remembers your answer about cookies', '6 months']]
              : []),
            ...(facts.visitorAnalytics
              ? [
                  [
                    'Names starting ph_ or __ph_ (cookies and browser storage)',
                    'Set by PostHog only if you say yes: a random ID for this browser, your current visit and, once you sign in, your account ID',
                    'Up to 1 year. Removed from the website or app when you say no there, apart from a marker that it is off',
                  ],
                ]
              : []),
            ...(facts.advertResults
              ? [
                  [
                    'ours_ad_click (cookie)',
                    'Set only if you say yes: the reference OpenAI adds to the link when you click our advert in ChatGPT',
                    '30 days, or until you create an account or say no',
                  ],
                ]
              : []),
            ...(facts.liveChat
              ? [
                  [
                    'Names starting crisp-client (cookies)',
                    'Set by Crisp only if you open our live chat, so that it can keep your chat going when you come back',
                    'Up to 6 months after you last open the chat',
                  ],
                ]
              : []),
          ]}
        />
      </Section>

      <Section id="security" title="12. Keeping your data safe">
        <p>
          Data travels between your browser and {name} over encrypted
          connections (HTTPS). Passwords are stored only in hashed form, and the access tokens for
          your social media accounts are stored encrypted. Access
          to our systems is limited to the people who need it to run the
          service. Our support staff can view your account when that is
          needed to help you or to keep the service safe. Our database and file storage are encrypted at rest (AES). If a breach puts your data at risk, we will tell you and the ICO
          where the law requires it.
        </p>
      </Section>

      <Section id="children" title="13. Children">
        <p>
          {name} is for adults. It is not meant for anyone under 18, and we do not knowingly collect children&apos;s data through it.
        </p>
      </Section>

      <Section id="changes" title="14. Changes to this policy">
        <p>
          We will update this policy when our service or the law changes. If
          a change matters, we will tell you by email or in the app before it
          takes effect. The date at the top shows when it last changed.
        </p>
      </Section>

      <Section id="contact" title="15. Contact us">
        <p>
          {facts.companyName}, <Fact value={facts.registeredAddress} label="registered office address" />
          . Email: {email}.
        </p>
      </Section>
    </LegalPage>
  );
};
