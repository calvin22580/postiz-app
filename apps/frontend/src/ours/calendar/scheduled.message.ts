// OURS (2026-12-27): what happened to a new post, or a draft that was scheduled. Upstream says "Added
// successfully" whether it was scheduled, sent or kept as a draft.
import dayjs from 'dayjs';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { isUSCitizen } from '@gitroom/frontend/components/launches/helpers/isuscitizen.utils';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

type Saved = {
  type: 'draft' | 'now' | 'schedule' | 'update';
  // UTC, as sent to the server; a channel can have its own
  date: string;
  inter?: number;
  posts: { integration: { id: string }; date?: string }[];
};

// The server sends a repeating post up to two hours late, and otherwise waits
// for its next date (REANCHOR_GRACE_MS in post.activity.ts).
const GRACE_HOURS = 2;
const goesOut = (date: string, inter?: number) => {
  const time = fromUtc(date);
  const late = dayjs().diff(time, 'hour', true);
  return inter && late > GRACE_HOURS ? time.add(Math.ceil(late / (inter * 24)) * inter * 24, 'hour') : time;
};

// names: the channels as one text (use.matching.channels.ts)
export const scheduledMessage = (
  t: ReturnType<typeof useT>,
  saved: Saved,
  names: (ids: string[]) => string
): string => {
  const plain = { interpolation: { escapeValue: false } };
  if (saved.type === 'draft') {
    return t('ours_saved_draft', 'Saved as a draft. It won’t go out until you schedule it.');
  }
  const posts = saved.posts
    .map(({ integration, date }) => ({ id: integration.id, at: goesOut(date || saved.date, saved.inter) }))
    .sort((a, b) => +a.at - +b.at);
  // a time that has passed is posted straight away
  const later = saved.type === 'now' ? [] : posts.filter(({ at }) => at.isAfter(dayjs()));
  const now = posts.filter((post) => !later.includes(post));
  const posting =
    now.length && t('ours_posting_now', 'Posting now to {{channels}}', { channels: names(now.map(({ id }) => id)), ...plain });
  if (!later.length) {
    return posting || '';
  }
  const [{ at: next }] = later;
  const when = {
    channels: names(later.map(({ id }) => id)),
    date: next.format(isUSCitizen() ? 'MM/DD/YYYY' : 'DD/MM/YYYY'),
    time: next.format(isUSCitizen() ? 'hh:mm A' : 'HH:mm'),
    ...plain,
  };
  const scheduled =
    saved.inter || later.some(({ at }) => !at.isSame(next, 'minute'))
      ? t('ours_scheduled_next', 'Scheduled for {{channels}}. The next one goes out on {{date}} at {{time}}.', when)
      : t('ours_scheduled', 'Scheduled for {{date}} at {{time}} on {{channels}}', when);
  return posting ? `${posting}. ${scheduled}` : scheduled;
};
