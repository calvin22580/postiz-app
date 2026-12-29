import { SentryComponent } from '@gitroom/frontend/components/layout/sentry.component';

export const dynamic = 'force-dynamic';
import '../global.scss';
import 'react-tooltip/dist/react-tooltip.css';
import '@copilotkit/react-ui/styles.css';
import LayoutContext from '@gitroom/frontend/components/layout/layout.context';
import { ReactNode } from 'react';
import { jakartaSans } from '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font';
import PlausibleProvider from 'next-plausible';
import clsx from 'clsx';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { Fragment } from 'react';
import UtmSaver from '@gitroom/helpers/utils/utm.saver';
import { DubAnalytics } from '@gitroom/frontend/components/layout/dubAnalytics';
import { FacebookComponent } from '@gitroom/frontend/components/layout/facebook.component';
import { XPixelComponent } from '@gitroom/frontend/components/layout/x.pixel.component';
import { LinkedInPixelComponent } from '@gitroom/frontend/components/layout/linkedin.pixel.component';
import { GoogleTagManagerComponent } from '@gitroom/frontend/components/layout/gtm.component';
import { cookies } from 'next/headers';
import { automationsEnabled } from '@gitroom/helpers/utils/automations.enabled';
import {
  cookieName,
  fallbackLng,
} from '@gitroom/react/translation/i18n.config';
import { HtmlComponent } from '@gitroom/frontend/components/layout/html.component';
import Script from 'next/script';
import { ChangeDirClient } from '@gitroom/frontend/components/new-layout/change.dir.client';
import { BrandStyle } from '@gitroom/frontend/ours/brand/brand.style'; // OURS (2026-11-15): brand colour tokens
import { bodyMode, MODE_COOKIE } from '@gitroom/frontend/ours/brand/brand'; // OURS (2026-12-09): light by default
import { googleSignInHidden, publicTrialsEnabled, registrationClosed } from '@gitroom/frontend/ours/sign-in/sign.in.config'; // OURS (2026-12-12): what the sign-in screens may offer
import { teamInvitesOn } from '@gitroom/nestjs-libraries/ours/team/team.invites'; // OURS (2026-12-23): team invitations are switched off by default
import { isMonthEnabled } from '@gitroom/nestjs-libraries/ours/month/month.plan'; // OURS (2026-12-23): the hands-off month is switched off by default
import { openAiHelpersOn } from '@gitroom/nestjs-libraries/ours/ai/openai.helpers'; // OURS (2026-12-21): hide upstream's OpenAI helpers without a key

export default async function AppLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const language = cookieStore.get(cookieName)?.value || fallbackLng;
  const Plausible = !!process.env.STRIPE_PUBLISHABLE_KEY
    ? PlausibleProvider
    : Fragment;
  return (
    <html lang={language}>{/* OURS (2026-12-27): screen readers and browsers were not told the language */}
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        {/* OURS (2026-11-15): brand colour tokens; no text node beside it (hydration warning, fixed 2026-11-16) */}
        <BrandStyle />
        {!!process.env.DATAFAST_WEBSITE_ID && (
          <Script
            data-website-id={process.env.DATAFAST_WEBSITE_ID}
            data-domain="postiz.com"
            src="https://datafa.st/js/script.js"
            strategy="afterInteractive"
          />
        )}
      </head>
      <ChangeDirClient />
      <body
        /* OURS (2026-12-09): the owner's mode, light by default (was 'dark') */
        className={clsx(jakartaSans.className, bodyMode(cookieStore.get(MODE_COOKIE)?.value), 'text-primary !bg-primary')}
      >
        <VariableContextComponent
          storageProvider={
            process.env.STORAGE_PROVIDER! as 'local' | 'cloudflare'
          }
          environment={process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV!}
          backendUrl={process.env.NEXT_PUBLIC_BACKEND_URL!}
          plontoKey={process.env.NEXT_PUBLIC_POLOTNO!}
          stripeClient={process.env.STRIPE_PUBLISHABLE_KEY!}
          isChatBase={!!process.env.CHATBASE_TOKEN}
          billingEnabled={!!process.env.STRIPE_PUBLISHABLE_KEY}
          discordUrl={process.env.NEXT_PUBLIC_DISCORD_SUPPORT!}
          frontEndUrl={process.env.FRONTEND_URL!}
          isGeneral={!!process.env.IS_GENERAL}
          genericOauth={!!process.env.POSTIZ_GENERIC_OAUTH}
          oauthLogoUrl={process.env.NEXT_PUBLIC_POSTIZ_OAUTH_LOGO_URL!}
          oauthDisplayName={process.env.NEXT_PUBLIC_POSTIZ_OAUTH_DISPLAY_NAME!}
          uploadDirectory={process.env.NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY!}
          cloudflareUrl={process.env.CLOUDFLARE_BUCKET_URL || ''}
          mainUrl={process.env.MAIN_URL || ''}
          mcpUrl={process.env.MCP_URL}
          dub={!!process.env.STRIPE_PUBLISHABLE_KEY}
          facebookPixel={process.env.NEXT_PUBLIC_FACEBOOK_PIXEL!}
          xPixel={process.env.NEXT_PUBLIC_X_PIXEL || ''}
          xPixelEvents={process.env.NEXT_PUBLIC_X_PIXEL_EVENTS || ''}
          linkedinPixel={process.env.NEXT_PUBLIC_LINKEDIN_PIXEL || ''}
          linkedinPixelEvents={
            process.env.NEXT_PUBLIC_LINKEDIN_PIXEL_EVENTS || ''
          }
          telegramBotName={process.env.TELEGRAM_BOT_NAME!}
          neynarClientId={process.env.NEYNAR_CLIENT_ID!}
          appleClientId={process.env.APPLE_CLIENT_ID!}
          /* OURS (2026-12-12): yes/no only, so our hosted sign-in screens leave Google out until it is switched on, and offer free trial or early access while sign-up is closed */
          googleLoginHidden={googleSignInHidden()}
          registrationClosed={registrationClosed()}
          publicTrials={publicTrialsEnabled()}
          /* OURS (2026-12-21): yes/no only; without OPENAI_API_KEY upstream's chat assistant and AI image buttons are hidden */
          aiHelper={openAiHelpersOn()}
          teamInvites={teamInvitesOn()} /* OURS (2026-12-23): yes/no only; off, Settings offers no invitations (ours/team/team.invites.tsx) */
          handsOffMonth={isMonthEnabled()} /* OURS (2026-12-23): yes/no only; off, the menu has no "Your month" (ours/menu/ours.menu.tsx) */
          isSecured={!process.env.NOT_SECURED}
          disableImageCompression={!!process.env.DISABLE_IMAGE_COMPRESSION}
          disableXAnalytics={!!process.env.DISABLE_X_ANALYTICS}
          sentryDsn={process.env.NEXT_PUBLIC_SENTRY_DSN!}
          extensionId={process.env.EXTENSION_ID || ''}
          googleAdsId={process.env.NEXT_PUBLIC_GTM_ID}
          googleAdsTrialTracking={process.env.NEXT_PUBLIC_TRACKING_TRIAL}
          language={language}
          recaptchaSiteKey={process.env.RECAPTCHA_SITE_KEY || ''}
          automations={automationsEnabled()}
          mediaProcessing={
            process.env.STORAGE_PROVIDER === 'cloudflare' &&
            !!process.env.RUNPOD_API_KEY &&
            !!process.env.RUNPOD_ENDPOINT_ID
          }
        >
          <SentryComponent>
            <HtmlComponent />
            <DubAnalytics />
            <FacebookComponent />
            <XPixelComponent />
            <LinkedInPixelComponent />
            <GoogleTagManagerComponent gtmId={process.env.NEXT_PUBLIC_GTM_ID} />
            <Plausible
              domain={!!process.env.IS_GENERAL ? 'postiz.com' : 'gitroom.com'}
            >
              <LayoutContext>
                <UtmSaver />
                {children}
              </LayoutContext>
            </Plausible>
          </SentryComponent>
        </VariableContextComponent>
      </body>
    </html>
  );
}
