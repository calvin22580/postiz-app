// OURS (2026-12-15): distinguish ordinary navigation (null) from a broken
// draft link (''). The latter must show the missing notice, never another row.
export function draftHandle(hash: string) {
  if (!/^#draft/i.test(hash)) return null;
  return /^#draft=([a-f0-9]{32})$/.exec(hash)?.[1] ?? '';
}

// OURS (2026-12-15): both the signed-in layout and the calendar load the
// channel list. Suppress its background provider scope repair during review.
export function reviewListPath(path: string) {
  if (typeof window === 'undefined') return path;
  const { pathname, hash } = window.location;
  const review = /^\/connect-claude\/?$/.test(pathname) ||
    (/^\/launches\/?$/.test(pathname) && hash.startsWith('#review='));
  return review ? path + '?review=1' : path;
}

// Full navigation makes Calendar read the current business and day again.
export function visitCalendar(href: string) {
  window.location.assign(href);
}
