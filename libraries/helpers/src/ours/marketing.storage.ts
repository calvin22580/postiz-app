// OURS (2026-12-22): upstream keeps the first page visited, the website that
// sent the visitor and any campaign tag in the browser, without asking. We use
// none of them, so nothing new is kept and what an earlier visit left is
// removed. Always true: the caller stops there.
export function forgetMarketing() {
  try {
    for (const key of ['landingUrl', 'referrer', 'utm']) localStorage.removeItem(key);
  } catch {
    // Storage may be blocked.
  }
  return true;
}
