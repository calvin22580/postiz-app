import { findOffer, OFFERS } from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';

// OURS (2026-12-18): only the plan page and its two Checkout notices can
// travel through login (the page itself since 22/12/2026: a new sign-up
// starts its free trial there).
// Billing and approval still come from the server.
// OURS (2026-12-22): and the First week page, which our emails link to.
// OURS (2026-12-24): and Settings, which our emails' footers link to (settings.login.ts).
// OURS (2026-12-27): and the plan page opened on the plan they pressed on our website.
export const planPath = (id?: string) => (id ? '/plan?choose=' + id : '/plan');

export function isCheckoutReturn(path: string) {
  return OFFERS.some(({ id }) => path === planPath(id)) || path === '/first-week' || path === '/settings' || path === '/plan' || path === '/plan?checkout=success' || path === '/plan?checkout=cancelled';
}

// OURS (2026-12-27): someone already signed in who presses a plan on our
// website goes to the plan page: opened on it, or showing the plan they have.
export function trialPlanPage(url: Pick<URL, 'pathname' | 'searchParams' | 'href'>) {
  const offer = url.pathname === '/auth/trial' && findOffer(url.searchParams.get('plan'));
  return offer ? new URL(planPath(offer.id), url.href) : null;
}

// OURS (2026-12-28): someone signed in who opens the sign-in or trial page (or
// has just signed in on it) goes to the plan page while their business has
// never had a plan. Anyone else, and any doubt, goes where they always did.
export async function planToStart(
  url: Pick<URL, 'pathname' | 'href'>,
  ask: (path: string, options: RequestInit) => Promise<Response>
) {
  if (url.pathname !== '/auth/login' && url.pathname !== '/auth/trial') return null;
  try {
    const response = await ask('/ours/plan/subscription/to-start', { signal: AbortSignal.timeout(3000) });
    return response.ok && (await response.json()).toStart === true ? new URL(planPath(), url.href) : null;
  } catch {
    return null;
  }
}

export function checkoutLogin(url: Pick<URL, 'pathname' | 'searchParams' | 'href'>) {
  if (url.pathname === '/first-week') return new URL('/auth/login?returnUrl=%2Ffirst-week', url.href);
  if (url.pathname !== '/plan') return null;
  const outcomes = url.searchParams.getAll('checkout');
  const chosen = url.searchParams.getAll('choose');
  const target = outcomes.map(value => '/plan?checkout=' + value).find(isCheckoutReturn)
    || (!outcomes.length && chosen.length === 1 && findOffer(chosen[0]) && planPath(chosen[0]));
  if (!target) return null;

  // Drop unrelated fields and leave ambiguous returns at plain sign-in.
  const login = new URL('/auth/login', url.href);
  if (outcomes.length < 2) login.searchParams.set('returnUrl', target);
  return login;
}
