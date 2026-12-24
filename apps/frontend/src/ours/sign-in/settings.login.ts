// OURS (2026-12-24): a signed-out visit to a link with "settings" in it (our
// emails' footers link to /settings) went to /auth?provider=GITHUB, upstream's
// return from GitHub or generic OAuth sign-in, whose callback is /settings.
// Without such a sign-in that page waits for a code that never comes and shows
// no form at all (QA R29-002). Upstream's redirect stays only for a real
// return: that sign-in is configured (the variables upstream's backend reads)
// and the address carries the code. Anyone else goes to the sign-in form.
// Returns null where upstream's own redirect should run.
type Env = Record<string, string | undefined>;

export const settingsLoginProvider = (env: Env) =>
  env.POSTIZ_GENERIC_OAUTH ? 'GENERIC' : env.GITHUB_CLIENT_ID ? 'GITHUB' : null;

export const signedOutSettingsLogin = (url: Pick<URL, 'href' | 'searchParams'>, env: Env) => {
  // upstream checks "google" first, and treats that case itself
  if (url.href.indexOf('google') > -1 || url.href.indexOf('settings') === -1) return null;
  if (settingsLoginProvider(env) && url.searchParams.get('code')) return null;
  return new URL('/auth/login', url.href);
};
