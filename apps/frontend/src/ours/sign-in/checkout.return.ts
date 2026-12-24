// OURS (2026-12-18): only the plan page and its two Checkout notices can
// travel through login (the page itself since 22/12/2026: a new sign-up
// starts its free trial there).
// Billing and approval still come from the server.
// OURS (2026-12-22): and the First week page, which our emails link to.
// OURS (2026-12-24): and Settings, which our emails' footers link to (settings.login.ts).
export function isCheckoutReturn(path: string) {
  return path === '/first-week' || path === '/settings' || path === '/plan' || path === '/plan?checkout=success' || path === '/plan?checkout=cancelled';
}

export function checkoutLogin(url: Pick<URL, 'pathname' | 'searchParams' | 'href'>) {
  if (url.pathname === '/first-week') return new URL('/auth/login?returnUrl=%2Ffirst-week', url.href);
  if (url.pathname !== '/plan') return null;
  const outcomes = url.searchParams.getAll('checkout');
  const target = outcomes.map(value => '/plan?checkout=' + value).find(isCheckoutReturn);
  if (!target) return null;

  // Drop unrelated fields and leave ambiguous returns at plain sign-in.
  const login = new URL('/auth/login', url.href);
  if (outcomes.length === 1) login.searchParams.set('returnUrl', target);
  return login;
}
