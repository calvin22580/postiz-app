import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import acceptLanguage from 'accept-language';
import {
  cookieName,
  headerName,
  languages,
} from '@gitroom/react/translation/i18n.config';
import { hiddenScreenRedirect } from '@gitroom/frontend/ours/developer-tools/developer.tools'; // OURS (2026-11-16): hidden upstream screens
import { keepMode } from '@gitroom/frontend/ours/brand/brand'; // OURS (2026-12-09): light by default
import { checkoutLogin, planToStart, trialPlanPage } from '@gitroom/frontend/ours/sign-in/checkout.return'; // OURS (2026-12-18): signed-out Checkout returns. OURS (2026-12-27): a plan pressed on our website while signed in
import { assistantsLogin } from '@gitroom/frontend/ours/sign-in/connect.return'; // OURS (2026-12-14): signed-out AI assistant returns
import { upstreamInvitesOn } from '@gitroom/nestjs-libraries/ours/team/team.invites'; // OURS (2026-12-24): our own team invitations replace upstream's
import { signedOutPageLogin, signedOutSettingsLogin } from '@gitroom/frontend/ours/sign-in/settings.login'; // OURS (2026-12-24): signed-out settings links. OURS (2026-12-27): and any other page of the app
acceptLanguage.languages(languages);

// This function can be marked `async` if using `await` inside
export async function proxy(request: NextRequest) {
  const nextUrl = request.nextUrl;
  if (nextUrl.pathname.startsWith('/l/')) return NextResponse.next(); // OURS (2026-12-27): a business's public link page is for everyone, and sets no cookie
  // the mobile app's ?loggedAuth= only signs in its /provider/ pages, which
  // are let through below
  const authCookie = request.cookies.get('auth') || request.headers.get('auth');
  const lng = request.cookies.has(cookieName)
    ? acceptLanguage.get(request.cookies.get(cookieName).value)
    : acceptLanguage.get(
        request.headers.get('Accept-Language') ||
          request.headers.get('accept-language')
      );

  const requestHeaders = new Headers(request.headers);
  if (lng) {
    requestHeaders.set(headerName, lng);
  }

  const topResponse = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  if (lng) {
    topResponse.headers.set(cookieName, lng);
  }
  keepMode(request, topResponse); // OURS (2026-12-09): our default (light) or the owner's choice, in upstream's "mode" cookie

  if (nextUrl.pathname.startsWith('/modal/') && !authCookie) {
    return NextResponse.redirect(new URL(`/auth/login-required`, nextUrl.href));
  }

  if (
    nextUrl.pathname.startsWith('/uploads/') ||
    nextUrl.pathname.startsWith('/p/') ||
    nextUrl.pathname.startsWith('/provider/') ||
    nextUrl.pathname.startsWith('/icons/') ||
    // the links of the review ask email, signed in or not
    nextUrl.pathname.startsWith('/review-ask/') ||
    // the page of a deletion link handles signed-out visitors itself
    nextUrl.pathname.startsWith('/delete-account/') ||
    (nextUrl.pathname.startsWith('/auth/forgot') && authCookie) || // OURS (2026-12-27): a password link also opens for someone who is signed in
    nextUrl.pathname === '/join-team' || // OURS (2026-12-24): our team invitation link, signed in or not
    // the consent screen of MCP / OAuth clients handles signed-out visitors
    // itself (sign in and come back, or connect a self-hosted instance)
    nextUrl.pathname.startsWith('/oauth/authorize')
  ) {
    return topResponse;
  }

  if (
    nextUrl.pathname.startsWith('/integrations/social/') &&
    nextUrl.href.indexOf('state=login') === -1
  ) {
    return topResponse;
  }

  // the page of a connect link (public API), opened by people with no account
  if (nextUrl.pathname.startsWith('/integrations/connect/')) {
    return topResponse;
  }

  // OURS (2026-12-18): send Checkout and AI assistant returns through login with only a fixed return path.
  const login = authCookie ? trialPlanPage(nextUrl) || (await planToStart(nextUrl, internalFetch)) : checkoutLogin(nextUrl) || assistantsLogin(nextUrl); // OURS (2026-12-28): or, signed in, the plan page on the plan pressed on our website, or while they have never had one
  if (login) return NextResponse.redirect(login);

  // If the URL is logout, delete the cookie and redirect to login
  if (nextUrl.href.indexOf('/auth/logout') > -1) {
    const response = NextResponse.redirect(
      new URL('/auth/login', nextUrl.href)
    );
    response.cookies.set('auth', '', {
      path: '/',
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: false,
          }
        : {}),
      maxAge: -1,
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    });
    return response;
  }

  if (
    nextUrl.pathname.startsWith('/auth/register') &&
    process.env.DISABLE_REGISTRATION === 'true'
  ) {
    return NextResponse.redirect(new URL('/auth/login', nextUrl.href));
  }

  const org = upstreamInvitesOn() && nextUrl.searchParams.get('org'); // OURS (2026-12-24): one of upstream's invitation links is just a link; ours open /join-team
  const url = new URL(nextUrl).search;
  if (!nextUrl.pathname.startsWith('/auth') && !authCookie) {
    const settingsLogin = signedOutSettingsLogin(nextUrl, process.env) || (!org && signedOutPageLogin(nextUrl)); if (settingsLogin) return NextResponse.redirect(settingsLogin); // OURS (2026-12-24): a settings link opens sign-in, then Settings, not an empty GitHub return (QA R29-002, R30-001)
    const providers = ['google', 'settings'];
    const findIndex = providers.find((p) => nextUrl.href.indexOf(p) > -1);
    const additional = !findIndex
      ? ''
      : (url.indexOf('?') > -1 ? '&' : '?') +
        `provider=${(findIndex === 'settings'
          ? process.env.POSTIZ_GENERIC_OAUTH
            ? 'generic'
            : 'github'
          : findIndex
        ).toUpperCase()}`;
    return NextResponse.redirect(
      new URL(`/auth${url}${additional}`, nextUrl.href)
    );
  }

  // If the url is /auth and the cookie exists, redirect to /
  if (nextUrl.pathname.startsWith('/auth') && authCookie) {
    return NextResponse.redirect(new URL(`/${url}`, nextUrl.href));
  }
  if (nextUrl.pathname.startsWith('/auth') && !authCookie) {
    if (org) {
      const redirect = NextResponse.redirect(new URL(`/`, nextUrl.href));
      redirect.cookies.set('org', org, {
        ...(!process.env.NOT_SECURED
          ? {
              path: '/',
              secure: true,
              httpOnly: true,
              sameSite: false,
              domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
            }
          : {}),
        expires: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      });
      return redirect;
    }
    return topResponse;
  }
  try {
    if (org) {
      const { id } = await (
        await internalFetch('/user/join-org', {
          body: JSON.stringify({
            org,
          }),
          method: 'POST',
          // joining doesn't depend on the selected org, and a stale one
          // would be refused
          headers: { showorg: '' },
        })
      ).json();
      const redirect = NextResponse.redirect(
        new URL(`/?added=true`, nextUrl.href)
      );
      if (id) {
        redirect.cookies.set('showorg', id, {
          ...(!process.env.NOT_SECURED
            ? {
                path: '/',
                secure: true,
                httpOnly: true,
                sameSite: false,
                domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
              }
            : {}),
          expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
        });
      }
      return redirect;
    }
    // OURS (2026-11-16): typed addresses of hidden upstream screens go to ours
    const oursRedirect = hiddenScreenRedirect(nextUrl.pathname);
    if (oursRedirect) {
      return NextResponse.redirect(new URL(oursRedirect + nextUrl.search, nextUrl.href));
    }
    if (nextUrl.pathname === '/') {
      return NextResponse.redirect(
        new URL(
          !!process.env.IS_GENERAL ? '/launches' : `/analytics`,
          nextUrl.href
        )
      );
    }

    return topResponse;
  } catch (err) {
    console.log('err', err);
    return NextResponse.redirect(new URL('/auth/logout', nextUrl.href));
  }
}

// See "Matching Paths" below to learn more
export const config = {
  matcher: '/((?!api/|_next/|_static/|_vercel|[\\w-]+\\.\\w+).*)',
};