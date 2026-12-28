'use client';
// OURS (2026-12-27): asks whether a change made to one channel's copy of a
// post is meant for the others too (the rules are in matching.channels.ts).
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { labelText, platformName } from '@gitroom/helpers/ours/channel.label';
import { scheduledMessage } from '@gitroom/frontend/ours/calendar/scheduled.message';
import { changedAlone, changedOnly, isPast, matchOthers, Opened, Written } from '@gitroom/frontend/ours/calendar/matching.channels';

// more names than this read as a wall, so they are counted instead
const NAMED = 3;

export const useMatchingChannels = (
  opened: Opened[],
  channel: (id: string) => { name?: string; identifier?: string }
) => {
  const t = useT();
  const decision = useDecisionModal();
  const toaster = useToaster();
  const plain = { interpolation: { escapeValue: false } };
  // among: every channel of the post. A Page and an Instagram account of the
  // same name say which is which, as there is no logo in a sentence.
  const namesAmong = (among: string[]) => {
    const same = (name?: string) => among.filter((id) => channel(id).name === name).length > 1;
    const label = (id: string) => {
      const { name, identifier } = channel(id);
      return name && same(name) ? labelText(name, platformName(identifier)) : name;
    };
    return (ids: string[]) =>
      ids.length > NAMED
        ? t('ours_channels_count', '{{count}} channels', { count: ids.length })
        : ids.map(label).filter(Boolean).join(', ');
  };
  const names = namesAmong(opened.map(({ integration }) => integration));

  return {
    // before the save: the others' text, pictures or time follow if the
    // owner says so. Closing the question leaves them as they are. False when
    // the new time passed while it was open: a post scheduled for it would go
    // out at once, so the owner chooses again.
    match: async (written: Written[], date: string, savedAs: (id: string) => string) => {
      const alone = opened.length > 1 && changedAlone(opened, written, date, (id) => channel(id).identifier, savedAs);
      if (!alone) return true;
      const one = names([alone.one.was.integration]);
      const values = { one, others: names(alone.others.map((channel) => channel.was.integration)), ...plain };
      const yes = await decision.open({
        title: t('ours_match_channels', 'Change the other channels too?'),
        // both when both changed: a yes gives the others the two of them
        description: [
          alone.one.text &&
            t(
              'ours_match_channels_text',
              'You changed the text or pictures for {{one}} only. They’re still the old ones for {{others}}.',
              values
            ),
          alone.one.moved &&
            t(
              'ours_match_channels_time',
              'You changed the time for {{one}} only. It’s still the old time for {{others}}.',
              values
            ),
        ]
          .filter(Boolean)
          .join(' '),
        approveLabel: t('ours_match_channels_yes', 'Change them too'),
        cancelLabel: t('ours_match_channels_no', 'Only {{one}}', values),
      });
      const saving = [alone.one, ...(yes ? alone.others : [])];
      if (
        alone.one.moved &&
        isPast(alone.one.post, date) &&
        saving.some(({ was }) => savedAs(was.integration) === 'schedule')
      ) {
        // the server's own words for it (PAST_SCHEDULE_MESSAGE)
        toaster.show(
          t(
            'ours_time_passed',
            'That time has already passed. Choose a later time, or use Post now to publish straight away.'
          ),
          'warning'
        );
        return false;
      }
      if (yes) matchOthers(alone, date);
      return true;
    },
    // after it, for a new post or a draft that was scheduled: undefined for any
    // other change. before: each channel's state, and what it was saved as
    added: (saved: Parameters<typeof scheduledMessage>[1], before: { was: string; now: string }[]) =>
      before.every(({ was, now }) => was === 'draft' && (now === 'schedule' || now === 'now') && now === saved.type)
        ? scheduledMessage(t, saved, namesAmong(saved.posts.map(({ integration }) => integration.id)))
        : undefined,
    // after it: undefined when the change reached every channel, or none
    saved: (written: Written[], date: string, savedAs: (id: string) => string) => {
      const changed = opened.length > 1 && changedOnly(opened, written, date, savedAs);
      if (!changed) return undefined;
      const channels = { channels: names(changed.ids), ...plain };
      return !changed.moved
        ? t('ours_changed_post_only', 'Text or pictures changed for {{channels}} only', channels)
        : !changed.text
        ? t('ours_changed_time_only', 'Time changed for {{channels}} only', channels)
        : t('ours_changed_both_only', 'Text or pictures, and time, changed for {{channels}} only', channels);
    },
  };
};
