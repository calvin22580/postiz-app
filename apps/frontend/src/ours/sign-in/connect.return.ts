// OURS (2026-12-14): return to AI assistants, never relay caller-supplied query parameters.
// OURS (2026-12-19): moved unchanged out of upstream's proxy.ts, which calls it
// for signed-out visits only (tests: connect.return.spec.ts).
export function assistantsLogin(url: Pick<URL, 'pathname' | 'href'>) {
  if (url.pathname !== '/connect-claude') return null;
  return new URL('/auth/login?returnUrl=%2Fconnect-claude', url.href);
}
