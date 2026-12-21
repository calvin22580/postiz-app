// OURS (2026-12-21): the text of a post on one calendar card line. Upstream's
// plain-text helper drops paragraph tags with no gap, so "unit 2" followed by
// a new paragraph "10 mugs left" read "unit 210 mugs left" on the card and in
// its accessible name. Every closing block and line break becomes a space.
// The helper itself is shared with posting (X), so it stays as it is.
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';

export const calendarCardText = (html: string) =>
  stripHtmlValidation(
    'none',
    (html || '').replace(/<\/(?:p|li|h[1-6]|div|blockquote)>/gi, '$& '),
    false,
    true,
    false
  )
    .replace(/\s+/g, ' ')
    .trim();
