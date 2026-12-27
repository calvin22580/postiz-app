// OURS: data deletion instructions. Meta's app settings take either a data
// deletion callback or the URL of a page like this one; LinkedIn's API Terms
// (sections 4.4 and 5.1), Google's API Services User Data Policy, TikTok's
// developer terms and UK GDPR (Article 17) also call for a clear way to ask. Sources are listed in
// SOURCES.md (this folder).
import { FC } from 'react';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { LegalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import {
  Email,
  LegalPage,
  List,
  Section,
  Steps,
} from '@gitroom/frontend/ours/legal/legal.page';

export const DataDeletion: FC<{ facts: LegalFacts }> = ({ facts }) => {
  const name = brand.name;
  const email = <Email address={facts.contactEmail} />;
  return (
    <LegalPage
      title="How to delete your data"
      current={legalPaths.dataDeletion}
      facts={facts}
    >
      <p>
        You can ask us to delete the personal data {name} holds about you at
        any time, including everything we received from Facebook, Instagram,
        LinkedIn, Google and TikTok. You do not need to give a reason.
      </p>

      <Section id="yourself" title="Delete it yourself">
        <List>
          <li>
            <strong>Your whole account:</strong> sign in, open Settings, then
            Global Settings, and choose Delete Account. Everything listed under
            &quot;What we delete&quot; is deleted straight away.
          </li>
          <li>
            <strong>One connected account</strong>, such as your Facebook
            Page: disconnect it in {name}. Its access tokens and profile
            details are deleted straight away.
          </li>
        </List>
      </Section>

      <Section id="request" title="Ask us to delete your data">
        <Steps>
          <li>
            Email {email} from the email address you use for {name}, with the
            subject &quot;Delete my data&quot;. If you cannot use that address,
            tell us which account it is and we will check it is yours before
            we act.
          </li>
          <li>
            Say whether you want your whole account deleted, or only the data
            from one connected account, such as your Facebook Page.
          </li>
          <li>
            We will reply to confirm we have your request, and email you again
            once deletion is complete. We complete requests within one month,
            and data from Facebook, Instagram, LinkedIn, Google and TikTok is
            deleted as soon as we have confirmed the request.
          </li>
        </Steps>
        <p>
          Data we received from YouTube is deleted within 7 days of your
          request, and within 7 days of you disconnecting a YouTube channel in{' '}
          {name}.
        </p>
      </Section>

      <Section id="what-we-delete" title="What we delete">
        <List>
          <li>your account details and preferences;</li>
          <li>your business profile and the website text it was built from;</li>
          <li>your drafts, scheduled posts, uploaded images and other media;</li>
          {facts.linkPage && (
            <li>
              your link page, unless someone else also owns the business. Its
              address stops working as soon as your account is deleted, and
              someone else may use it later, so take it out of your bio;
            </li>
          )}
          {facts.firstWeek && (
            <li>
              your answers to our questions and your choice about reminders;
            </li>
          )}
          <li>
            the access tokens, account details, post links and statistics we
            received from Threads, YouTube, Pinterest and Bluesky, including
            any Bluesky app password you gave us;
          </li>
          <li>
            the access tokens, account, channel and server details and post
            links we received from X, Telegram, Discord and Mastodon;
          </li>
          <li>
            the access tokens, keys, passwords, account details, post links and
            statistics we received from Tumblr, Reddit, Slack, Twitch, Kick,
            Dribbble, MeWe, Whop, DEV, WordPress and Listmonk, including any
            DEV API key, WordPress application password or Listmonk API token
            you gave us;
          </li>
          <li>
            the access tokens, account and page details, post links and
            statistics we received from Facebook, Instagram, LinkedIn, Google
            and TikTok.
          </li>
        </List>
        <p>Scheduled posts that have not gone out will not be published.</p>
      </Section>

      <Section id="what-we-keep" title="What we may keep, and why">
        <List>
          <li>
            Billing and tax records, once we take payments, for as long as UK
            law requires (6 years).
          </li>
          <li>
            A short record that you asked for deletion and when we did it, so
            we can show we did.
          </li>
          <li>
            Backups, which are overwritten on a rolling basis and are not used
            to restore deleted accounts.
          </li>
          <li>
            One-way codes (hashes) left in place of your email address, your
            name, the ID of any account you sign in with, and the names,
            handles, account IDs and access details of the channels you
            connected. The channel account IDs let the service recognise a
            channel that was connected before, so a free trial cannot be
            started again with it. We cannot turn the codes back into your
            details, but someone who already knew those details could match
            them. We keep these codes with no end date.
          </li>
          {facts.firstWeek && (
            <li>
              Your email address on a block list, if you asked for reminders
              about your first post and one could not be delivered or was
              reported as spam. It is there so that you are not emailed again
              by mistake. Ask us and we will remove it.
            </li>
          )}
          <li>
            Statistics that cannot identify you, such as total numbers of
            posts.
          </li>
        </List>
      </Section>

      <Section id="published-posts" title="Posts that are already published">
        <p>
          Deleting your {name} data does not remove posts that are already on
          Facebook, Instagram, LinkedIn, TikTok or your Google Business
          Profile. Delete those on the platform itself.
        </p>
        <p>
          The same goes for posts on Threads, videos on YouTube, pins on
          Pinterest and posts on Bluesky, X, Telegram, Discord and Mastodon.
          It also goes for posts on Tumblr, Reddit, Slack, Twitch, Kick,
          Dribbble, MeWe, Whop and DEV, articles on your WordPress site and
          email campaigns already sent through Listmonk.
        </p>
      </Section>

      <Section id="remove-access" title="Remove our access on the platform">
        <p>
          You can also stop {name} acting for you from the platform&apos;s own
          settings, at any time:
        </p>
        <List>
          <li>
            <strong>Facebook and Instagram:</strong> in your Facebook settings,
            open the list of apps and business integrations and remove {name}.
          </li>
          <li>
            <strong>Threads:</strong> in Threads, open Settings, then Account,
            then Website permissions, and remove {name}.
          </li>
          <li>
            <strong>LinkedIn:</strong> in your LinkedIn settings, open Data
            privacy, then the services you have permitted, and remove {name}.
          </li>
          <li>
            <strong>YouTube:</strong> remove {name} on{' '}
            <a
              href="https://security.google.com/settings/security/permissions"
              className="text-btnPrimary underline underline-offset-2"
            >
              Google&apos;s security settings page
            </a>
            , as for Google below.
          </li>
          <li>
            <strong>Pinterest:</strong> in your Pinterest settings, open
            Security, find {name} among your connected apps and remove it.
          </li>
          <li>
            <strong>Bluesky:</strong> in Bluesky, open Settings, then Privacy
            and security, then App passwords, and delete the one you created
            for {name}.
          </li>
          <li>
            <strong>X:</strong> in X, open Settings, then Apps and sessions
            (Connected apps), choose {name} and revoke its access.
          </li>
          <li>
            <strong>Telegram:</strong> open your channel or group&apos;s
            settings and remove the {name} bot from its administrators and
            members.
          </li>
          <li>
            <strong>Discord:</strong> in your server&apos;s members list, kick
            the {name} bot, then in User Settings open Authorized Apps and
            deauthorise {name}.
          </li>
          <li>
            <strong>Mastodon:</strong> on mastodon.social, open Preferences,
            then Account, then Authorized apps, and revoke {name}.
          </li>
          <li>
            <strong>Tumblr:</strong> in Tumblr, open Settings, then Apps, and
            revoke {name}&apos;s access.
          </li>
          <li>
            <strong>Reddit:</strong> in Reddit&apos;s preferences, open Apps,
            find {name} among your authorised applications and revoke its
            access.
          </li>
          <li>
            <strong>Slack:</strong> a workspace admin opens Settings and
            administration, then Manage apps, chooses {name} and removes it.
          </li>
          <li>
            <strong>Twitch:</strong> in Twitch, open Settings, then
            Connections, and disconnect {name} under Other connections.
          </li>
          <li>
            <strong>DEV:</strong> in DEV, open Settings, then Extensions, and
            revoke the API key you created for {name}.
          </li>
          <li>
            <strong>WordPress:</strong> on your site, open Users, then your
            profile, and revoke the application password you created for{' '}
            {name}.
          </li>
          <li>
            <strong>Listmonk:</strong> on your Listmonk server, open Admin,
            then Users, and delete the API user you created for {name}.
          </li>
          <li>
            <strong>Kick, Dribbble, MeWe and Whop:</strong> look in that
            service&apos;s settings for connected or authorised apps and remove{' '}
            {name}. You can also disconnect the channel in {name}, which stops
            us publishing to it.
          </li>
          <li>
            <strong>Google:</strong> in your Google Account, open Security,
            then your connections to third-party apps and services, choose{' '}
            {name} and remove its access.
          </li>
          <li>
            <strong>TikTok:</strong> in the TikTok app, open your profile, the
            menu, then Settings and privacy, Security &amp; permissions, Apps
            and services permissions. Choose {name} and remove its access.
          </li>
        </List>
        <p>
          Removing access stops us publishing for you. If Facebook, LinkedIn,
          Google or TikTok passes a deletion request on to us, we act on it as
          if you had emailed us. To be sure the data we already hold is deleted, email us
          as well.
        </p>
      </Section>

      <Section id="others" title="If you are not a customer">
        <p>
          If your details appear in {name} because one of our customers
          published them on a website or in a post, email {email} and we
          will help.
        </p>
        {facts.linkPage && (
          <p>
            If they are on a customer&apos;s link page, you can also press
            &quot;Report this page&quot; at the bottom of it.
          </p>
        )}
        <p>
          More detail is in our{' '}
          <a
            href={legalPaths.privacy}
            className="text-btnPrimary underline underline-offset-2"
          >
            privacy policy
          </a>
          .
        </p>
      </Section>
    </LegalPage>
  );
};
