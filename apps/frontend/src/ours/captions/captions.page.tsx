'use client';
// OURS (2026-12-16): Offer Calendar before profile setup or a first week of drafts.
// OURS: "Your posts for next week", the review screen. Captions written from
// the business profile, grouped by day. Each one waits for the owner, who can
// approve, edit, rewrite or reject it (Milestone 5). Nothing is scheduled
// until they approve it: on a Sandbox channel, or with OURS_REAL_CHANNEL_POSTS
// on, on the business's own channel for each platform.
import { FC, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSWRConfig } from 'swr';
import { listOf } from '@gitroom/frontend/ours/results/results.hooks';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import {
  Caption,
  CaptionChannel,
  CaptionWeek,
  captionWeekKey,
  CHANGED_SINCE_SEEN_ALL,
  isBusinessSwitchedRefusal,
  isCaptionWeekResponse,
  isChangedSinceSeen,
  useCaptionChannels,
  useCaptionWeek,
  useChannelChoices,
} from '@gitroom/frontend/ours/captions/captions.hooks';
import {
  BusinessSwitchedError,
  profileNavigation,
  readError,
  useBusinessProfile,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { BRAND_KIT_KEY, useBrandKit } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { BrandKitPanel } from '@gitroom/frontend/ours/graphics/brand.kit.panel';
import { UkDatesPanel } from '@gitroom/frontend/ours/seasonal/uk.dates.panel';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { useBrandMemory } from '@gitroom/frontend/ours/memory/memory.hooks';
import { BlogPostsPanel } from '@gitroom/frontend/ours/blog/blog.card';
import { PHOTOS_KEY } from '@gitroom/frontend/ours/photos/photos.hooks';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';
import { PhotosPanel } from '@gitroom/frontend/ours/photos/photos.panel';
import { labelText } from '@gitroom/frontend/ours/channels/channel.label';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  aPlatform,
  CaptionCard,
  type CaptionCopy,
  type CardActivity,
  Destination,
  PLATFORMS,
  PrimarySmallButton,
  SecondaryButton,
} from '@gitroom/frontend/ours/captions/caption.card';

type Filter = 'all' | Caption['status'];
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'PENDING_APPROVAL', label: 'Waiting' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
];

// weekStart is a calendar date (YYYY-MM-DD), not an instant
const formatDay = (date: string) => newDayjs(date).format('dddd DD/MM/YYYY');

// A lost response can precede the server claiming the week. Give it two
// more reads after the immediate one. Never repeat the write. Unmounting
// on confirmation, a business switch or a new attempt cancels the checks.
const UnconfirmedStart: FC<{ org: string; checking: boolean }> = ({ org, checking }) => {
  const { mutate } = useSWRConfig();
  useEffect(() => {
    let cancelled = false;
    let timer = setTimeout(async () => {
      await mutate(captionWeekKey(org));
      if (!cancelled) {
        timer = setTimeout(() => void mutate(captionWeekKey(org)), 3000);
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mutate, org]);

  return (
    <div className="flex flex-col items-start gap-[4px]">
      <span>We couldn’t confirm whether your posts started. Checking again won’t use another week.</span>
      <button
        type="button"
        className="min-h-[44px] text-newTextColor underline"
        onClick={() => void mutate(captionWeekKey(org))}
        disabled={checking}
      >
        {checking ? 'Checking…' : 'Check for drafts'}
      </button>
    </div>
  );
};

// OURS (2026-12-15): override the global !important outline reset only
// inside this scroller. Leave a gap around filled buttons in both themes.
// `foot`: the height of a bar that stays at the bottom of the screen, so a
// focused control never ends up behind it.
export const Shell: FC<{ children: React.ReactNode; foot?: number }> = ({ children, foot = 0 }) => (
  <div
    style={foot ? { paddingBottom: foot, scrollPaddingBottom: foot } : undefined}
    onFocus={({ target, currentTarget }) => {
      // The browser can scroll just the control into view, clipping its outline.
      if (target.tabIndex < 0 || !target.matches(':focus-visible')) return;
      const control = target.getBoundingClientRect();
      const page = currentTarget.getBoundingClientRect();
      if (control.top < Math.max(page.top, 0) + 6 || control.bottom > Math.min(page.bottom, window.innerHeight) - 6 - foot) {
        target.scrollIntoView?.({ block: 'center' });
      }
    }}
    className="flex-1 bg-newBgColorInner overflow-auto scroll-p-[6px] p-[40px] mobile:p-[16px] [&_:focus-visible]:![outline:3px_solid_var(--new-btn-text)] [&_:focus-visible]:outline-offset-2"
  >
    <div className="max-w-[820px] mx-auto flex flex-col gap-[16px] mobile:gap-[12px]">{children}</div>
  </div>
);

export const Notice: FC<{ children: React.ReactNode; tone?: 'plain' | 'demo'; testId?: string }> = ({
  children,
  tone = 'plain',
  testId,
}) => (
  <div
    data-testid={testId}
    className={clsx(
      'rounded-[10px] border px-[16px] py-[12px] text-[14px] leading-[1.6]',
      tone === 'demo' ? 'border-amber-500/40 bg-amber-500/10' : 'border-newBorder bg-newBgColor'
    )}
  >
    {children}
  </div>
);

export const PrimaryButton: FC<{
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ onClick, disabled, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={clsx(
      'min-h-[44px] px-[20px] rounded-[10px] bg-btnPrimary text-white text-[15px] font-[500]',
      disabled && 'opacity-60'
    )}
  >
    {children}
  </button>
);

export const LoadingState = () => (
  <div className="flex flex-col gap-[16px]" aria-busy="true">
    <div className="h-[28px] w-[280px] rounded-[6px] bg-newBgLineColor animate-pulse" />
    <div className="h-[16px] w-[440px] max-w-full rounded-[6px] bg-newBgLineColor animate-pulse" />
    <div className="h-[180px] rounded-[18px] bg-newBgLineColor animate-pulse" />
    <div className="h-[180px] rounded-[18px] bg-newBgLineColor animate-pulse" />
  </div>
);

const SELECT_CLASS =
  'h-[34px] max-w-full rounded-[8px] border border-newBorder bg-newBgColorInner px-[10px] text-[14px]';

// A channel's name, told apart from another of the same name on the same
// platform as on every other screen (QA R08-003)
const nameOf = (c: CaptionChannel) => labelText(c.name, c.suffix);

// What a Sandbox channel is called in a list of real ones
const channelLabel = (c: CaptionChannel) => (c.platform ? nameOf(c) : labelText(c.name, c.suffix, 'test only'));

// The channels a platform's posts can go to: its own, then Sandbox ones
const channelsFor = (channels: CaptionChannel[], platform: Caption['platform']) => [
  ...channels.filter((c) => c.platform === platform),
  ...channels.filter((c) => !c.platform),
];

type ChannelPicks = Partial<Record<Caption['platform'], { id: string; choice?: string }>>;
type ReportChoice = (platform: Caption['platform'], id: string, choice?: string) => void;

const selectedChannel = (options: CaptionChannel[], picked?: { id: string }) =>
  picked ? options.find((c) => c.id === picked.id) : options[0];

// Picks from the channel's own list (its Discord channels, its Pinterest
// boards) before its posts can be approved.
const ChoiceSelect: FC<{
  channel: CaptionChannel;
  choose: { list: string; label: string };
  platform: Caption['platform'];
  checkingChannels: boolean;
  report: ReportChoice;
}> = ({ channel, choose, platform, checkingChannels, report }) => {
  const [choice, setChoice] = useState<{ id: string; name: string }>();
  const { data, error, isLoading, isValidating, mutate } = useChannelChoices(channel.id, choose.list, platform);
  const status = useRef<HTMLSpanElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const loading = checkingChannels || isLoading || isValidating;
  const options = loading || error ? undefined : data;
  // OURS (2026-12-15): remember the owner's choice during a clean refresh,
  // but never restore it after a failure, removal or rename.
  const selected = choice && options?.find(
    (option) => option.id === choice.id && option.name === choice.name
  )?.id;
  if (choice && (error || (!loading && !selected))) setChoice(undefined);

  // Only report a member of this picker's current list. Revoke it before
  // paint when either read starts, membership is lost or the picker closes.
  useLayoutEffect(() => {
    report(platform, channel.id, selected);
    return () => report(platform, channel.id);
  }, [platform, channel.id, selected, report]);

  // Keep the keyboard at this choice across a retry. Leave it alone if
  // the owner tabs elsewhere while the provider responds.
  useLayoutEffect(() => {
    if (!loading && document.activeElement === status.current) {
      (picker.current ?? retry.current)?.focus();
    }
  });

  const notice = loading ? 'Loading…'
    : !options ? `We couldn’t load the ${choose.label} list.`
    : !options.length ? `No ${choose.label} is available.`
    : !selected ? `Choose a ${choose.label} for ${nameOf(channel)}.` : '';
  return (
    <>
      <span ref={status} role="status" tabIndex={-1} className={options?.length ? 'sr-only' : 'text-textItemBlur'}>
        {notice}
      </span>
      {!loading && (!options?.length ? (
        <span className="text-textItemBlur">
          <button
            ref={retry}
            type="button"
            className="underline"
            aria-label={`Try again to load the ${choose.label} list for ${nameOf(channel)}`}
            onClick={() => {
              status.current?.focus();
              void mutate();
            }}
          >
            Try again
          </button>{' '}
          or reconnect {nameOf(channel)} from{' '}
          <Link href="/launches" className="underline">
            your calendar
          </Link>
          .
        </span>
      ) : (
        <select
          ref={picker}
          aria-label={`${nameOf(channel)}: ${choose.label}`}
          value={selected || ''}
          onChange={(e) => setChoice(options.find((option) => option.id === e.target.value))}
          className={SELECT_CLASS}
        >
          <option value="">Choose a {choose.label}</option>
          {options.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      ))}
    </>
  );
};

// OURS_REAL_CHANNEL_POSTS: where each platform's posts go, one choice per
// platform in the week.
const RealChannelBar: FC<{
  platforms: Caption['platform'][];
  channels: CaptionChannel[];
  picked: ChannelPicks;
  pick: (platform: Caption['platform'], channelId: string) => void;
  checkingChannels: boolean;
  report: ReportChoice;
}> = ({ platforms, channels, picked, pick, checkingChannels, report }) => (
  <Notice testId="captions-channel-note">
    <div className="flex flex-col gap-[10px]">
      <span className="font-[600]">Where posts go</span>
      {platforms.map((platform) => {
        const options = channelsFor(channels, platform);
        const channel = selectedChannel(options, picked[platform]);
        return (
          <div
            key={platform}
            className="flex flex-wrap items-center gap-[10px]"
            data-testid={`captions-destination-${platform}`}
          >
            <span className="w-[180px] mobile:w-full">{PLATFORMS[platform].label}</span>
            {options.length ? (
              <select
                aria-label={`${PLATFORMS[platform].label} posts go to`}
                value={channel?.id || ''}
                onChange={(e) => pick(platform, e.target.value)}
                className={SELECT_CLASS}
              >
                {!channel && <option value="">Choose a channel</option>}
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {channelLabel(c)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-textItemBlur">
                Connect {aPlatform(platform)} channel from{' '}
                <Link href="/launches" className="underline">
                  your calendar
                </Link>{' '}
                to schedule these posts.
              </span>
            )}
            {options.length > 0 && !options.some((c) => c.platform) && (
              <span className="text-textItemBlur">
                Test only until you connect {aPlatform(platform)} channel.
              </span>
            )}
            {channel?.choose && (
              <ChoiceSelect
                key={JSON.stringify([channel.id, channel.name, channel.choose.list])}
                channel={channel}
                choose={channel.choose}
                platform={platform}
                checkingChannels={checkingChannels}
                report={report}
              />
            )}
          </div>
        );
      })}
      <span className="text-textItemBlur">
        Posts you approve on your own accounts are published for real at the times shown.
      </span>
    </div>
  </Notice>
);

const manualSummary = (total: number, waiting: number, approvedCount: number) => {
  if (!total) return 'No drafts saved for this week.';
  if (waiting === total) return `${total} ${total === 1 ? 'draft' : 'drafts'} saved for this week.`;
  if (waiting > 0) return `${waiting} of ${total} posts ${waiting === 1 ? 'is a saved draft' : 'are saved drafts'}.`;
  if (approvedCount === total) return total === 1 ? '1 post is approved.' : `All ${total} posts are approved.`;
  if (approvedCount > 0) return `${approvedCount} of ${total} posts ${approvedCount === 1 ? 'is' : 'are'} approved.`;
  return total === 1 ? '1 draft is rejected.' : `All ${total} drafts are rejected.`;
};

const ManualNote: FC<{ waiting: number; approvedCount: number; canConnect: boolean }> = ({
  waiting, approvedCount, canConnect,
}) => {
  const calendar = <Link href="/launches" prefetch={false} className="underline">your calendar</Link>;
  return (
    <p className="text-[14px] leading-[1.5]" data-testid="captions-channel-note">
      {waiting > 0
        ? <>Choose <strong>Copy text</strong> and paste into your social app. Copying doesn’t schedule or publish anything.</>
        : approvedCount > 0
          ? <>Open {calendar} to view your approved {approvedCount === 1 ? 'post' : 'posts'}.</>
          : <>Choose <strong>Bring back</strong> on a rejected draft to edit or copy it.</>}
      {waiting > 0 && canConnect && <> To schedule posts here, connect a channel in {calendar}.</>}
    </p>
  );
};

const SandboxChannelBar: FC<{
  channels: CaptionChannel[];
  channelId: string | null;
  setChannelId: (id: string) => void;
}> = ({ channels, channelId, setChannelId }) => {
  return (
    <Notice testId="captions-channel-note">
      <label className="flex flex-wrap items-center gap-[10px]">
        <span>Approved posts are scheduled on</span>
        <select
          value={channelId || ''}
          onChange={(e) => setChannelId(e.target.value)}
          className={SELECT_CLASS}
        >
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              {nameOf(c)}
            </option>
          ))}
        </select>
        <span className="text-textItemBlur">(test only, never published)</span>
      </label>
    </Notice>
  );
};

type BatchResult = {
  ok: number;
  failed: { caption: Caption; reason: string }[];
  unconfirmed?: Caption;
  stopped?: boolean;
  // QA R11-003: a post changed after this page showed it, so nothing more
  // was approved
  changed?: boolean;
  // a refusal other than of that one post, so nothing more was tried
  halted?: boolean;
  // QA R14-002, R15-004: the owner started changing a post (typing, or a
  // save on its way), so nothing more was approved
  interrupted?: boolean;
  limitReached?: { reason: string; remaining: number };
  // review P1: the posts sent for approval, apart from those the server
  // said it didn't approve. They show as waiting until the posts reload.
  sent: string[];
};

type BatchProgress = { current: number; total: number; sent: string[] };
type Batch = {
  result: BatchResult | null;
  progress: BatchProgress | null;
  busy: boolean;
  // the posts couldn't be reloaded after the result, and are still on screen
  reloadFailed: boolean;
  // review P1: posts "Approve all" has sent, which can't be changed until
  // the posts have reloaded (each is approved, or may be)
  sent: string[];
  report: (value: BatchProgress | BatchResult) => void;
  // review P1: reads the posts again after a failed reload
  retry: () => void;
};

// An unsuccessful read hides the list, but an approval already sent may still
// finish. Keep its progress and reply on this page, only for this visit to the
// week. An older callback cannot replace a new business's receipt.
export const useBatch = (
  org: string | undefined,
  weekId: string | undefined,
  checking: boolean,
  refresh?: () => Promise<unknown>,
  // review P1: the read the posts on screen came from, and the number the
  // next read will get (useCaptionWeek). Posts read after the reload began
  // (by it, a retry, or after a change to one post) show what was sent as it
  // is, so it can be changed again. Posts read earlier can't.
  loaded = 0,
  nextRead?: () => number
): Batch => {
  const [receipt, setReceipt] = useState<{
    scope: { org?: string; weekId?: string };
    value?: BatchProgress | BatchResult;
  }>({ scope: { org, weekId } });
  const { scope, value } = receipt;
  if (scope.org !== org || scope.weekId !== weekId) setReceipt({ scope: { org, weekId } });
  const result = value && 'ok' in value ? value : null;
  const progress = value && 'current' in value ? value : null;
  // A retry can remount the list before the last approval settles. Refresh
  // from this page once per result, even if the original list has gone away.
  // On the error screen the owner's next retry will read the saved week.
  const handled = useRef<BatchResult | null>(null);
  // review P1 #2: a reload that keeps the posts on screen (while an owner's
  // words are open) isn't SWR's own check, so its state is kept here
  // `need`: the number of the first read this reload makes, taken before it
  // starts. Once the reload has settled, the posts on screen must come from
  // that read or a later one, whatever became of the reload itself.
  const [reload, setReload] = useState<{ result: BatchResult; settled: boolean; need: number } | null>(null);
  const start = useCallback((result: BatchResult) => {
    if (!refresh) return;
    const attempt = { result, settled: false, need: nextRead ? nextRead() : 0 };
    const settle = () => setReload((latest) => (latest === attempt ? { ...attempt, settled: true } : latest));
    setReload(attempt);
    Promise.resolve(refresh()).then(settle, settle);
  }, [refresh, nextRead]);
  useLayoutEffect(() => {
    if (handled.current === result) return;
    handled.current = result;
    if (result) start(result);
  }, [result, start]);
  const reloading = !!result && reload?.result === result && !reload.settled;
  const busy = !!progress || (!!result && (checking || reloading));
  const reloadFailed = !!result && reload?.result === result && reload.settled && loaded < reload.need;
  return {
    result,
    progress,
    busy,
    reloadFailed,
    sent: progress ? progress.sent : result && (busy || reloadFailed) ? result.sent : [],
    report: (next) => setReceipt((latest) => latest.scope === scope ? { scope, value: next } : latest),
    retry: () => { if (result && reloadFailed) start(result); },
  };
};

export const BatchProgressNotice: FC<{ progress: BatchProgress }> = ({ progress }) => (
  <span className="text-[14px]" data-testid="captions-approve-all-progress">
    Approving {progress.current} of {progress.total}…
  </span>
);

// captions: the week's posts as they are now, when they could be loaded.
// typed: posts holding words the owner typed (an edit, or a rewrite note).
export const BatchNotice: FC<{
  result: BatchResult;
  captions?: Caption[];
  typed?: number;
  reloadFailed?: boolean;
  onRetry?: () => void;
  dayFormat?: string;
}> = ({ result, captions, typed = 0, reloadFailed = false, onRetry, dayFormat = 'dddd' }) => {
  const t = useT();
  const { limitReached } = result;
  // QA R14-001: a post approved since (one by one, or in another tab) is no
  // longer one we couldn't schedule
  const failed = captions
    ? result.failed.filter(({ caption }) =>
        captions.some((c) => c.id === caption.id && c.status === 'PENDING_APPROVAL'))
    : result.failed;
  // a month's posts that wait for the owner's paid plan
  const ahead = (captions || []).filter((c) => c.approvedAhead && result.sent.includes(c.id)).length;
  // posts of one channel refused for the same reason share a line
  const failedTogether = failed.reduce((all, { caption, reason }) => {
    const day = newDayjs(caption.scheduledFor).format(dayFormat);
    const same = all.find((x) => x.reason === reason && x.platform === caption.platform);
    if (same) same.days.push(day);
    else all.push({ platform: caption.platform, reason, days: [day] });
    return all;
  }, [] as { platform: Caption['platform']; reason: string; days: string[] }[]);
  return (
    <div className="text-[14px] leading-[1.6]" data-testid="captions-approve-all-result">
      {result.ok > 0 && (
        <p>
          {ahead > 0 ? 'Approved' : 'Approved and scheduled'} {result.ok} {result.ok === 1 ? 'post' : 'posts'}.
          {ahead > 0 && ` ${ahead === result.ok ? (ahead === 1 ? 'It goes' : 'They go') : `${ahead} of them ${ahead === 1 ? 'goes' : 'go'}`} on your calendar once your paid plan has started.`}
        </p>
      )}
      {result.changed && (
        <p data-testid="captions-approve-all-changed">
          {t('ours_captions_changed_since_seen', CHANGED_SINCE_SEEN_ALL)}
        </p>
      )}
      {result.stopped && (
        <p>The posts or channels changed, so we stopped. Review the remaining drafts before approving them.</p>
      )}
      {result.interrupted && (
        <p data-testid="captions-approve-all-stopped-unsaved">
          {/* review P1 #1: only while typed words are still open */}
          {typed > 0
            ? t(
                'ours_captions_approve_all_stopped_unsaved',
                'We stopped because a post has words you’ve typed and not saved yet. Finish or cancel them, then approve the rest.'
              )
            : t(
                'ours_captions_approve_all_stopped_changed',
                'We stopped because you changed a post while approving. Check it, then approve the rest when you’re ready.'
              )}
        </p>
      )}
      {reloadFailed && (
        <p data-testid="captions-approve-all-reload-failed">
          {/* review P1: the posts sent stay locked until a read succeeds */}
          {t(
            'ours_captions_approve_all_reload_failed',
            'We couldn’t load your posts just now, so some may not show what was approved. Those stay locked until your posts load.'
          )}
          {typed > 0 &&
            ` ${t('ours_captions_approve_all_reload_failed_typed', 'Your unsaved words are still here.')}`}{' '}
          {onRetry && (
            <button type="button" className="underline" data-testid="captions-approve-all-retry" onClick={onRetry}>
              {t('ours_captions_approve_all_retry', 'Try again')}
            </button>
          )}
        </p>
      )}
      {result.unconfirmed && (
        <p>
          We couldn’t confirm whether the {PLATFORMS[result.unconfirmed.platform].label} post for{' '}
          {newDayjs(result.unconfirmed.scheduledFor).format(dayFormat)} was scheduled. We stopped here.
          Check <Link href="/launches" prefetch={false} className="underline">your calendar</Link> before trying again.
        </p>
      )}
      {limitReached && (
        <span data-testid="captions-approve-all-limit">
          <PlanMessage text={limitReached.reason} />
          {` ${limitReached.remaining} ${limitReached.remaining === 1 ? 'post is' : 'posts are'} still waiting for you.`}
        </span>
      )}
      {failed.length > 0 && (
        <>
          <p>We couldn’t schedule {failed.length === 1 ? 'this post' : 'these posts'}.</p>
          <ul className="list-disc pl-[20px]" data-testid="captions-approve-all-failed">
            {failedTogether.map(({ platform, reason, days }) => (
              <li key={`${platform}:${reason}`}>
                {listOf(days)} {PLATFORMS[platform].label}: <PlanMessage text={reason} />
              </li>
            ))}
          </ul>
          {result.halted && (
            <p data-testid="captions-approve-all-halted">
              {t('ours_captions_approve_all_halted', 'We stopped there, so the posts after it are still waiting for you.')}
            </p>
          )}
        </>
      )}
    </div>
  );
};

// Approving everything at once goes through the same approve call, one post
// at a time, so each one is checked (and counted) exactly like a single click.
// Posts with nowhere to go yet (no channel for their platform, or a Discord
// channel or Pinterest board still to pick) are left waiting.
export const ApproveAll: FC<{
  waiting: Caption[];
  // the week's posts as they are now
  captions: Caption[];
  destinationFor: (caption: Caption) => Destination | null;
  batch: Batch;
  // the brand kit the previews are drawn with
  brandVersion?: string | null;
  // QA R14-002, review P1: posts holding words the owner typed (an edit, or
  // a rewrite note)
  typed?: number;
  // QA R15-004: changes to posts (or the brand kit) still on their way
  saving?: number;
  // what the button says, and how a post's day is written (one weekday comes
  // round four times in a hands-off month)
  label?: (count: number) => string;
  dayFormat?: string;
  // what else the owner should know before they say yes to these
  note?: (going: Caption[]) => string;
}> = ({
  waiting: allWaiting, captions, destinationFor, batch, brandVersion = null, typed = 0, saving = 0,
  label = (count) => `Approve all ${count} waiting`, dayFormat, note,
}) => {
  const fetch = useFetch();
  const t = useT();
  const [confirming, setConfirming] = useState<string | null>(null);
  const waiting = allWaiting.flatMap((caption) => {
    const to = destinationFor(caption);
    return to && (!to.chooseLabel || to.choice) ? [{ caption, to }] : [];
  });
  const leftOut = allWaiting.length - waiting.length;
  // Each confirmation belongs to these exact posts and destinations. A new
  // render with the same values is fine. Losing and regaining a channel is not.
  // QA R11-003: nor is a new brand kit, which changes the pictures at once,
  // before the posts' versions reload.
  const plan = JSON.stringify([brandVersion, waiting.map(({ caption, to }) => [
    caption.id, caption.version, caption.text, caption.scheduledFor, caption.platform, caption.notInProfile, to,
    // the picture too: a different graphic or photo version needs a new confirmation
    caption.graphic.choice, caption.graphic.photo?.id ?? null, caption.graphic.photo?.version ?? null,
  ])]);
  // QA R14-002: typed words (an edit, or a rewrite note) would be lost, and
  // the saved wording scheduled, so the owner finishes or cancels them
  // first. QA R15-004: a change on its way gives a post a new version, so
  // approving waits for it.
  // review P1: nor while the posts it sent may show as waiting (a failed
  // reload), so none is sent twice
  const held = typed > 0 || saving > 0 || batch.reloadFailed;
  if (confirming !== null && (confirming !== plan || held)) setConfirming(null);
  // interrupted: the owner started changing a post since the batch began,
  // even if that change has already been saved
  const hold = useRef({ held, interrupted: false });
  useLayoutEffect(() => {
    hold.current.held = held;
    if (held) hold.current.interrupted = true;
  });
  const current = useRef<{ running: boolean } | null>(null);
  useLayoutEffect(() => {
    current.current = { running: false };
    return () => { current.current = null; };
  }, [plan]);

  const targets = waiting.map(({ to }) => to);
  const real = targets.some((d) => d.real);
  const names = Array.from(
    new Set([...targets.filter((d) => d.real), ...targets.filter((d) => !d.real)].map((d) => d.channelName))
  );
  const toCheck = waiting.filter(({ caption }) => caption.notInProfile.length > 0).length;
  const { progress } = batch;

  const run = async () => {
    const confirmed = current.current;
    if (!confirmed || confirmed.running || batch.busy || confirming !== plan || hold.current.held) return;
    confirmed.running = true;
    hold.current.interrupted = false;
    setConfirming(null);
    const result: BatchResult = { ok: 0, failed: [], sent: [] };
    for (const [i, { caption, to }] of waiting.entries()) {
      // the owner started changing a post (an edit, or another change) while
      // the batch ran: said first, as it can also change the posts
      if (hold.current.interrupted) {
        result.interrupted = true;
        break;
      }
      if (current.current !== confirmed) {
        result.stopped = true;
        break;
      }
      result.sent.push(caption.id);
      batch.report({ current: i + 1, total: waiting.length, sent: [...result.sent] });
      // QA R11-003: the version the owner confirmed, and the posts still to
      // come as they saw them. If any has changed since, nothing is approved.
      const res = await fetch(`/ours/captions/${caption.id}/approve`, {
        method: 'POST',
        // the photo version shown too, so a changed photo is never posted unseen
        body: JSON.stringify({
          integrationId: to.channelId,
          choice: to.choice,
          version: caption.version,
          batch: waiting.slice(i + 1).map((next) => ({
            id: next.caption.id,
            version: next.caption.version,
            // a touch-up changes the photo, not the post, so its version goes too
            photoVersion: next.caption.graphic.photo?.version ?? null,
          })),
          photoVersion: caption.graphic.photo?.version,
        }),
      }).catch(() => null);
      // The server may already have scheduled this post. Stop without retrying.
      if (!res || res.status === 408 || res.status >= 500) {
        result.unconfirmed = caption;
        break;
      }
      if (res.ok) {
        result.ok++;
        continue;
      }
      // refused: this post was not approved
      result.sent.pop();
      if (await isChangedSinceSeen(res)) {
        // the result reloads the week, with the changed post still waiting
        result.changed = true;
        break;
      } else {
        const reason = (await readError(res)) || 'We couldn’t schedule it.';
        if (res.status === 403) {
          result.limitReached = { reason, remaining: waiting.length - result.ok };
          break;
        }
        result.failed.push({ caption, reason });
        // Only a refusal of this one post (400) lets the rest go on. Anything
        // else (a post gone, a clash, the session) stops the batch.
        if (res.status !== 400) {
          // only when there are posts after it still waiting
          result.halted = i < waiting.length - 1;
          break;
        }
      }
    }
    confirmed.running = false;
    batch.report(result);
  };

  if (!waiting.length && !progress && !batch.result) return null;

  return (
    <div className="flex flex-col gap-[10px]">
      {!batch.busy && waiting.length > 0 && (confirming ? (
        <div className="flex flex-wrap items-center gap-[10px]" data-testid="captions-approve-all-confirm">
          <span className="text-[14px]">
            Schedule {waiting.length} {waiting.length === 1 ? 'post' : 'posts'} on {listOf(names)}?
            {real && ' Posts on your own accounts will be published for real at the times shown.'}
            {note && ` ${note(waiting.map(({ caption }) => caption))}`}
            {toCheck > 0 &&
              ` ${toCheck} ${toCheck === 1 ? 'has' : 'have'} details marked “Check before approving”.`}
            {leftOut > 0 &&
              ` ${leftOut} ${leftOut === 1 ? 'post has' : 'posts have'} nowhere to go yet and will keep waiting.`}
          </span>
          <PrimarySmallButton testId="captions-approve-all-yes" onClick={run}>
            Yes, approve {waiting.length === 1 ? 'it' : 'all'}
          </PrimarySmallButton>
          <SecondaryButton onClick={() => setConfirming(null)}>Cancel</SecondaryButton>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-[10px]">
          <PrimarySmallButton
            testId="captions-approve-all"
            disabled={held}
            onClick={() => { if (!hold.current.held) setConfirming(plan); }}
          >
            {saving > 0 && typed === 0
              ? t('ours_captions_approve_all_saving', 'Saving…')
              : label(waiting.length)}
          </PrimarySmallButton>
          {typed > 0 && (
            <span className="text-[14px]" data-testid="captions-approve-all-unsaved">
              {typed === 1
                ? t(
                    'ours_captions_approve_all_unsaved_one',
                    'A post has words you’ve typed and not saved yet. Finish or cancel them before approving all.'
                  )
                : t(
                    'ours_captions_approve_all_unsaved_many',
                    'Some posts have words you’ve typed and not saved yet. Finish or cancel them before approving all.'
                  )}
            </span>
          )}
        </div>
      ))}
      <div role="status" className={!progress && !batch.result ? 'sr-only' : undefined}>
        {progress && <BatchProgressNotice progress={progress} />}
        {batch.result && (
          <BatchNotice
            result={batch.result}
            captions={captions}
            typed={typed}
            reloadFailed={batch.reloadFailed}
            onRetry={batch.retry}
            dayFormat={dayFormat}
          />
        )}
      </div>
    </div>
  );
};

// Story Mode week progress: one segment per post, filled as each is approved.
// Rejected posts drop out of the count.
const WeekProgress: FC<{ week: CaptionWeek; manualOnly?: boolean }> = ({ week, manualOnly = false }) => {
  const kept = week.captions.filter((c) => c.status !== 'REJECTED');
  const approved = kept.filter((c) => c.status === 'APPROVED').length;
  if (!kept.length || (manualOnly && approved < kept.length)) return null;
  return (
    <div className="flex flex-col gap-[8px]" data-testid="captions-progress">
      <div className="flex gap-[4px]" aria-hidden="true">
        {kept.map((c) => (
          <span
            key={c.id}
            className={clsx(
              'h-[6px] flex-1 rounded-full transition-colors duration-300',
              c.status === 'APPROVED' ? 'bg-btnPrimary' : 'bg-newBgLineColor'
            )}
          />
        ))}
      </div>
      <span className="text-[14px] font-[600]">
        {approved === kept.length
          ? `${kept.length === 1 ? '1 post' : `All ${kept.length} posts`} approved. That’s your week.`
          : `${approved} of ${kept.length} approved`}
      </span>
    </div>
  );
};

const ReviewBar: FC<{
  week: CaptionWeek;
  filter: Filter;
  setFilter: (f: Filter) => void;
  destinationFor: (caption: Caption) => Destination | null;
  manualOnly: boolean;
  batch: Batch;
  brandVersion: string | null;
  typed: number;
  saving: number;
}> = ({ week, filter, setFilter, destinationFor, manualOnly, batch, brandVersion, typed, saving }) => {
  if (!week.captions.length) {
    return <ApproveAll batch={batch} waiting={[]} captions={[]} destinationFor={destinationFor} />;
  }
  const count = (status: Filter) =>
    status === 'all' ? week.captions.length : week.captions.filter((c) => c.status === status).length;
  const filters = FILTERS.filter((f) => f.key !== 'APPROVED' || !manualOnly || count('APPROVED') > 0).map((f) =>
    manualOnly && f.key === 'PENDING_APPROVAL' ? { ...f, label: 'Saved drafts' } : f
  );
  const waiting = week.captions.filter(
    // a post whose time has passed can't be scheduled any more
    (c) => c.status === 'PENDING_APPROVAL' && new Date(c.scheduledFor).getTime() > Date.now() + week.minLeadMs
  );
  return (
    <div
      className={clsx(
        'flex flex-col gap-[14px]',
        !manualOnly && 'rounded-[18px] border border-newBorder bg-newBgColor p-[16px]'
      )}
      data-testid="captions-review-bar"
    >
      <WeekProgress week={week} manualOnly={manualOnly} />
      <div role="tablist" aria-label="Show posts" className="flex flex-wrap gap-[8px]">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            data-testid={`captions-filter-${f.key}`}
            onClick={() => setFilter(f.key)}
            className={clsx(
              'min-h-[36px] px-[14px] mobile:px-[10px] rounded-[10px] border text-[14px]',
              filter === f.key
                ? 'border-btnPrimary bg-btnPrimary text-white'
                : 'border-newBorder hover:bg-newBgColorInner'
            )}
          >
            {f.label} <span className={clsx(filter === f.key ? 'opacity-80' : 'text-textItemBlur')}>{count(f.key)}</span>
          </button>
        ))}
      </div>
      {/* A channel refresh can remove every destination while a batch is running.
          Keep its result visible. ApproveAll hides the action if none are ready. */}
      <ApproveAll
        batch={batch}
        waiting={waiting}
        captions={week.captions}
        destinationFor={destinationFor}
        brandVersion={brandVersion}
        typed={typed}
        saving={saving}
      />
    </div>
  );
};

// What the weekly posts and a hands-off month have in common while the owner
// goes through them: where each post goes, and what its card is doing.
export const useReview = ({ captions, availability, batch, typedOpen }: {
  captions: Caption[];
  availability: ReturnType<typeof useCaptionChannels>;
  batch: Batch;
  // review P1 #2: how many posts hold words the owner typed, for the page's
  // reloads to keep them on screen
  typedOpen: { current: number };
}) => {
  const latestCopy = useRef<CaptionCopy | null>(null);
  // An old list can still be cached after a failed refresh.
  const channels = availability.error ? undefined : availability.data;
  const { data: brandKit, error: brandKitError } = useBrandKit();
  // previews wait for the brand kit, so each is fetched once, not again when
  // the kit arrives; without a kit they use the default look
  const brandVersion = brandKit
    ? `${brandKit.colour}-${brandKit.updatedAt}`
    : brandKitError
      ? 'default'
      : null;
  // Sandbox only (as before real channels): one channel for every post
  const [selectedSandbox, setSelectedSandbox] = useState<string | null>(null);
  const sandbox = channels?.channels.find((c) => c.id === selectedSandbox) ?? channels?.channels[0];
  // OURS_REAL_CHANNEL_POSTS: a channel per platform (its own first), and
  // what was picked from a channel's own list
  const realMode = !!channels?.realEnabled && channels.channels.length > 0;
  const manualOnly =
    !channels?.channels.length || (!channels.realEnabled && !channels.sandboxEnabled);
  const platforms = Array.from(new Set(captions.map((c) => c.platform)));
  const [picked, setPicked] = useState<ChannelPicks>({});
  // Pin even the initially displayed picker, so a reordered list or removed
  // account cannot move its posts elsewhere. Ignore a previous picker's cleanup.
  const report = useCallback<ReportChoice>((platform, id, choice) => {
    setPicked((all) => {
      const current = all[platform];
      if (current && (current.id !== id || current.choice === choice)) return all;
      return { ...all, [platform]: { id, choice } };
    });
  }, []);
  const destinationFor = (caption: Caption): Destination | null => {
    if (!channels || manualOnly) return null;
    if (!realMode) return sandbox ? { channelId: sandbox.id, channelName: nameOf(sandbox), real: false } : null;
    const selection = picked[caption.platform];
    const channel = selectedChannel(channelsFor(channels.channels, caption.platform), selection);
    if (!channel) return null;
    return {
      channelId: channel.id,
      channelName: channelLabel(channel),
      real: !!channel.platform,
      chooseLabel: channel.choose?.label,
      choice: channel.choose && !availability.isValidating ? selection?.choice : undefined,
    };
  };
  // QA R14-002, R15-001, R15-004: what each card is doing, by post
  const [activity, setActivity] = useState<Record<string, CardActivity>>({});
  const reportActivity = useCallback((id: string, next: CardActivity | null) => {
    setActivity((all) => {
      const current = all[id];
      if (!next) {
        if (!current) return all;
        const rest = { ...all };
        delete rest[id];
        return rest;
      }
      if (current && current.saving === next.saving && current.typed === next.typed) {
        return all;
      }
      return { ...all, [id]: next };
    });
  }, []);
  const active = Object.entries(activity);
  // QA R15-004: the brand kit gives every post with a graphic a new version
  const [kitSaving, setKitSaving] = useState(false);
  const saving = active.filter(([, a]) => a.saving).length + (kitSaving ? 1 : 0);
  const typed = active.filter(([, a]) => a.typed).length;
  useLayoutEffect(() => {
    typedOpen.current = typed;
  });
  // review P1 #3: the reload after "Approve all" swaps the posts for an
  // error if it fails while no words are typed, so none can be started
  // meanwhile (posts with words already typed reload without that risk)
  const batchReloading = batch.busy && !batch.progress;
  useLayoutEffect(() => () => { typedOpen.current = 0; }, [typedOpen]);

  return {
    channels, sandbox, setSelectedSandbox, realMode, manualOnly, platforms, picked, setPicked, report,
    checkingChannels: availability.isValidating,
    destinationFor, brandVersion, activity, reportActivity, saving, typed, setKitSaving,
    // QA R15-004: the kit changes every post's version, so it waits for
    // approvals and changes to posts on their way
    kitLocked: batch.busy || batch.reloadFailed || active.some(([, a]) => a.saving),
    cardProps: (c: Caption) => ({
      caption: c,
      destination: destinationFor(c),
      canConnect: realMode && !channelsFor(channels?.channels || [], c.platform).length,
      manualOnly,
      approvingAll: batch.busy,
      locked: batch.sent.includes(c.id) || (batchReloading && !activity[c.id]?.typed),
      held: kitSaving,
      brandVersion,
      latestCopy,
      onActivity: reportActivity,
    }),
  };
};

export const WherePostsGo: FC<{ review: ReturnType<typeof useReview>; waiting: number; approvedCount: number }> = ({
  review, waiting, approvedCount,
}) => {
  const { channels, realMode, manualOnly } = review;
  if (realMode && channels) {
    return (
      <RealChannelBar
        platforms={review.platforms}
        channels={channels.channels}
        picked={review.picked}
        pick={(platform, id) => review.setPicked((all) => ({ ...all, [platform]: { id } }))}
        checkingChannels={review.checkingChannels}
        report={review.report}
      />
    );
  }
  return channels && !manualOnly ? (
    <SandboxChannelBar channels={channels.channels} channelId={review.sandbox?.id ?? null} setChannelId={review.setSelectedSandbox} />
  ) : (
    <ManualNote waiting={waiting} approvedCount={approvedCount} canConnect={!!channels?.realEnabled} />
  );
};

const WeekList: FC<{
  week: CaptionWeek;
  availability: ReturnType<typeof useCaptionChannels>;
  batch: Batch;
  // a change on one post (QA R13-001), or the brand kit (review P1 #3):
  // never swaps the posts for an error, so no typed words are lost
  onCardChanged: () => Promise<unknown>;
  typedOpen: { current: number };
  // OURS (2026-12-23): the plan covers weekly posts, so also new versions
  covered: boolean;
}> = ({ week, availability, batch, onCardChanged, typedOpen, covered }) => {
  const review = useReview({ captions: week.captions, availability, batch, typedOpen });
  const { channels, manualOnly, destinationFor, brandVersion, activity, saving, typed } = review;
  const [filter, setFilter] = useState<Filter>('all');
  const days = week.captions.reduce((all, c) => {
    const key = newDayjs(c.scheduledFor).format('YYYY-MM-DD');
    (all[key] = all[key] || []).push(c);
    return all;
  }, {} as Record<string, Caption[]>);
  const waiting = week.captions.filter((c) => c.status === 'PENDING_APPROVAL').length;
  const hasDrafts = week.captions.length > 0;
  const daysCovered = Object.keys(days).length;
  const approvedCount = week.captions.filter((c) => c.status === 'APPROVED').length;
  const activeFilter: Filter = filter === 'APPROVED' && manualOnly && !approvedCount ? 'all' : filter;
  // QA R15-001: a post with words the owner typed, or a change on its way,
  // stays on screen whatever the filter, so nothing is lost or left unchecked
  const shown = Object.entries(days)
    .map(([day, captions]) => [day, captions.filter((c) => {
      if (activeFilter === 'all' || c.status === activeFilter) return true;
      const busy = activity[c.id];
      return !!busy && (busy.typed || busy.saving);
    })] as const)
    .filter(([, captions]) => captions.length);

  return (
    <>
      <p className="text-[15px] leading-[1.6] text-textItemBlur" data-testid="captions-summary">
        {!week.captions.length || manualOnly ? (
          manualSummary(week.captions.length, waiting, approvedCount)
        ) : (
          <>
            {waiting
              ? `${waiting} of ${week.captions.length} posts are waiting for your approval.`
              : approvedCount === week.captions.length
              ? `All ${week.captions.length} posts are approved.`
              : `Nothing is waiting for you. ${approvedCount} of ${week.captions.length} posts are approved.`}{' '}
            {channels?.sandboxEnabled && !channels.realEnabled
              ? 'Approval here is a test. To share a draft on your own account, choose Copy text and paste it into a new post in your calendar.'
              : 'Nothing is posted until you approve it.'}
          </>
        )}
        {!manualOnly && shown.length > 0 && (
          <a href="#weekly-posts" className="ml-[6px] text-newTextColor underline">
            Jump to posts
          </a>
        )}
      </p>
      {hasDrafts && week.demo && (
        <p className="text-[14px] font-[600]" data-testid="captions-demo-notice">
          {week.captions.some((c) => c.facts.some((fact) => fact.field === 'seasonal'))
            ? 'Drafted from templates with your profile and UK dates.'
            : 'Drafted from templates with your business profile.'}
        </p>
      )}
      {hasDrafts && week.preferences && (
        <Notice tone={week.preferences.simulated ? 'demo' : 'plain'} testId="captions-learning-notice">
          {week.preferences.favour.length > 0 &&
            `We aimed for more ${listOf(week.preferences.favour.map((k) => `“${k.label}”`))} posts this week, as they did better than your others. `}
          {week.preferences.avoid.length > 0 &&
            `We aimed for fewer ${listOf(week.preferences.avoid.map((k) => `“${k.label}”`))} posts, as they did worse. `}
          {week.preferences.simulated
            ? 'These results are simulated Sandbox numbers, not real ones. '
            : ''}
          <Link href="/results" className="underline">
            See what worked
          </Link>
        </Notice>
      )}
      {week.droppedCount > 0 && (
        <Notice testId="captions-dropped-notice">
          We left out {week.droppedCount}{' '}
          {week.droppedCount === 1 ? 'post that' : 'posts that'} didn’t pass our
          checks: a detail we couldn’t find in your business profile, or a
          platform’s own limits.
        </Notice>
      )}
      {hasDrafts && daysCovered < 5 && (
        <p className="text-[14px] leading-[1.5] text-textItemBlur" data-testid="captions-short-week-notice">
          This week covers {daysCovered} of 5 weekdays. Our checks can
          reduce the total. For more ideas, add details to your{' '}
          <Link href="/business-profile" className="underline">
            business profile
          </Link>.
        </p>
      )}
      <div className="flex flex-wrap gap-[8px]">
        {hasDrafts && (
          <BrandKitPanel
            onSaved={onCardChanged}
            onBusy={review.setKitSaving}
            locked={review.kitLocked}
          />
        )}
        <UkDatesPanel />
      </div>
      {availability.error && (
        <Notice>
          We couldn’t check your channels.{' '}
          {waiting > 0 && 'You can still edit and copy drafts. '}
          <button type="button" className="underline" onClick={() => void availability.mutate()}>
            Retry channels
          </button>
        </Notice>
      )}
      {hasDrafts && <PhotosPanel onChanged={onCardChanged} />}
      {hasDrafts && <WherePostsGo review={review} waiting={waiting} approvedCount={approvedCount} />}
      <ReviewBar
        batch={batch}
        week={week}
        filter={activeFilter}
        setFilter={setFilter}
        destinationFor={destinationFor}
        manualOnly={manualOnly}
        brandVersion={brandVersion}
        typed={typed}
        saving={saving}
      />
      {week.captions.length > 0 && !shown.length && (
        <p className="text-[15px] text-textItemBlur" data-testid="captions-filter-empty">
          {activeFilter === 'REJECTED'
            ? 'You haven’t rejected any posts.'
            : activeFilter === 'APPROVED'
            ? 'You haven’t approved any posts yet.'
            : manualOnly
            ? 'There are no saved drafts to show.'
            : 'Nothing is waiting for your approval.'}
        </p>
      )}
      {shown.map(([day, captions], index) => (
        <section
          key={day}
          id={index === 0 ? 'weekly-posts' : undefined}
          tabIndex={index === 0 ? -1 : undefined}
          className="flex flex-col gap-[12px] scroll-mt-[12px]"
          data-testid="caption-day"
        >
          <div className="flex flex-col gap-[2px]">
            <h2 className="text-[18px] font-[600]">{formatDay(day)}</h2>
            {captions[0].theme && (
              <span className="text-[14px] text-textItemBlur">{captions[0].theme}</span>
            )}
          </div>
          {captions.map((c) => (
            <CaptionCard key={c.id} week={week} covered={covered} {...review.cardProps(c)} onChanged={onCardChanged} />
          ))}
        </section>
      ))}
    </>
  );
};

export const CaptionsPage: FC = () => {
  const profile = useBusinessProfile();
  const profileSwitched = profile.error instanceof BusinessSwitchedError;
  const { data, error, isLoading, isValidating, mutate, markSwitched, loadLatest, loaded, nextRead } =
    useCaptionWeek(!profileSwitched);
  const availability = useCaptionChannels(!profileSwitched && !error && data?.week?.status === 'READY');
  const channelSwitched = availability.error instanceof BusinessSwitchedError;
  const switchedBusiness = profileSwitched || error instanceof BusinessSwitchedError || channelSwitched;
  const memory = useBrandMemory();
  const fetch = useFetch();
  const { mutate: mutateWeek } = useSWRConfig();
  // review P1 #2: how many posts hold words the owner typed (WeekList says)
  const typedOpen = useRef(0);
  // QA R11-003: a post's version includes the brand kit its graphic is drawn
  // with, so the kit (its panel and the previews) reloads with the week.
  // This is the reload after "Approve all". While an owner's typed words are
  // open, a failed read rejects and leaves the posts on screen (as after a
  // change on one post), so they're kept; no new words can be started while
  // it runs (WeekList).
  // Words on a photo are drawn with the brand kit, so the photos reload too:
  // once the posts are read, as a photo that changed reads them again.
  const reloadWeek = useCallback(async () => {
    void mutateWeek(BRAND_KIT_KEY);
    try {
      return await (typedOpen.current > 0 ? loadLatest() : mutate());
    } finally {
      void mutateWeek(PHOTOS_KEY);
    }
  }, [mutate, mutateWeek, loadLatest]);
  // QA R13-001: after a change on one post, the brand kit or a photo. A failed read rejects and keeps
  // the posts on screen, so the card can say what happened and an editor
  // keeps the owner's words.
  const reloadForCard = useCallback(async () => {
    void mutateWeek(BRAND_KIT_KEY);
    try {
      return await loadLatest();
    } finally {
      void mutateWeek(PHOTOS_KEY);
    }
  }, [loadLatest, mutateWeek]);
  // one start at a time, even from a quick double click
  const writing = useRef(false);
  // the business a start, or its error, is for: neither shows on another
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<
    { org: string; text: string } | { org: string; unconfirmedFor: string; previousId?: string } | null
  >(null);
  const viewedOrg = data?.organizationId;
  // OURS (2026-12-23): Standard covers scheduling the owner's own posts, so
  // nothing here offers to write any. Drafts written before still show.
  // Waits for the answer first, so that nothing is offered and then taken away;
  // a failed read hides nothing.
  const { data: features, error: featuresError } = usePlanFeatures(viewedOrg);
  const covered = features?.weeklyPosts !== false;
  const planPending = !!viewedOrg && !features && !featuresError;
  // The week may recover before the profile. Only a change of business or
  // a failed week read with no retry in flight should prevent this check.
  const canRefreshWeek = !switchedBusiness && (isValidating || !error);
  const batch = useBatch(
    viewedOrg,
    switchedBusiness ? undefined : data?.week?.id,
    isValidating,
    canRefreshWeek ? reloadWeek : undefined,
    loaded,
    nextRead
  );
  // Use the week's existing switch guard so a reconnect cannot dismiss the
  // reload request or fetch more data under the previous business's key.
  useEffect(() => {
    if (channelSwitched && viewedOrg) markSwitched(viewedOrg);
  }, [channelSwitched, viewedOrg, markSwitched]);

  // Starts next week for the business this page shows, and says which one:
  // the server starts nothing if the session has moved to another business.
  // The answer is kept under that business only, and only if it is that
  // business's week, however late it arrives.
  const write = async () => {
    const shown = viewedOrg;
    if (writing.current || !shown || !data) return;
    writing.current = true;
    setStarting(shown);
    setStartError(null);
    const failed = (text: string) => setStartError({ org: shown, text });
    const unconfirmed = () => {
      setStartError({ org: shown, unconfirmedFor: data.nextWeekStart, previousId: data.week?.id });
      void mutateWeek(captionWeekKey(shown));
    };
    try {
      let res: Response;
      try {
        res = await fetch('/ours/captions/write', {
          method: 'POST',
          body: JSON.stringify({ organizationId: shown }),
        });
      } catch {
        unconfirmed();
        return;
      }
      if (!res.ok) {
        if (await isBusinessSwitchedRefusal(res)) {
          markSwitched(shown);
          return;
        }
        failed((await readError(res)) || 'We couldn’t start writing your posts. Please try again.');
        return;
      }
      const body = await res.json().catch((): null => null);
      if (!isCaptionWeekResponse(body)) {
        unconfirmed();
        return;
      }
      if (body.organizationId !== shown) {
        markSwitched(shown);
        return;
      }
      mutateWeek(captionWeekKey(shown), body, { revalidate: false });
    } finally {
      writing.current = false;
      setStarting(null);
    }
  };

  if (switchedBusiness) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your posts</h1>
        <div
          role="alert"
          className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[24px]"
          data-testid="captions-switched-business"
        >
          <div className="text-[16px] font-[600]">
            You switched to another business in another tab or window.
          </div>
          <p className="text-[15px] leading-[1.6] text-textItemBlur">
            Reload this page before making any changes, so everything goes onto
            the right business.
          </p>
          <button
            type="button"
            onClick={() => profileNavigation.reload()}
            className="self-start h-[44px] px-[20px] rounded-[10px] bg-btnPrimary text-white text-[15px] font-[500]"
          >
            Reload this page
          </button>
        </div>
      </Shell>
    );
  }

  if (isLoading || profile.isLoading || planPending) {
    return (
      <Shell>
        <LoadingState />
      </Shell>
    );
  }

  if (error || profile.error || !data) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your posts</h1>
        <div role="alert" className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[24px]">
          {batch.progress && <BatchProgressNotice progress={batch.progress} />}
          {batch.result && <BatchNotice result={batch.result} />}
          <div className="text-[15px]">We couldn’t load your posts just now.</div>
          <button
            type="button"
            onClick={() => {
              mutate();
              profile.mutate();
            }}
            className="self-start h-[38px] px-[18px] rounded-[10px] bg-btnPrimary text-white text-[14px]"
          >
            Try again
          </button>
        </div>
      </Shell>
    );
  }

  const { week, nextWeekStart } = data;

  if (!covered && (!week || week.status === 'FAILED')) {
    return (
      <Shell>
        <div className="flex flex-col gap-[10px]" data-testid="captions-not-covered">
          <h1 className="k-display text-[28px] leading-[1.15]">Weekly posts</h1>
          <p className="text-[16px] leading-[1.6] text-textItemBlur">
            Your plan covers scheduling your own posts, so we don’t write any
            for you. You can write and schedule them in Calendar.
          </p>
        </div>
        <Link
          href="/launches"
          className="self-start h-[44px] px-[20px] rounded-[10px] bg-btnPrimary text-white text-[15px] font-[500] flex items-center"
        >
          Open Calendar
        </Link>
      </Shell>
    );
  }

  if (profile.data?.profile?.status !== 'READY' && !week) {
    return (
      <Shell>
        <div className="flex flex-col gap-[10px]">
          <h1 className="k-display text-[28px] leading-[1.15]">Weekly posts</h1>
          <p className="text-[16px] leading-[1.6] text-textItemBlur">
            You can write your own post in Calendar without a business profile.
            Set one up only if you’d like help drafting weekly posts. You can
            also use UK dates for ideas.
          </p>
        </div>
        <Link
          href="/launches"
          className="self-start h-[44px] px-[20px] rounded-[10px] bg-btnPrimary text-white text-[15px] font-[500] flex items-center"
        >
          Open Calendar
        </Link>
        <Link
          href="/business-profile"
          className="self-start text-[15px] underline"
          data-testid="captions-profile-link"
        >
          Set up your business profile
        </Link>
      </Shell>
    );
  }

  const canWrite =
    covered &&
    week?.status !== 'WRITING' &&
    !(week?.status === 'READY' && week.weekStart === nextWeekStart);
  const showStartError = startError && startError.org === viewedOrg && (
    'text' in startError ||
    (canWrite && startError.unconfirmedFor === nextWeekStart &&
      (week?.status !== 'FAILED' || week.id === startError.previousId))
  );
  // OURS (2026-12-15): keep the date together unless it exceeds a whole
  // line at larger text sizes. Allow a break before the year in that case.
  const start = week?.status === 'READY' ? newDayjs(week.weekStart) : null;

  return (
    <Shell>
      <div className="flex items-start justify-between gap-[16px] mobile:flex-col">
        <div className="flex flex-col gap-[8px]">
          <h1 className="k-display text-[28px] mobile:text-[21px] leading-[1.15]" data-testid="captions-heading">
            Your posts{start && (
              <>
                {' for the week of '}{start.format('dddd')}{' '}
                <span className="inline-block max-w-full">{start.format('DD/MM/')}<wbr />{start.format('YYYY')}</span>
              </>
            )}
          </h1>
          {!week && (
            <div className="flex flex-col gap-[8px]" data-testid="captions-first-week-note">
              <Link href="/launches" className="self-start text-[15px] underline">
                Write your own post in Calendar
              </Link>
              <p className="text-[16px] leading-[1.6] text-textItemBlur">
                We’ll write posts for up to five weekdays in the week starting{' '}
                {formatDay(nextWeekStart)}, in a version for each channel your
                plan includes, starting with the ones you’ve connected.
              </p>
              <p className="text-[14px] leading-[1.5]">
                You can edit and copy drafts without connecting an account.
                Writing doesn’t schedule or publish anything. You choose
                what to approve.
              </p>
              <p className="text-[14px] leading-[1.6] text-textItemBlur">
                A name and one service may give you just one day of drafts.
                Add another service or the area you cover, or use UK dates
                for ideas.
                A shorter finished week still uses one week of your allowance.
              </p>
              <Link
                href="/business-profile"
                className="self-start text-[14px] text-newTextColor underline"
                data-testid="captions-review-profile-link"
              >
                Review or add details in your business profile first
              </Link>
            </div>
          )}
          {/* E5: shown once brand memory is on; it learns from what you do here */}
          {memory.data?.on && (
            <Link href="/learned" className="text-[14px] text-textItemBlur underline w-fit" data-testid="captions-memory-link">
              {memory.data.lessons.length
                ? `What we’ve learned from your changes (${memory.data.lessons.length})`
                : 'What we’ve learned from your changes'}
            </Link>
          )}
        </div>
        {canWrite && (
          <div className="flex flex-col items-start gap-[8px] shrink-0 max-w-full">
            {data.nextWeekUsesTemplates === true && (
              <p className="max-w-[240px] text-[14px] font-[600]" data-testid="captions-template-hint">
                We currently use templates for next week’s drafts.
              </p>
            )}
            <PrimaryButton onClick={write} disabled={starting !== null}>
              {starting !== null && starting === viewedOrg
                ? 'Starting…'
                : week?.status === 'FAILED'
                ? 'Try again'
                : 'Write next week’s posts'}
            </PrimaryButton>
          </div>
        )}
      </div>

      {showStartError && (
        <div role="alert" data-testid="captions-error">
          <Notice>
            {'text' in startError ? (
              <PlanMessage text={startError.text} />
            ) : (
              <UnconfirmedStart org={startError.org} checking={isValidating} />
            )}
          </Notice>
        </div>
      )}

      {week?.status === 'FAILED' && (
        <div role="alert" data-testid="captions-error">
          <Notice>{week.errorMessage || 'Something went wrong while writing your posts.'}</Notice>
        </div>
      )}

      {/* B1: a blog post for the website, monthly; shown only when switched on */}
      <BlogPostsPanel />

      {week?.status === 'WRITING' && (
        <div
          className="flex items-center gap-[14px] rounded-[18px] border border-newBorder p-[28px]"
          data-testid="captions-writing"
          aria-live="polite"
        >
          <span className="h-[10px] w-[10px] rounded-full bg-btnPrimary animate-pulse" />
          <div className="flex flex-col gap-[4px]">
            <span className="text-[16px]">
              Writing your posts for the week of {formatDay(week.weekStart)}
            </span>
            <span className="text-[14px] text-textItemBlur">
              This usually takes under a minute. You can leave this page; we’ll keep going.
            </span>
          </div>
        </div>
      )}

      {week?.status === 'READY' && (
        <WeekList
          key={`${data.organizationId}:${week.id}`}
          week={week}
          availability={availability}
          batch={batch}
          onCardChanged={reloadForCard}
          typedOpen={typedOpen}
          covered={covered}
        />
      )}

      {/* before the first week, so the owner can set their nation first */}
      {!week && <UkDatesPanel />}
    </Shell>
  );
};
