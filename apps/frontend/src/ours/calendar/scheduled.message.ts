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

// names: the channels as one text (use.matching.channels.ts)
export const scheduledMessage = (
  t: ReturnType<typeof useT>,
  saved: Saved,
  names: (ids: string[]) => string
) => {
  const channels = names(saved.posts.map(({ integration }) => integration.id));
  const plain = { interpolation: { escapeValue: false } };
  if (saved.type === 'draft') {
    return t('ours_saved_draft', 'Saved as a draft. It won’t go out until you schedule it.');
  }
  const times = saved.posts.map(({ date }) => fromUtc(date || saved.date)).sort((a, b) => +a - +b);
  // a time that has passed is posted straight away
  const next = times.find((time) => time.isAfter(dayjs()));
  if (saved.type === 'now' || !next) {
    return t('ours_posting_now', 'Posting now to {{channels}}', { channels, ...plain });
  }
  const when = {
    channels,
    date: next.format(isUSCitizen() ? 'MM/DD/YYYY' : 'DD/MM/YYYY'),
    time: next.format(isUSCitizen() ? 'hh:mm A' : 'HH:mm'),
    ...plain,
  };
  return saved.inter || times.some((time) => !time.isSame(next, 'minute'))
    ? t('ours_scheduled_next', 'Scheduled for {{channels}}. The next one goes out on {{date}} at {{time}}.', when)
    : t('ours_scheduled', 'Scheduled for {{date}} at {{time}} on {{channels}}', when);
};
