'use client';
// OURS: one post on the review screen. While it waits for the owner it can be
// approved, edited, rewritten, rejected or copied; a rejected post can be
// brought back; an approved post is scheduled and no longer changes here, but
// its card follows what happens to it in the calendar (moved, sent, deleted).
import { FC, type Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { countLength } from '@gitroom/helpers/utils/count.length';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import {
  approvedState,
  approvedWording,
  type ApprovedState,
  type Caption,
  type CaptionWeek,
  CHANGED_SINCE_SEEN_ONE,
  CHANGED_SINCE_SEEN_RELOAD,
  CHANGED_WHILE_EDITING,
  CHANGED_WHILE_EDITING_RELOAD,
  captionsIn,
  isChangedSinceSeen,
} from '@gitroom/frontend/ours/captions/captions.hooks';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { CaptionGraphic } from '@gitroom/frontend/ours/graphics/caption.graphic';
import { REJECT_REASONS } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';

// The sticker on an approved post's card, by where it stands.
const APPROVED_STICKER: Record<ApprovedState, string> = {
  approved: 'Approved',
  scheduled: 'Approved and scheduled',
  edited: 'Edited in your calendar',
  sent: 'Gone out',
  failed: 'Didn’t go out',
  draft: 'Back in drafts',
  deleted: 'Deleted in your calendar',
};

export const PLATFORMS: Record<Caption['platform'], { label: string }> = {
  facebook: { label: 'Facebook' },
  instagram: { label: 'Instagram' },
  linkedin: { label: 'LinkedIn' },
  x: { label: 'X' },
  threads: { label: 'Threads' },
  bluesky: { label: 'Bluesky' },
  gmb: { label: 'Google Business Profile' },
  pinterest: { label: 'Pinterest' },
  tumblr: { label: 'Tumblr' },
  mastodon: { label: 'Mastodon' },
  telegram: { label: 'Telegram' },
  discord: { label: 'Discord' },
};

// "a Facebook channel", "an Instagram channel", "an X channel"
export const aPlatform = (platform: Caption['platform']) =>
  `${/^[aeiou]|^x$/i.test(PLATFORMS[platform].label) ? 'an' : 'a'} ${PLATFORMS[platform].label}`;

const NOTE_MAX = 300;

export const SecondaryButton: FC<{
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  // for one that opens and closes something
  expanded?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children: React.ReactNode;
}> = ({ onClick, disabled, testId, expanded, children, ref }) => (
  <button
    ref={ref}
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-expanded={expanded}
    data-testid={testId}
    className={clsx(
      'min-h-[38px] py-[6px] px-[16px] rounded-[10px] border-[2px] border-newBorder text-[14px] font-[600] leading-[1.4] [overflow-wrap:anywhere] hover:bg-newBgColorInner',
      disabled && 'opacity-60'
    )}
  >
    {children}
  </button>
);

export const PrimarySmallButton: FC<{
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  ref?: Ref<HTMLButtonElement>;
  children: React.ReactNode;
}> = ({ onClick, disabled, testId, children, ref }) => (
  <button
    ref={ref}
    type="button"
    onClick={onClick}
    disabled={disabled}
    data-testid={testId}
    className={clsx(
      'min-h-[38px] py-[6px] px-[18px] rounded-[10px] bg-btnPrimary text-white text-[14px] font-[600] [overflow-wrap:anywhere]',
      disabled && 'opacity-60'
    )}
  >
    {children}
  </button>
);

const describeDetails = (details: string[]) => {
  const named = details.map((d) => (d === 'price or percentage' ? 'a price or percentage' : `“${d}”`));
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named[0];
};

type Mode = 'view' | 'edit' | 'rewrite';

// "Copy text": the words that were copied, and whether the browser copied
// them or the owner has to (no clipboard, or permission refused)
type Copied = { text: string; outcome: 'copied' | 'manual' };

// Only one card can describe what the owner last copied in this week.
export type CaptionCopy = { id: string; clear: () => void };

// What the page needs to know about a card, so approving never goes over a
// change the owner is making and the owner's words are never lost.
export type CardActivity = {
  // QA R15-004: a change to the post (its words, graphic or status) is on
  // its way, until the post shows its new version
  saving: boolean;
  // QA R14-002, R15-001: words the owner typed that only this card holds (an
  // edit, or a note for a rewrite): the card stays on screen, and "Approve
  // all" waits for them to be used or cancelled
  typed: boolean;
};

// Where a post goes when the owner approves it
export interface Destination {
  channelId: string;
  channelName: string;
  // the owner's own account, not a Sandbox channel
  real: boolean;
  // what has to be picked from the channel's own list first ("Discord
  // channel", "board"), and what was picked
  chooseLabel?: string;
  choice?: string;
}

export const CaptionCard: FC<{
  caption: Caption;
  week: Pick<CaptionWeek, 'demoRewrites' | 'demo'>;
  destination: Destination | null;
  // real channels are on, so a post with no channel can say how to get one
  canConnect: boolean;
  // no approval destination is available, so drafts are copied manually
  manualOnly?: boolean;
  // "Approve all" is running: nothing else may change the posts meanwhile
  approvingAll?: boolean;
  // review P1: nothing may change this post now: "Approve all" has sent it
  // and the posts haven't reloaded since, or the posts are reloading after
  // "Approve all" and a failed reload would take new words with it
  locked?: boolean;
  // QA R15-004: a change elsewhere on the page that changes this post's
  // version (the brand kit) is saving, so approving waits for it
  held?: boolean;
  // why it can't be approved yet, said in place of the button
  approveLater?: string;
  // it only goes on the calendar once the owner's paid plan has started
  afterTrial?: boolean;
  // the picture or video of a post in a hands-off month, which has no
  // layouts to choose from
  media?: React.ReactNode;
  // OURS (2026-12-23): false when the plan has no weekly posts: a draft
  // written before can still be edited and approved, not written again
  covered?: boolean;
  brandVersion: string | null;
  latestCopy: { current: CaptionCopy | null };
  onChanged: () => void | Promise<unknown>;
  // what this card is doing, or null when nothing (see CardActivity)
  onActivity?: (id: string, activity: CardActivity | null) => void;
}> = ({
  caption, week, destination, canConnect, manualOnly = false, approvingAll = false, locked = false,
  held = false, approveLater, afterTrial = false, media, covered = true, brandVersion, latestCopy, onChanged, onActivity,
}) => {
  const fetch = useFetch();
  const t = useT();
  const [chosenMode, setMode] = useState<Mode>('view');
  const [busy, setBusy] = useState<null | 'approve' | 'save' | 'rewrite' | 'reject' | 'restore' | 'reason' | 'previous'>(null);
  const [error, setError] = useState<string | null>(null);
  // QA R11-003: an approval refused because the post changed. It is about
  // the post while it waits: once reloaded as approved or rejected (in
  // another tab), it no longer applies.
  const [changedNotice, setChangedNotice] = useState<string | null>(null);
  const shownError = error ?? (caption.status === 'PENDING_APPROVAL' ? changedNotice : null);
  const [draft, setDraft] = useState(caption.text);
  // QA R13-001: the post the editor's words replace: as it was when the
  // editor opened, or as shown after a refusal. A save is only over its
  // version, so a change made since in another tab is never silently
  // replaced, even if the week reloads in the background meanwhile.
  const [editBase, setEditBase] = useState({ version: caption.version, text: caption.text });
  // a save was refused: the editor shows editBase, the post as it was then
  const [changedWhileEditing, setChangedWhileEditing] = useState(false);
  // the post as last shown, for a reload that doesn't return the week
  const latestCaption = useRef(caption);
  useLayoutEffect(() => {
    latestCaption.current = caption;
  });
  const [note, setNote] = useState('');
  // counted the platform's way (on X an emoji counts as two)
  const draftLength = countLength(caption.platform, draft.trim());
  const approved = caption.status === 'APPROVED';
  const rejected = caption.status === 'REJECTED';
  // A refreshed allowance can run out while the rewrite panel is open.
  const canRewrite = covered && caption.rewritesLeft > 0;
  // the Approved sticker slaps on only when the owner approves it here, not
  // every time the page loads
  const firstStatus = useRef(caption.status);
  const justApproved = approved && firstStatus.current !== 'APPROVED';
  // an approved post's time and state come from the calendar
  const standing = approvedState(caption);
  // the words it goes out with: changed in the calendar since approval, the
  // calendar's (QA R12-004)
  const wording = approvedWording(caption);
  const shownAt = approved ? standing.at : caption.scheduledFor;
  const when = newDayjs(shownAt).format('ddd L [at] LT');
  // Sandbox wording only when the calendar says so; otherwise words that
  // are true for any channel
  const sandbox = !!caption.calendar?.sandbox;
  const platform = PLATFORMS[caption.platform];
  // Milestone 6: UK dates are shown apart from profile facts, with their source
  const ukDates = caption.facts.filter((f) => f.field === 'seasonal');
  const profileFacts = caption.facts.filter((f) => f.field !== 'seasonal');
  // editing and rewriting only exist while the post waits: if it is approved
  // (for example by "Approve all") or rejected meanwhile, the panels close
  const mode: Mode = caption.status === 'PENDING_APPROVAL' ? chosenMode : 'view';
  useEffect(() => {
    if (caption.status !== 'PENDING_APPROVAL') {
      setMode('view');
      setChangedNotice(null);
      setChangedWhileEditing(false);
    }
  }, [caption.status]);
  // QA R15-004: a graphic layout change, until the post shows its new version
  const [graphicSaving, setGraphicSaving] = useState(false);
  const saving = !!busy || graphicSaving;
  // the editor shows words other than the saved post's, or a rewrite note
  const typed = (mode === 'edit' && draft !== caption.text) || (mode === 'rewrite' && note.trim() !== '');
  // QA R15-003: the editor takes no more words while it saves them, so none
  // are lost when it closes; nor while the post is locked
  const editLocked = busy === 'save' || locked;
  const noteLocked = busy === 'rewrite' || locked;
  // review P1: nothing else that changes the post either, also after a
  // failed reload once "Approve all" has finished
  const frozen = approvingAll || locked;
  // reported before paint, so "Approve all" never starts its next post in
  // between (review P2)
  useLayoutEffect(() => {
    if (!onActivity) return;
    onActivity(caption.id, saving || typed ? { saving, typed } : null);
    return () => onActivity(caption.id, null);
  }, [onActivity, caption.id, saving, typed]);

  // OURS (2026-12-15): Edit and Rewrite replace the activated button.
  // Keep keyboard users on this draft, unless they moved on during a save.
  const keyboardAction = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const copyControl = useRef<HTMLButtonElement>(null);
  // A late channel response can move Copy text between the header and
  // the action row. Follow it only when the displaced button had focus.
  const copyHadFocus = useRef(false);
  const attachCopy = useCallback((button: HTMLButtonElement | null) => {
    if (!button) copyHadFocus.current = copyControl.current === document.activeElement;
    copyControl.current = button;
  }, []);
  useLayoutEffect(() => {
    if (copyHadFocus.current && document.activeElement === document.body) copyControl.current?.focus();
    copyHadFocus.current = false;
  });
  useLayoutEffect(() => {
    if (keyboardAction.current && document.activeElement === document.body) {
      const target = mode === 'view'
        ? copyControl.current
        : panel.current?.querySelector<HTMLElement>('textarea, input:enabled, button:enabled');
      target?.focus();
    }
    keyboardAction.current = false;
  }, [mode]);

  // "Copy text" puts the saved words, exactly as shown, on the clipboard for
  // the owner to paste into a social app or the calendar. It only touches the
  // clipboard: nothing is sent, saved, approved or scheduled.
  const textRef = useRef<HTMLParagraphElement>(null);
  const [copied, setCopied] = useState<Copied | null>(null);
  // a new version, an edit or rewrite, or a new status: an earlier copy says
  // nothing about the words now on screen, even if it is still on its way
  useEffect(() => {
    setCopied(null);
    return () => {
      if (latestCopy.current?.id === caption.id) latestCopy.current = null;
    };
  }, [latestCopy, caption.id, wording.text, caption.status, mode]);
  const copyShown = copied?.text === wording.text ? copied : null;
  // on a real account, approving schedules the post; otherwise the owner
  // schedules it in the calendar themselves
  const inCalendar = !destination?.real;

  // the browser wouldn't copy: select the words for the owner to copy
  const selectText = () => {
    const selection = window.getSelection?.();
    if (!textRef.current || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(textRef.current);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const copyText = async () => {
    const text = wording.text;
    latestCopy.current?.clear();
    const attempt = { id: caption.id, clear: () => setCopied(null) };
    latestCopy.current = attempt;
    let outcome: Copied['outcome'] = 'copied';
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      outcome = 'manual';
    }
    if (latestCopy.current !== attempt) return;
    if (outcome === 'manual') selectText();
    setCopied({ text, outcome });
  };

  // Put the real next step first. A Sandbox approval only tests scheduling.
  const CopyButton = inCalendar ? PrimarySmallButton : SecondaryButton;
  const ApproveButton = inCalendar ? SecondaryButton : PrimarySmallButton;
  const copyButton = (
    <CopyButton ref={attachCopy} testId="caption-copy" disabled={!!busy} onClick={copyText}>
      Copy text
    </CopyButton>
  );
  // OURS (2026-12-15): keep one live region beside the action. In the
  // compact grid it sits below the platform. When the card has less room
  // in text units, wrap the action below the labels and reserve space for
  // “Copied.” even while empty. Refusal instructions get their own row.
  const manualDraft = manualOnly && caption.status === 'PENDING_APPROVAL';
  const headerCopy = manualDraft && mode === 'view' && caption.notInProfile.length === 0;
  const manualFallback = copyShown?.outcome === 'manual';
  const copyStatus = (
    <p
      role="status"
      data-testid="caption-copy-status"
      data-outcome={copyShown?.outcome}
      className={clsx(
        'text-[13px] leading-[1.5]',
        !manualDraft && (copyShown ? 'basis-full' : 'sr-only'),
        manualDraft && (manualFallback ? 'basis-full' : 'min-h-[1.5em] flex-[1_1_4em]'),
        headerCopy && (manualFallback ? 'col-span-full row-start-3 mt-[12px]' : 'col-start-1 row-start-2')
      )}
    >
      {copyShown && (
        <CopyNote outcome={copyShown.outcome} inCalendar={inCalendar && !manualOnly} manualOnly={manualOnly} />
      )}
    </p>
  );
  // OURS (2026-12-15): offer the saved words before the graphic, but
  // always let the owner see any details to check before copying.
  const manualCopy = manualDraft && mode === 'view' && (
    <>
      <button
        type="button"
        ref={attachCopy}
        data-testid="caption-copy"
        onClick={copyText}
        disabled={!!busy}
        className="row-start-1 row-span-2 col-start-2 min-h-[44px] rounded-[10px] bg-btnPrimary px-[18px] py-[6px] text-[14px] font-[600] text-white disabled:opacity-60"
      >
        Copy text
      </button>
      {copyStatus}
    </>
  );

  // The post as it is now, after a refusal: from the week the reload
  // returns, or as shown once reloaded. null: it couldn't be loaded.
  const reloadPost = async (): Promise<Caption | null> => {
    try {
      const captions = captionsIn(await onChanged());
      if (!captions) return latestCaption.current;
      return captions.find((c) => c.id === caption.id) ?? null;
    } catch {
      return null;
    }
  };

  // refused: what to do instead when the post changed since it was shown
  // (QA R13-001: an edit keeps the owner's words in the editor)
  const act = async (
    kind: NonNullable<typeof busy>,
    path: string,
    init: RequestInit,
    fallback: string,
    refused?: (latest: Caption | null) => void
  ) => {
    setBusy(kind);
    setError(null);
    setChangedNotice(null);
    try {
      const res = await fetch(`/ours/captions/${caption.id}/${path}`, init);
      if (!res.ok) {
        // QA R11-003: the post changed in another tab. Show the latest version.
        // Nothing was approved, even if it can't be loaded.
        if (await isChangedSinceSeen(res)) {
          const latest = await reloadPost();
          if (refused) refused(latest);
          else if (!latest) setChangedNotice(t('ours_caption_changed_since_seen_reload', CHANGED_SINCE_SEEN_RELOAD));
          // not about a post that is no longer waiting (approved or rejected elsewhere)
          else if (latest.status === 'PENDING_APPROVAL') setChangedNotice(t('ours_caption_changed_since_seen', CHANGED_SINCE_SEEN_ONE));
          return false;
        }
        setError((await readError(res)) || fallback);
        return false;
      }
      // Keep the old words unavailable while the week reloads after a save.
      await onChanged();
      return true;
    } catch {
      setError('We couldn’t confirm the change. Reload this page to check your post.');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const approve = () =>
    act(
      'approve',
      'approve',
      {
        method: 'POST',
        // only the version shown here is approved, with the photo version
        // shown, so a photo changed since is refused
        body: JSON.stringify({
          integrationId: destination?.channelId,
          choice: destination?.choice,
          version: caption.version,
          photoVersion: caption.graphic.photo?.version,
        }),
      },
      'We couldn’t approve this post. Please try again.'
    );

  const save = async () => {
    // only over the post this editor opened, or the one it showed after a
    // refusal
    let base = editBase;
    for (let attempt = 0; attempt < 2; attempt++) {
      const refusal: { latest?: Caption | null } = {};
      const saved = await act(
        'save',
        'text',
        { method: 'PUT', body: JSON.stringify({ text: draft, version: base.version }) },
        'We couldn’t save your changes. Please try again.',
        (latest) => { refusal.latest = latest; }
      );
      if (saved) {
        setChangedWhileEditing(false);
        setMode('view');
        return;
      }
      // not refused for a change: the error says why
      if (refusal.latest === undefined) return;
      const latest = refusal.latest;
      if (!latest) {
        // the latest version couldn't be loaded: never offer an older wording
        setChangedWhileEditing(false);
        setChangedNotice(t('ours_caption_changed_while_editing_reload', CHANGED_WHILE_EDITING_RELOAD));
        return;
      }
      // approved or rejected elsewhere: the card shows it as it is now
      if (latest.status !== 'PENDING_APPROVAL') return;
      // Only something other than the words changed (its graphic layout,
      // say): the owner's words still replace exactly the wording they
      // opened, so save once more over the new version.
      const unchanged = latest.text === base.text;
      base = { version: latest.version, text: latest.text };
      setEditBase(base);
      if (!unchanged || attempt > 0) {
        setChangedWhileEditing(true);
        return;
      }
    }
  };

  const rewrite = async () => {
    if (
      await act(
        'rewrite',
        'rewrite',
        { method: 'POST', body: JSON.stringify(note.trim() ? { note: note.trim() } : {}) },
        'We couldn’t write a new version. Please try again.'
      )
    ) {
      setMode('view');
      setNote('');
    }
  };

  const keepPrevious = () =>
    act(
      'previous',
      'keep-previous',
      { method: 'POST' },
      'We couldn’t go back to the earlier version. Please try again.'
    );

  const header = (
    <div className={headerCopy
      ? 'flex flex-wrap items-center gap-x-[12px] gap-y-[8px] [@container(min-width:14em)]:grid [@container(min-width:14em)]:gap-y-0 grid-cols-[minmax(min-content,1fr)_auto]'
      : 'flex items-center justify-between gap-[12px] flex-wrap'}>
      <div className={clsx('flex flex-wrap items-center gap-x-[10px]', manualDraft ? 'basis-full gap-y-[4px]' : 'gap-y-[10px]')}>
        <img
          src={`/icons/platforms/${caption.platform}.png`}
          alt=""
          className={clsx('h-[24px] w-[24px] rounded-full', rejected && 'grayscale')}
        />
        <span className="text-[15px] font-[600]">{platform.label}</span>
        {manualDraft && (
          <span data-testid="caption-status" className="text-[13px] text-textItemBlur">
            {mode === 'view' ? 'Saved draft' : 'Draft'}
          </span>
        )}
        {(!manualOnly || approved) && (
          <span className="text-[14px] text-textItemBlur">
            {newDayjs(shownAt).format('HH:mm')}
          </span>
        )}
        {/* the privacy policy and terms promise AI drafts are labelled */}
        {!week.demo && (
          <span className="text-[13px] text-textItemBlur" data-testid="caption-written-by-ai">
            · Written by AI
          </span>
        )}
        {caption.editedAt && !rejected && (
          <span className="text-[13px] text-textItemBlur" data-testid="caption-edited">
            · Edited by you
          </span>
        )}
      </div>
      {manualDraft ? (
        caption.notInProfile.length === 0 && manualCopy
      ) : (
        <span
          data-testid="caption-status"
          className={clsx(
            'k-sticker',
            approved ? 'k-sticker-ok' : rejected ? 'k-sticker-off' : 'k-sticker-wait',
            justApproved && 'k-sticker-slap'
          )}
        >
          {caption.approvedAhead && approved
            ? 'Approved for your paid plan'
            : approved
            ? standing.state === 'edited'
              ? t('ours_caption_edited_in_calendar', APPROVED_STICKER.edited)
              : APPROVED_STICKER[standing.state]
            : rejected
              ? 'Rejected'
              : 'Waiting for your approval'}
        </span>
      )}
    </div>
  );

  if (rejected) {
    return (
      <article
        className="flex flex-col gap-[10px] rounded-[18px] border border-dashed border-newBorder p-[16px]"
        data-testid="caption-card"
        data-platform={caption.platform}
        data-status={caption.status}
      >
        {header}
        <p className="line-clamp-2 text-[14px] leading-[1.5] text-textItemBlur" data-testid="caption-text">
          {caption.text}
        </p>
        <div
          role="group"
          aria-label="Why didn’t this one work? (optional)"
          className="flex flex-col gap-[8px]"
          data-testid="caption-reject-reasons"
        >
          <span className="text-[13px] text-textItemBlur">Why didn’t this one work? (optional)</span>
          <div className="flex flex-wrap gap-[8px]">
            {REJECT_REASONS.map((r) => (
              <button
                key={r.key}
                type="button"
                aria-pressed={caption.rejectReason === r.key}
                data-testid={`caption-reject-reason-${r.key}`}
                disabled={!!busy}
                onClick={() =>
                  act(
                    'reason',
                    'reject-reason',
                    { method: 'PUT', body: JSON.stringify({ reason: r.key }) },
                    'We couldn’t save that. Please try again.'
                  )
                }
                className={clsx(
                  'h-[32px] px-[12px] rounded-full border text-[13px]',
                  caption.rejectReason === r.key
                    ? 'border-btnPrimary bg-btnPrimary text-white'
                    : 'border-newBorder hover:bg-newBgColorInner',
                  busy && 'opacity-60'
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-[12px] flex-wrap">
          <span className="text-[13px] text-textItemBlur">
            {manualOnly ? 'Set aside until you bring it back.' : 'This post won’t be scheduled.'}
          </span>
          <SecondaryButton
            testId="caption-restore"
            disabled={!!busy}
            onClick={() =>
              act('restore', 'restore', { method: 'POST' }, 'We couldn’t bring this post back. Please try again.')
            }
          >
            {busy === 'restore' ? 'Bringing back…' : 'Bring back'}
          </SecondaryButton>
        </div>
        {shownError && (
          <div role="alert" className="text-[14px]">
            <PlanMessage text={shownError} />
          </div>
        )}
      </article>
    );
  }

  return (
    <article
      onClickCapture={(event) => { keyboardAction.current = event.detail === 0; }}
      className={clsx(
        'flex flex-col gap-[14px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px]',
        manualDraft && '[container-type:inline-size] break-words [&_select]:min-h-[1.5em] [&_label:has(>select)]:min-w-min'
      )}
      data-testid="caption-card"
      data-platform={caption.platform}
      data-status={caption.status}
    >
      {header}
      <div className="flex flex-row-reverse gap-[20px] mobile:flex-col">
        <div className="flex flex-1 flex-col gap-[14px] min-w-0">
          {mode === 'edit' ? (
            <div ref={panel} className="flex flex-col gap-[8px]">
              <label className="sr-only" htmlFor={`caption-edit-${caption.id}`}>
                Post text
              </label>
              {changedWhileEditing && (
                <div
                  role="alert"
                  data-testid="caption-edit-changed"
                  className="flex flex-col gap-[8px] rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[8px] text-[13px] leading-[1.5]"
                >
                  <p>{t('ours_caption_changed_while_editing', CHANGED_WHILE_EDITING)}</p>
                  <span className="text-textItemBlur">{t('ours_caption_changed_current_wording', 'The post as it is now:')}</span>
                  {/* the wording the next save replaces, not a later reload's */}
                  <p
                    data-testid="caption-edit-current"
                    className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[14px]"
                  >
                    {editBase.text}
                  </p>
                </div>
              )}
              <textarea
                id={`caption-edit-${caption.id}`}
                data-testid="caption-edit-text"
                value={draft}
                readOnly={editLocked}
                aria-busy={busy === 'save'}
                onChange={(e) => { if (!editLocked) setDraft(e.target.value); }}
                rows={Math.min(14, Math.max(5, draft.split('\n').length + 2))}
                className="w-full rounded-[10px] border border-newBorder bg-newBgColorInner p-[12px] text-[15px] leading-[1.6] outline-none focus:border-btnPrimary"
              />
              <span
                className={clsx(
                  'self-end text-[12px]',
                  draftLength > caption.maxLength ? 'text-red-500' : 'text-textItemBlur'
                )}
              >
                {draftLength.toLocaleString('en-GB')} / {caption.maxLength.toLocaleString('en-GB')}
              </span>
            </div>
          ) : (
            <p ref={textRef} className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[15px] leading-[1.6]" data-testid="caption-text">
              {wording.text}
            </p>
          )}
          {wording.edited && mode !== 'edit' && (
            <p className="text-[13px] leading-[1.5] text-textItemBlur" data-testid="caption-calendar-wording">
              {t(
                'ours_caption_wording_from_calendar',
                'This is the wording in your calendar now. It was changed there after you approved it.'
              )}
            </p>
          )}
          {profileFacts.length > 0 && mode !== 'edit' && (
            <p className="text-[13px] leading-[1.5] text-textItemBlur">
              {caption.editedAt || wording.edited ? 'Original idea from ' : 'Based on '}
              {profileFacts.some((f) => f.field === 'learned') ? 'what we know about you: ' : 'your profile: '}
              {profileFacts.map((f) => f.value).join(' · ')}
            </p>
          )}
          {ukDates.length > 0 && mode !== 'edit' && (
            <p className="text-[13px] leading-[1.5] text-textItemBlur" data-testid="caption-uk-date">
              UK date: {ukDates.map((f, i) => (
                <span key={f.value}>
                  {i > 0 && ' · '}
                  {f.value}{' '}
                  {f.source && (
                    <a href={f.source.url} target="_blank" rel="noopener noreferrer" className="underline">
                      Source: {f.source.name}
                    </a>
                  )}
                </span>
              ))}
            </p>
          )}
          {caption.previousText && mode === 'view' && !approved && (
            <div
              data-testid="caption-previous"
              className="flex flex-col gap-[8px] rounded-[10px] border border-newBorder p-[12px]"
            >
              <span className="text-[13px] text-textItemBlur">
                This is a new version. {manualOnly ? 'Copy it when you’re ready' : 'Approve it as usual'}, or go back to the earlier one:
              </span>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[14px] leading-[1.5] text-textItemBlur" data-testid="caption-previous-text">
                {caption.previousText}
              </p>
              <div>
                <SecondaryButton testId="caption-keep-previous" onClick={keepPrevious} disabled={saving || frozen}>
                  {busy === 'previous' ? 'Going back…' : 'Keep the earlier version'}
                </SecondaryButton>
              </div>
            </div>
          )}
          {caption.notInProfile.length > 0 && mode === 'view' && !approved && (
            <div
              data-testid="caption-check-note"
              className="rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[8px] text-[13px] leading-[1.5]"
            >
              {manualOnly ? 'Check before sharing:' : 'Check before approving:'}{' '}
              {describeDetails(caption.notInProfile)}{' '}
              {caption.notInProfile.length === 1 ? 'isn’t' : 'aren’t'} in your business profile.
              That’s fine if it’s true.
            </div>
          )}
          {caption.notInProfile.length > 0 && manualCopy && (
            <div className="flex flex-wrap items-center gap-[10px]">{manualCopy}</div>
          )}
        </div>
        {caption.monthIdea ? media : (
          <CaptionGraphic
            caption={caption}
            brandVersion={brandVersion}
            onChanged={onChanged}
            disabled={!!busy || frozen}
            onSaving={setGraphicSaving}
          />
        )}
      </div>

      {mode === 'rewrite' && (
        <div
          className="flex flex-col gap-[10px] rounded-[10px] border border-newBorder bg-newBgColorInner p-[14px]"
          ref={panel}
          data-testid="caption-rewrite-panel"
        >
          <label className="flex flex-col gap-[6px]">
            <span className="text-[14px]">What would you like changed? (optional)</span>
            <input
              value={note}
              maxLength={NOTE_MAX}
              // QA R15-003: no more words while the note is being used, or
              // the post is locked
              readOnly={noteLocked}
              onChange={(e) => { if (!noteLocked) setNote(e.target.value); }}
              placeholder="For example: shorter, more relaxed, mention it’s family-run"
              data-testid="caption-rewrite-note"
              disabled={week.demoRewrites || !canRewrite}
              className="min-h-[38px] min-w-0 rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px] outline-none focus:border-btnPrimary"
            />
          </label>
          <p className="text-[13px] leading-[1.5] text-textItemBlur">
            {week.demoRewrites
              ? 'Demo mode: no AI service is connected, so you’ll get another prepared version of this post, and notes can’t be used.'
              : 'Add new business details to your profile before asking for a rewrite.'}{' '}
            {caption.rewritesLeft === 1
              ? '1 new version left for this post.'
              : `${caption.rewritesLeft} new versions left for this post.`}
          </p>
          <div className="flex gap-[10px] flex-wrap">
            <PrimarySmallButton testId="caption-rewrite-go" onClick={rewrite} disabled={saving || frozen || !canRewrite}>
              {busy === 'rewrite' ? 'Writing a new version…' : 'Write a new version'}
            </PrimarySmallButton>
            <SecondaryButton onClick={() => setMode('view')} disabled={busy === 'rewrite'}>
              Cancel
            </SecondaryButton>
          </div>
        </div>
      )}

      {shownError && (
        <div role="alert" className="text-[14px]" data-testid="caption-error">
          <PlanMessage text={shownError} />
        </div>
      )}

      {approved ? (
        <ApprovedLine state={standing.state} when={when} sandbox={sandbox} ahead={!!caption.approvedAhead} />
      ) : mode === 'edit' ? (
        // Keep a focused Cancel from becoming Approve when the panel closes.
        <div key="edit-actions" className="flex gap-[10px] flex-wrap">
          <PrimarySmallButton
            testId="caption-edit-save"
            onClick={save}
            disabled={saving || locked || !draft.trim() || draftLength > caption.maxLength}
          >
            {busy === 'save' ? 'Saving…' : 'Save changes'}
          </PrimarySmallButton>
          <SecondaryButton
            onClick={() => {
              setChangedWhileEditing(false);
              setChangedNotice(null);
              setError(null);
              setMode('view');
            }}
            disabled={busy === 'save'}
          >
            Cancel
          </SecondaryButton>
        </div>
      ) : (
        mode === 'view' && (
          <div className="flex gap-[10px] flex-wrap">
            {!manualDraft && inCalendar && copyButton}
            {destination && !approveLater && (
              <ApproveButton
                testId="caption-approve"
                onClick={approve}
                disabled={frozen || held || saving || (!!destination.chooseLabel && !destination.choice)}
              >
                {busy === 'approve'
                  ? 'Scheduling…'
                  : graphicSaving || held
                    ? t('ours_caption_approve_saving', 'Saving…')
                    : afterTrial
                      ? `Approve for ${destination.channelName}`
                      : `Approve and schedule on ${destination.channelName}`}
              </ApproveButton>
            )}
            {!manualDraft && !inCalendar && copyButton}
            <SecondaryButton
              testId="caption-edit"
              disabled={saving || locked}
              onClick={() => {
                setDraft(caption.text);
                setEditBase({ version: caption.version, text: caption.text });
                setChangedWhileEditing(false);
                setError(null);
                setChangedNotice(null);
                setMode('edit');
              }}
            >
              Edit
            </SecondaryButton>
            {/* a month's posts can't be rewritten by AI yet */}
            {covered && !caption.monthIdea && (
              <SecondaryButton
                testId="caption-rewrite"
                disabled={saving || frozen || !canRewrite}
                onClick={() => {
                  setError(null);
                  setChangedNotice(null);
                  setMode('rewrite');
                }}
              >
                {canRewrite ? 'Rewrite' : 'No rewrites left'}
              </SecondaryButton>
            )}
            <SecondaryButton
              testId="caption-reject"
              disabled={saving || frozen}
              onClick={() =>
                act('reject', 'reject', { method: 'POST' }, 'We couldn’t reject this post. Please try again.')
              }
            >
              {busy === 'reject' ? 'Rejecting…' : 'Reject'}
            </SecondaryButton>
            {approveLater && <span className="basis-full text-[13px] text-textItemBlur" data-testid="caption-approve-later">{approveLater}</span>}
            {!approveLater && afterTrial && destination && (
              <span className="basis-full text-[13px] text-textItemBlur" data-testid="caption-after-trial">
                It goes on your calendar once your paid plan has started.
              </span>
            )}
            {!approveLater && destination?.chooseLabel && !destination.choice && (
              <span className="basis-full text-[13px] text-textItemBlur" data-testid="caption-choose-first">
                Choose a {destination.chooseLabel} under “Where posts go” to approve this post.
              </span>
            )}
            {!destination && canConnect && (
              <span className="basis-full text-[13px] text-textItemBlur" data-testid="caption-no-channel">
                Connect {aPlatform(caption.platform)} channel from your calendar to approve this post.
              </span>
            )}
            {!manualDraft && copyStatus}
          </div>
        )
      )}
    </article>
  );
};

// What "Copy text" did. When approving won't schedule the post on the owner's
// own account, it says how to schedule it in the calendar.
const CopyNote: FC<{
  outcome: Copied['outcome'];
  inCalendar: boolean;
  manualOnly: boolean;
}> = ({ outcome, inCalendar, manualOnly }) => {
  const calendar = (
    <Link href="/launches" prefetch={false} className="underline">
      your calendar
    </Link>
  );
  if (outcome === 'copied') {
    return inCalendar ? (
      <>Copied. To share it, paste it into a new post in {calendar}, then choose an account and a time.</>
    ) : (
      <>Copied.</>
    );
  }
  if (manualOnly) {
    return <>Your browser didn’t let us copy it. Select the words in this draft and copy them yourself.</>;
  }
  return inCalendar ? (
    <>
      Your browser didn’t let us copy it. Select the words above and copy them yourself, then paste them into a new
      post in {calendar}.
    </>
  ) : (
    <>Your browser didn’t let us copy it. Select the words above and copy them yourself.</>
  );
};

// What happened to an approved post, in the owner's words. Changes to it are
// made in the calendar.
const ApprovedLine: FC<{ state: ApprovedState; when: string; sandbox: boolean; ahead?: boolean }> = ({ state, when, sandbox, ahead = false }) => {
  const line = {
    approved: 'Not on your calendar yet',
    scheduled: `Goes out ${when}`,
    edited: `Goes out ${when}`,
    sent: `Went out ${when}`,
    failed: `Didn’t go out on ${when}`,
    draft: 'Moved back to drafts in your calendar',
    deleted: 'Deleted in your calendar',
  }[state];
  const scheduled = ahead
    ? 'It goes on your calendar once your paid plan has started, and not before.'
    : sandbox
    ? 'Scheduled on a Sandbox channel (test only). It will not be published to any real account.'
    : 'You can still change or cancel it in your calendar before then.';
  const detail = {
    approved: ahead ? scheduled : 'It’s on its way there. Reload this page in a few minutes to check.',
    scheduled,
    edited: scheduled,
    sent: sandbox
      ? 'Recorded on a Sandbox channel (test only). Nothing was published to any real account.'
      : 'You’ll see how it did on What worked.',
    failed: 'Something went wrong when it was due. Open it in your calendar to see what happened and try again.',
    draft: 'It won’t go out unless you schedule it again in your calendar.',
    deleted: 'It won’t go out.',
  }[state];
  return (
    <div className="flex flex-col gap-[2px]" data-testid="caption-approved" data-state={state}>
      <p className="text-[15px] font-[600]" data-testid="caption-goes-out">
        {line}
      </p>
      <p className="text-[13px] text-textItemBlur">{detail}</p>
    </div>
  );
};
