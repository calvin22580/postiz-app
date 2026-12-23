'use client';
// OURS: one idea of a hands-off month: its picture or video, its words, and
// what the owner can do with it. Each channel's own version opens underneath
// as the same card the weekly posts use.
import { FC, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { REJECT_REASONS } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useCaptionGraphic } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { approvedState, approvedWording, type CaptionWeek } from '@gitroom/frontend/ours/captions/captions.hooks';
import type { useReview } from '@gitroom/frontend/ours/captions/captions.page';
import {
  CaptionCard,
  PLATFORMS,
  PrimarySmallButton,
  SecondaryButton,
} from '@gitroom/frontend/ours/captions/caption.card';
import { type MonthIdea, type MonthPost, useMonthVideo } from '@gitroom/frontend/ours/month/month.hooks';

export const ideaAnchor = (idea: MonthIdea) => `month-${idea.id}`;
export const waitingPosts = (idea: MonthIdea) => idea.posts.filter((p) => p.status === 'PENDING_APPROVAL');
export const doubtsOf = (idea: MonthIdea) => [...new Set([...idea.doubts, ...waitingPosts(idea).flatMap((p) => p.doubts)])];
// the post that stands for its idea: the first one still going out
export const leadOf = (idea: MonthIdea) => idea.posts.find((p) => p.status !== 'REJECTED') || idea.posts[0];

// changes whenever the picture would: the profile, the brand kit or the photo
const pictureVersion = (post: MonthPost, brandVersion: string | null) =>
  brandVersion === null
    ? null
    : [post.graphic.profileVersion, post.graphic.brandVersion, post.graphic.photo?.id, post.graphic.photo?.version, brandVersion].join('-');

const shapeOf = (post: MonthPost) => `${post.graphic.size?.width || 4} / ${post.graphic.size?.height || 5}`;

const PlayIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M4 2.5v11l9-5.5-9-5.5Z" />
  </svg>
);

const WordsIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M3 5h12M3 9h12M3 13h7" />
  </svg>
);

// A small still for the month at a glance.
export const MonthThumb: FC<{ idea: MonthIdea; brandVersion: string | null }> = ({ idea, brandVersion }) => {
  const post = leadOf(idea);
  const { data, error } = useCaptionGraphic(post.id, idea.format === 'text' ? null : pictureVersion(post, brandVersion));
  return (
    <span
      className="relative flex w-full items-center justify-center overflow-hidden rounded-[8px] border border-newBorder bg-newBgColor"
      style={{ aspectRatio: idea.format === 'picture' ? shapeOf(post) : '4 / 5' }}
    >
      {data ? (
        <img src={data} alt="" className={clsx('h-full w-full', idea.format === 'video' ? 'object-cover object-top' : 'object-contain')} />
      ) : idea.format === 'text' || error ? (
        <>
          <span className="line-clamp-5 p-[8px] text-center text-[12px] leading-[1.35] mobile:hidden">{idea.title}</span>
          {/* no room for words on a phone */}
          <span className="hidden text-textItemBlur mobile:block"><WordsIcon /></span>
        </>
      ) : (
        <span className="h-full w-full animate-pulse bg-newBgLineColor" />
      )}
      {idea.format === 'video' && (
        <span className="absolute bottom-[6px] end-[6px] flex h-[24px] w-[24px] mobile:h-[16px] mobile:w-[16px] items-center justify-center rounded-full bg-black/70 p-[5px] mobile:p-[3px] text-white">
          <PlayIcon />
        </span>
      )}
    </span>
  );
};

// Small beside the idea's words until it's pressed, then big enough to look at
// or watch. In a channel's own card it is always big.
const MonthMedia: FC<{ idea: MonthIdea; post: MonthPost; brandVersion: string | null; small?: boolean }> = ({
  idea, post, brandVersion, small = false,
}) => {
  const [playing, setPlaying] = useState(false);
  const [big, setBig] = useState(!small);
  const video = idea.format === 'video' && !post.graphic.photo;
  const version = pictureVersion(post, brandVersion);
  // once approved, what was attached to the post
  const attached = post.status === 'APPROVED' ? post.graphic.path : null;
  const { data: still, error } = useCaptionGraphic(post.id, (attached && !video) || idea.format === 'text' ? null : version);
  const { data: film, error: filmError } = useMonthVideo(post.id, playing && !attached ? version : null);
  if (idea.format === 'text') return null;
  const src = attached || film;
  const picture = video ? 'video' : 'picture';
  const name = `${picture} for “${idea.title}”`;
  return (
    <div
      className={clsx(
        'flex shrink-0 flex-col gap-[8px]',
        !small ? 'w-[180px] mobile:w-full' : big ? 'w-[240px] mobile:mb-[14px] mobile:w-full' : 'w-[132px] mobile:float-start mobile:mb-[8px] mobile:me-[14px] mobile:w-[96px]'
      )}
      data-testid="month-media"
    >
      <div
        className={clsx(
          'relative flex items-center justify-center overflow-hidden rounded-[10px] border border-newBorder bg-newBgColorInner',
          big && 'mobile:mx-auto mobile:w-full mobile:max-w-[280px]'
        )}
        style={{ aspectRatio: video ? '9 / 16' : shapeOf(post) }}
      >
        {video && src && big ? (
          <video src={src} controls muted playsInline autoPlay={!attached} preload="metadata" className="h-full w-full object-contain" />
        ) : still || (attached && !video) ? (
          <img src={still || attached || ''} alt={video ? '' : `Picture for “${idea.title}”`} className="h-full w-full object-contain" />
        ) : error ? (
          <span className="px-[12px] text-center text-[12px] text-textItemBlur">We couldn’t draw this one.</span>
        ) : (
          <div className="h-full w-full animate-pulse bg-newBgLineColor" />
        )}
        {video && !(src && big) && (still || attached) && (
          <button
            type="button"
            onClick={() => {
              setPlaying(true);
              setBig(true);
            }}
            disabled={playing && !src && !filmError}
            aria-label={`Play the ${name}`}
            className="absolute inset-0 flex items-end justify-end p-[8px]"
          >
            <span className={clsx('flex h-[36px] w-[36px] items-center justify-center rounded-full bg-black/70 text-white', playing && !src && !filmError && 'animate-pulse')}>
              <PlayIcon />
            </span>
          </button>
        )}
        {!video && small && !big && (still || attached) && (
          <button type="button" onClick={() => setBig(true)} aria-label={`See the ${name} bigger`} className="absolute inset-0" />
        )}
      </div>
      {video && big && !src && (
        <span role="status" className="text-[12px] leading-[1.4] text-textItemBlur">
          {filmError ? 'We couldn’t make the video. Press play to try again.' : playing ? 'Making your video. This can take half a minute.' : 'Short video, no sound'}
        </span>
      )}
      {small && big && (
        <button type="button" onClick={() => setBig(false)} className="self-start text-[13px] underline mobile:self-center">
          Make it smaller
        </button>
      )}
    </div>
  );
};

type Review = ReturnType<typeof useReview>;

// Turning an idea down, or bringing it back, is the same for all its channels.
const useForAllPosts = (posts: MonthPost[], onChanged: () => Promise<unknown>) => {
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      for (const post of posts) {
        const res = await fetch(`/ours/captions/${post.id}/${path}`, init);
        if (!res.ok) {
          setError((await readError(res)) || 'We couldn’t change this one. Please try again.');
          break;
        }
      }
      await onChanged();
    } catch {
      setError('We couldn’t confirm the change. Reload this page to check.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

export const IdeaCard: FC<{
  idea: MonthIdea;
  week: Pick<CaptionWeek, 'demo' | 'demoRewrites'>;
  review: Review;
  // the owner looked at what we weren't sure about, and said yes
  checked: boolean;
  onChecked: (yes: boolean) => void;
  onChanged: () => Promise<unknown>;
}> = ({ idea, week, review, checked, onChecked, onChanged }) => {
  const [open, setOpen] = useState(false);
  const lead = leadOf(idea);
  const waiting = waitingPosts(idea);
  const approved = idea.posts.filter((p) => p.status === 'APPROVED').length;
  const going = waiting.length + approved;
  const doubts = waiting.length ? doubtsOf(idea) : [];
  const turnDown = useForAllPosts(waiting, onChanged);
  const cards = idea.posts.map((post) => ({ post, props: review.cardProps(post) }));
  const frozen = cards.some(({ props }) => props.approvingAll || props.locked);
  const inUse = idea.posts.some((p) => review.activity[p.id]);
  const at = newDayjs(lead.status === 'APPROVED' ? approvedState(lead).at : lead.scheduledFor);
  const shown = idea.posts.filter((p) => p.status !== 'REJECTED');

  return (
    <article
      id={ideaAnchor(idea)}
      tabIndex={-1}
      aria-label={idea.title}
      data-testid="month-idea"
      data-idea={idea.id}
      className="flex scroll-mt-[12px] flex-col gap-[16px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px] mobile:p-[16px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <h3 className="text-[16px] font-[600]">
          {at.format('dddd DD/MM/YYYY')}
          <span className="ms-[8px] text-[14px] font-[400] text-textItemBlur">{at.format('HH:mm')}</span>
        </h3>
        {approved > 0 ? (
          <span className="k-sticker k-sticker-ok" data-testid="month-idea-status">
            {approved === going ? 'Approved' : `${approved} of ${going} approved`}
          </span>
        ) : (
          doubts.length > 0 && !checked && (
            <span className="k-sticker k-sticker-wait" data-testid="month-idea-status">Needs a yes from you</span>
          )
        )}
      </div>
      {/* on a phone the words run round the picture; opened, each channel's
          own card shows both instead */}
      <div className="flex gap-[20px] mobile:block">
        {!open && <MonthMedia key={lead.id} small idea={idea} post={lead} brandVersion={review.brandVersion} />}
        <div className="flex min-w-0 flex-1 flex-col gap-[12px] mobile:block mobile:space-y-[10px]">
          <span className="flex flex-wrap items-center gap-[6px] text-[13px] text-textItemBlur">
            {shown.map((p) => (
              <img key={p.id} src={`/icons/platforms/${p.platform}.png`} alt={PLATFORMS[p.platform].label} className="h-[20px] w-[20px] rounded-full" />
            ))}
            {!open && shown.length > 1 && `${PLATFORMS[lead.platform].label}’s version`}
          </span>
          {!open && (
            <p className="whitespace-pre-wrap text-[15px] leading-[1.6] [overflow-wrap:anywhere]" data-testid="month-idea-text">
              {approvedWording(lead).text}
            </p>
          )}
          {doubts.length > 0 && (
            <div
              data-testid="month-idea-doubts"
              className="flex clear-both flex-col items-start gap-[10px] rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[10px] text-[14px] leading-[1.5]"
            >
              <span className="font-[600]">We weren’t sure about this one</span>
              <ul className="flex list-disc flex-col gap-[4px] ps-[18px]">
                {doubts.map((doubt) => <li key={doubt}>{doubt}</li>)}
              </ul>
              {checked ? (
                <span>
                  You said this looks right.{' '}
                  <button type="button" className="underline" onClick={() => onChecked(false)} disabled={frozen}>Undo</button>
                </span>
              ) : (
                <PrimarySmallButton testId="month-idea-right" onClick={() => onChecked(true)} disabled={frozen || inUse}>
                  It looks right
                </PrimarySmallButton>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-[10px]">
        {/* words being typed stay on screen, so nothing is left unsaved unseen */}
        <button
          type="button"
          aria-expanded={open}
          data-testid="month-idea-open"
          disabled={open && inUse}
          onClick={() => setOpen(!open)}
          className="min-h-[38px] rounded-full border-[2px] border-newBorder px-[16px] py-[6px] text-[14px] font-[600] leading-[1.4] hover:bg-newBgColorInner disabled:opacity-60"
        >
          {open ? 'Close' : waiting.length ? (going > 1 ? `See or edit ${going === 2 ? 'both' : `all ${going}`}` : 'Edit') : 'See the details'}
        </button>
        {waiting.length > 0 && (
          <SecondaryButton
            testId="month-idea-no"
            disabled={turnDown.busy || frozen || inUse}
            onClick={() => turnDown.run('reject', { method: 'POST' })}
          >
            {turnDown.busy ? 'Turning it down…' : 'Not this one'}
          </SecondaryButton>
        )}
      </div>
      {turnDown.error && <div role="alert" className="text-[14px]">{turnDown.error}</div>}
      {open && cards.map(({ post, props }) => (
        <CaptionCard
          key={post.id}
          week={week}
          {...props}
          media={<MonthMedia idea={idea} post={post} brandVersion={review.brandVersion} />}
          onChanged={onChanged}
        />
      ))}
    </article>
  );
};

// An idea the owner turned down on every channel: why, if they want to say so
// (the next month learns from it), and the way back.
export const TurnedDownIdea: FC<{ idea: MonthIdea; frozen: boolean; onChanged: () => Promise<unknown> }> = ({ idea, frozen, onChanged }) => {
  const { busy, error, run } = useForAllPosts(idea.posts, onChanged);
  return (
    <article
      id={ideaAnchor(idea)}
      tabIndex={-1}
      data-testid="month-turned-down"
      className="flex scroll-mt-[12px] flex-col gap-[12px] rounded-[18px] border border-dashed border-newBorder p-[16px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <span className="min-w-0 flex-1 text-[14px] leading-[1.5]">
          <span className="font-[600]">{idea.title}</span>
          <span className="ms-[8px] text-textItemBlur">{newDayjs(idea.date).format('ddd DD/MM/YYYY')}</span>
        </span>
        <SecondaryButton testId="month-idea-back" disabled={busy || frozen} onClick={() => run('restore', { method: 'POST' })}>
          {busy ? 'Saving…' : 'Bring back'}
        </SecondaryButton>
      </div>
      <div role="group" aria-label="Why didn’t this one work? (optional)" className="flex flex-wrap items-center gap-[8px]">
        <span className="text-[13px] text-textItemBlur">What was wrong with it? (optional)</span>
        {REJECT_REASONS.map((r) => {
          const chosen = idea.posts.every((p) => p.rejectReason === r.key);
          return (
            <button
              key={r.key}
              type="button"
              aria-pressed={chosen}
              disabled={busy || frozen}
              onClick={() => run('reject-reason', { method: 'PUT', body: JSON.stringify({ reason: r.key }) })}
              className={clsx(
                'h-[32px] rounded-full border px-[12px] text-[13px] disabled:opacity-60',
                chosen ? 'border-btnPrimary bg-btnPrimary text-white' : 'border-newBorder hover:bg-newBgColorInner'
              )}
            >
              {r.label}
            </button>
          );
        })}
      </div>
      {error && <div role="alert" className="text-[14px]">{error}</div>}
    </article>
  );
};
