// OURS (2026-12-24): a signed-out visit to /settings (our emails' footers link
// there) went to /auth?provider=GITHUB, upstream's return from GitHub or
// generic OAuth sign-in, whose callback is /settings. Without such a sign-in
// that page waits for a code that never comes and shows no form at all (QA
// R29-002). Upstream's redirect stays only for a real return: the sign-in
// screens offer GitHub or generic OAuth sign-in, decided as upstream's layouts
// and login.tsx decide it, and the address carries the code. Anyone else goes
// to the sign-in form, and back to Settings once signed in (QA R30-001).
// Returns null where upstream's own redirect should run, so every other
// address, Google's sign-in return (/integrations/social/youtube) included,
// is left to upstream.
type Env = Record<string, string | undefined>;

// Upstream's layouts pass isGeneral={!!IS_GENERAL} and
// genericOauth={!!POSTIZ_GENERIC_OAUTH}; login.tsx shows GitHub when
// !isGeneral and generic OAuth when isGeneral && genericOauth.
export const oauthSignInShown = (env: Env) =>
  !env.IS_GENERAL || !!env.POSTIZ_GENERIC_OAUTH;

export const signedOutSettingsLogin = (
  url: Pick<URL, 'href' | 'pathname' | 'searchParams'>,
  env: Env
) => {
  // Settings itself, and any other address upstream would send to the empty
  // /auth?provider=GITHUB ("settings" anywhere in it, unless "google" is,
  // which upstream checks first). A channel's return (/integrations/…) stays
  // upstream's.
  const settings = url.pathname === '/settings';
  if (!settings && (url.href.indexOf('settings') === -1 || url.href.indexOf('google') > -1)) return null;
  if (url.pathname.startsWith('/integrations/')) return null;
  if (oauthSignInShown(env) && url.searchParams.get('code')) return null;
  const login = new URL('/auth/login', url.href);
  // a fixed return, accepted by auth.return.ts (isCheckoutReturn), for
  // Settings itself only
  if (settings) login.searchParams.set('returnUrl', '/settings');
  return login;
};

// OURS (2026-12-27): the same for any other page of the app, such as the
// calendar our emails link to. Upstream opens /auth, the form that starts a
// free trial, so a customer in a hurry could think their account had gone.
// The front page and a channel's return stay upstream's, as does an address
// upstream could read as a sign-in's return (above, and Google's).
export const signedOutPageLogin = (url: Pick<URL, 'href' | 'pathname'>) =>
  url.pathname === '/' || url.pathname.startsWith('/integrations/') || /google|settings/.test(url.href)
    ? null
    : new URL('/auth/login', url.href);
