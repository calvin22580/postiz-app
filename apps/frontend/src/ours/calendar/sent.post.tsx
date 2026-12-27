'use client';
// OURS (2026-12-27): a post that has gone out opened in the ordinary editor,
// with Update, Post now and Save as draft, and nothing to say it was out. Now a
// strip at the top says so and leads to what an owner opens it for: the post
// itself, how it did, and using it again. Each does what the calendar card's own
// icon does. Leaving without having changed anything asks nothing.
// Once it is out on every channel, Post now and Save as draft are left out: the
// first posts a second copy, the second only makes the calendar forget the post
// went out. Update stays: it asks whether to change just the details here or post
// again. A failed or repeating post keeps upstream's editor.
import { FC, useEffect, useRef } from 'react';
import { capitalize } from 'lodash';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useExistingData } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { isUSCitizen } from '@gitroom/frontend/components/launches/helpers/isuscitizen.utils';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { launchControls } from '@gitroom/frontend/ours/calendar/use.calendar.save';
import { useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';
import { nothingToLose, quietLeave } from '@gitroom/frontend/ours/editor/quiet.leave';
import { isSandboxChannel } from '@gitroom/frontend/ours/sandbox/sandbox.markers';

type Opened = ReturnType<typeof useExistingData>;
// what the post's calendar card can do, handed over by calendar.tsx
type CardActions = {
  see: () => void;
  // left out where the channel's statistics are switched off
  results?: () => void;
  // finds the post on the platform first, when its ID never came back
  connect: () => void;
  again: () => Promise<void>;
};

const isOut = ({ posts }: Pick<Opened, 'posts'>) =>
  posts?.[0]?.state === 'PUBLISHED' && !posts[0].intervalInDays;
const channelsOf = (opened: Opened) => [opened, ...(opened.siblings || [])];

// Whether the open post is out on every channel. The editor's values are
// remembered as they stand when the owner first touches the page, by when most
// settings that load late are in, and compared when it closes. Dictation and
// assistive technology change a field without a pointer or a key.
const TOUCHES = ['pointerdown', 'keydown', 'dragenter', 'click', 'beforeinput', 'input'] as const;

// A setting that wasn't there yet is let go only while it is empty or off: it
// may have loaded late (plugs), or be the owner's ("Made with AI").
type Channel = { id: string; settings?: Record<string, unknown> };
const nothingSet = (key: string, value: unknown) =>
  value === null || value === '' || value === false || (Array.isArray(value) && !value.length) ||
  (/^plug--.*--delay$/.test(key) && Number(value) === 0);
const unchanged = (before: string, after: string) => {
  const had: Channel[] = JSON.parse(before);
  const now: Channel[] = JSON.parse(after);
  now.forEach(({ settings }, i) => {
    for (const key of Object.keys(settings ?? {})) {
      if (!(key in (had[i]?.settings ?? {})) && nothingSet(key, settings![key])) delete settings![key];
    }
  });
  return before === JSON.stringify(now);
};
export const useSentPost = (opened: Opened, readValues: () => Promise<unknown>) => {
  const out = isOut(opened);
  const read = useRef(readValues);
  read.current = readValues;
  useEffect(() => {
    if (!out) return;
    const now = async () => {
      const controls = launchControls(useLaunchStore.getState());
      return { controls, values: JSON.stringify(await read.current()) };
    };
    let first: ReturnType<typeof now> | undefined;
    const remember = () => {
      first ??= now();
      first.catch(() => undefined);
    };
    TOUCHES.forEach((touch) => window.addEventListener(touch, remember, true));
    const loud = quietLeave(async () => {
      remember();
      // a picture on its way isn't in the values yet
      if (useLaunchStore.getState().locked) return false;
      const before = await first!;
      const after = await now();
      return before.controls === after.controls && unchanged(before.values, after.values);
    });
    return () => {
      loud();
      TOUCHES.forEach((touch) => window.removeEventListener(touch, remember, true));
    };
  }, [out]);
  return channelsOf(opened).every(isOut);
};

export const SentPostNotice: FC = () => {
  const t = useT();
  const modal = useModals();
  const label = useChannelLabel();
  const { data: channels } = useIntegrationList();
  const opened = useExistingData() as Opened & { cardActions?: CardActions };
  if (!isOut(opened)) {
    return null;
  }
  const { cardActions: card } = opened;
  const post: Opened['posts'][number] & { integration?: { providerIdentifier: string } } = opened.posts[0];
  const test = isSandboxChannel(post.integration?.providerIdentifier);
  // Not publishDate: "Just update the post details" moves that. Days after it,
  // this is when the hourly search found the post was out (late.post.ts).
  const at = fromUtc(post.publishedAt);
  const known = !!post.publishedAt && at.diff(fromUtc(post.publishDate), 'day') < 2;
  const us = isUSCitizen();
  const when = {
    date: at.format(us ? 'MM/DD/YYYY' : 'DD/MM/YYYY'),
    time: at.format(us ? 'hh:mm A' : 'HH:mm'),
    interpolation: { escapeValue: false },
  };
  const channel = (channels || []).find((p: { id: string }) => p.id === opened.integration);
  // named while another of its channels is still to go out, or failed
  const everywhere = channelsOf(opened).every(isOut) || !channel;

  // for what closes this editor
  const leave = async (then: () => unknown) => {
    if (
      !(await nothingToLose()) &&
      !(await deleteDialog(
        t(
          'are_you_sure_you_want_to_close_this_modal_all_data_will_be_lost',
          'Are you sure you want to close this modal? (all data will be lost)'
        ),
        t('yes_close_it', 'Yes, close it!')
      ))
    ) {
      return;
    }
    modal.closeById('add-edit-modal');
    await then();
  };

  // Connect Post closes every modal, also from its Cancel
  const results =
    post.releaseId === 'missing' ? card?.results && (() => leave(card.connect)) : card?.results;
  const actions = [
    { name: t('ours_sent_see', 'See the post'), run: post.releaseURL?.startsWith('http') ? card?.see : undefined },
    { name: t('ours_sent_results', 'How it did'), run: post.releaseId ? results : undefined },
    { name: t('ours_sent_again', 'Use it again'), run: card && (() => leave(card.again)) },
  ].filter(({ run }) => run);

  return (
    <div
      data-testid="sent-post-notice"
      className="flex flex-wrap items-center gap-x-[20px] gap-y-[10px] px-[20px] py-[12px] mobile:px-[16px] text-[14px] text-textColor border-b border-newBorder"
    >
      <div role="status" className="flex-1 min-w-[240px]">
        <div className="font-[600]">
          {test && known
            ? t('ours_sent_test', 'This was a test on {{date}} at {{time}}. Nothing was published.', when)
            : test
            ? t('ours_sent_test_only', 'This was a test. Nothing was published.')
            : !known
            ? t('ours_sent_already', 'This post has already gone out.')
            : everywhere
            ? t('ours_sent_on', 'This post went out on {{date}} at {{time}}.', when)
            : t('ours_sent_channel_on', 'This post went out to {{channel}} on {{date}} at {{time}}.', {
                ...when,
                channel: `${capitalize(channel.identifier.split('-')[0])} (${label(channel)})`,
              })}
        </div>
        {!test && (
          <div>{t('ours_sent_unchanged', 'Changing it here won’t change the published post.')}</div>
        )}
      </div>
      {!!actions.length && (
        <div className="flex flex-wrap gap-[8px]">
          {actions.map(({ name, run }) => (
            <button
              key={name}
              type="button"
              onClick={run}
              className="h-[36px] px-[14px] rounded-[8px] bg-btnSimple text-btnText text-[13px] font-[600] whitespace-nowrap"
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
