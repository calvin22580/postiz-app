// OURS (2026-12-21): what a screen reader says for a post on the phone's Month
// view (QA R06-001). There the card (components/launches/calendar.tsx) shows
// only the channel's picture, its text is hidden, so two posts on one channel
// sounded the same. This adds, for screen readers only and only where that
// text is hidden, a short excerpt with the post's day and time in the owner's
// time zone and clock. Every other view already reads the card's own text.
import { FC, KeyboardEvent } from 'react';
import type { Dayjs } from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { calendarCardText } from '@gitroom/frontend/ours/calendar/calendar.card.text';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { isUSCitizen } from '@gitroom/frontend/components/launches/helpers/isuscitizen.utils';
import { calendarFormats } from '@gitroom/frontend/ours/locale/locale';
import { keyboardButton } from '@gitroom/frontend/ours/a11y/keyboard.choice';

// enough words to tell two posts apart, short enough to listen to
const EXCERPT_LENGTH = 40;

// characters as people see them: a letter with its accent, a whole emoji
// (flags, families and skin tones included). Code points where the browser
// can't segment text.
// (Intl.Segmenter is not in this project's TypeScript lib, hence the type.)
type GraphemeSegmenter = new (
  locale: undefined,
  options: { granularity: 'grapheme' }
) => { segment: (text: string) => Iterable<{ segment: string }> };
const graphemes = (text: string) => {
  const Segmenter = (
    globalThis.Intl as unknown as { Segmenter?: GraphemeSegmenter } | undefined
  )?.Segmenter;
  return Segmenter
    ? Array.from(
        new Segmenter(undefined, { granularity: 'grapheme' }).segment(text),
        (part) => part.segment
      )
    : Array.from(text);
};

// the post's text as the card shows it (a space between lines and
// paragraphs, so "unit 2" and "10 mugs left" never read "unit 210": QA
// R09-002), cut at a word near the limit; counted in characters as people
// see them, so an emoji or an accent is never split
export const postExcerpt = (content: string, max = EXCERPT_LENGTH) => {
  const text = calendarCardText(content);
  const chars = graphemes(text);
  if (chars.length <= max) {
    return text;
  }
  const cut = chars.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  return (space > cut.length / 2 ? cut.slice(0, space) : cut).trimEnd() + '…';
};

export const PhoneMonthPostName: FC<{
  display: string;
  // the day of the Month cell the card is in: a repeating post's own day
  date: Dayjs;
  post: { content: string; publishDate: string | Date; state?: string };
}> = ({ display, date, post }) => {
  const t = useT();
  if (display !== 'month') {
    return null;
  }
  const us = isUSCitizen();
  const excerpt = postExcerpt(post.content) || t('no_content', 'no content');
  const day = date.format(calendarFormats(us).dayAndMonth); // the region's date order on either clock (QA R28-001)
  const time = fromUtc(post.publishDate).format(us ? 'hh:mm A' : 'HH:mm');
  return (
    // hidden where the card's own text shows (desktop), read but not drawn
    // where it doesn't (phones)
    <span className="sr-only hidden mobile:block" data-testid="phone-month-post-name">
      {`${post.state === 'DRAFT' ? t('draft', 'Draft') + ': ' : ''}${excerpt}, ${day}, ${time}`}
    </span>
  );
};

// OURS (2026-12-21): a failed post says so in its name, with the reason (QA
// R07-002). The card shows the failure only as a red ring and a "!" whose
// reason appears on hover, which a keyboard or screen reader never reaches.
// The reason is the same curated text as that hover (the server sends only
// curated text, never the raw failure), read first so it isn't missed.
export const failedPostName = (
  t: ReturnType<typeof useT>,
  error?: string | null
) => {
  const reason = (
    error ||
    t('post_failed_reason', 'An error occurred while publishing this post')
  ).trim();
  return `${t('post_failed', 'Failed')}: ${reason}${
    /[.!?]$/.test(reason) ? '' : '.'
  }`;
};

export const FailedPostName: FC<{ state?: string; error?: string | null }> = ({
  state,
  error,
}) => {
  const t = useT();
  if (state !== 'ERROR') {
    return null;
  }
  return (
    <span className="sr-only" data-testid="failed-post-name">
      {failedPostName(t, error) + ' '}
    </span>
  );
};

// OURS (2026-12-21): the actions a card shows on hover (duplicate, preview,
// open the published post, statistics, delete) are reachable with Tab and
// work with Space or Enter (QA R08-005). Each is named after its action, the
// post's channel (its current name, as the card's picture is: R05-013) and
// the post, as its hover tooltip names only the action and the copies of one
// post on several channels share their text; Tab reaches them before the
// card's own name. The card keeps them out of sight until hover or keyboard
// focus, so the mouse sees what it always did. They sit on the card's
// coloured header, whose text is white, so their focus ring is white too.
//
// One Tab stop each (QA R09-003): the icon inside carries the hover tooltip,
// whose focus listeners make an SVG a Tab stop of its own in Chromium, with
// no name and no keys. The icon is taken out of the Tab order, and Space or
// Enter pressed while it has focus anyway (after a click) runs the action.
const iconsOutOfTabOrder = (action: Element | null) =>
  action?.querySelectorAll('svg').forEach((icon) => icon.setAttribute('tabindex', '-1'));

export const cardAction = (
  action: string,
  post: { content: string; integration?: { name?: string } | null },
  channel?: { name?: string } | null
) => {
  const about = [channel?.name || post.integration?.name, postExcerpt(post.content)]
    .filter(Boolean)
    .join(', ');
  const button = keyboardButton({
    label: about ? `${action}: ${about}` : action,
    ringColor: '#fff',
  });
  return {
    ...button,
    ref: iconsOutOfTabOrder,
    onKeyDown: (event: KeyboardEvent<HTMLElement | SVGElement>) => {
      const icon = event.target instanceof SVGElement && event.target !== event.currentTarget;
      if (icon && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        if (!event.repeat) (event.currentTarget as HTMLElement).click();
        return;
      }
      button.onKeyDown?.(event);
    },
  };
};
