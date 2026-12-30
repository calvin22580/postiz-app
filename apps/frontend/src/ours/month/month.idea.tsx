'use client';
// OURS: one idea of a hands-off month: its picture or video, its words, and
// what the owner can do with it. Each channel's own version opens underneath
// as the same card the weekly posts use.
import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { REJECT_REASONS } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useCaptionGraphic } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { listOf } from '@gitroom/frontend/ours/results/results.hooks';
import { approvedState, approvedWording, type CaptionWeek } from '@gitroom/frontend/ours/captions/captions.hooks';
import type { useReview } from '@gitroom/frontend/ours/captions/captions.page';
import {
  CaptionCard,
  PLATFORMS,
  PrimarySmallButton,
  SecondaryButton,
} from '@gitroom/frontend/ours/captions/caption.card';
import { type MonthIdea, type MonthPost, useMonthVideo } from '@gitroom/frontend/ours/month/month.hooks';
import { MonthPhotoPicker, photoButton } from '@gitroom/frontend/ours/month/month.photo';
import { usePhotos } from '@gitroom/frontend/ours/photos/photos.hooks';

export const ideaAnchor = (idea: Pick<MonthIdea, 'id'>) => `month-${idea.id}`;
export const waitingPosts = (idea: MonthIdea) => idea.posts.filter((p) => p.status === 'PENDING_APPROVAL');
// approved, and since then back in the calendar's drafts, deleted there (its
// channel may have been removed) or failed: it won't go out
const OFF = {
  draft: { title: 'This is back in your drafts', detail: 'It won’t go out unless you schedule it again. ', link: 'Change it in your calendar' },
  failed: { title: 'Didn’t go out', detail: 'Something went wrong when it was due. ', link: 'Open it in your calendar' },
  deleted: { title: 'Deleted in your calendar', detail: 'It won’t go out.', link: '' },
};
const offAs = (post: MonthPost) =>
  post.status === 'APPROVED' ? (Object.keys(OFF) as (keyof typeof OFF)[]).find((state) => approvedState(post).state === state) : undefined;
export const isOffCalendar = (post: MonthPost) => !!offAs(post);
// how a number of them is put
export const offLabel = (posts: MonthPost[]) => (posts.every((p) => offAs(p) === 'failed') ? 'didn’t go out' : 'off your calendar');
// one about a channel's own wording says which channel
export const doubtsOf = (idea: MonthIdea) => [
  ...new Set([
    ...waitingPosts(idea).flatMap((p) => p.madeWrong),
    ...idea.doubts,
    ...waitingPosts(idea).flatMap((p) => p.doubts.map((d) => (idea.posts.length > 1 ? `${PLATFORMS[p.platform].label}: ${d}` : d))),
  ]),
];
// the post that stands for its idea: the first one still going out
export const leadOf = (idea: MonthIdea) => idea.posts.find((p) => p.status !== 'REJECTED') || idea.posts[0];

// changes whenever the picture would: the profile, the brand kit or a photo
const pictureVersion = (post: MonthPost, brandVersion: string | null) =>
  brandVersion === null
    ? null
    : [post.graphic.profileVersion, post.graphic.brandVersion, post.graphic.photo?.id, post.graphic.photo?.version, post.graphic.photosVersion, brandVersion].join('-');

const shapeOf = (post: MonthPost) => `${post.graphic.size?.width || 4} / ${post.graphic.size?.height || 5}`;

// What it shows now: the owner may have put a photo of theirs on it. Once
// approved it's what was attached, whatever became of the photo since.
export const formatOf = (idea: Pick<MonthIdea, 'format'>, post: MonthPost) => {
  if (post.status === 'APPROVED' && post.graphic.path) return /\.mp4$/i.test(post.graphic.path) ? 'video' : 'picture';
  return post.graphic.photo ? 'picture' : idea.format;
};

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
  const format = formatOf(idea, post);
  // once approved, the picture that was attached (a video is shown as a still)
  const attached = post.status === 'APPROVED' && format === 'picture' ? post.graphic.path : null;
  const { data: drawn, error } = useCaptionGraphic(post.id, attached || format === 'text' ? null : pictureVersion(post, brandVersion));
  const data = attached || drawn;
  return (
    <span
      className="relative flex w-full items-center justify-center overflow-hidden rounded-[8px] border border-newBorder bg-newBgColor"
      style={{ aspectRatio: format === 'picture' ? shapeOf(post) : '4 / 5' }}
    >
      {data ? (
        <img src={data} alt="" className={clsx('h-full w-full', post.graphic.photo ? 'object-cover' : format === 'video' ? 'object-cover object-top' : 'object-contain')} />
      ) : format === 'text' || error ? (
        <>
          <span className="line-clamp-5 p-[8px] text-center text-[12px] leading-[1.35] mobile:hidden">{idea.title}</span>
          {/* no room for words on a phone */}
          <span className="hidden text-textItemBlur mobile:block"><WordsIcon /></span>
        </>
      ) : (
        <span className="h-full w-full animate-pulse bg-newBgLineColor" />
      )}
      {format === 'video' && (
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
  const format = formatOf(idea, post);
  const video = format === 'video';
  const version = pictureVersion(post, brandVersion);
  // once approved, what was attached to the post
  const attached = post.status === 'APPROVED' ? post.graphic.path : null;
  const { data: still, error } = useCaptionGraphic(post.id, (attached && !video) || format === 'text' ? null : version);
  const { data: film, error: filmError, isValidating, mutate: tryAgain } = useMonthVideo(post.id, playing && !attached ? version : null);
  if (format === 'text') return null;
  const src = attached || film;
  const failed = !!filmError && !isValidating;
  const making = playing && !src && !failed;
  const picture = video ? 'video' : 'picture';
  // a photo of the owner's keeps its own shape, as it will in the post
  const ownShape = !!post.graphic.photo && !!(still || attached);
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
        style={{ aspectRatio: video ? '9 / 16' : ownShape ? undefined : shapeOf(post) }}
      >
        {video && src && big ? (
          <video src={src} controls muted playsInline autoPlay={!attached} preload="metadata" className="h-full w-full object-contain" />
        ) : still || (attached && !video) ? (
          <img src={still || attached || ''} alt={video ? '' : `Picture for “${idea.title}”`} className={ownShape ? 'w-full' : 'h-full w-full object-contain'} />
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
              if (failed) void tryAgain();
            }}
            disabled={making}
            aria-label={`Play the ${name}`}
            className="absolute inset-0 flex items-end justify-end p-[8px]"
          >
            <span className={clsx('flex h-[36px] w-[36px] items-center justify-center rounded-full bg-black/70 text-white', making && 'animate-pulse')}>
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
          {failed ? 'We couldn’t make the video. Press play to try again.' : making ? 'Making your video. This can take half a minute.' : 'Short video, no sound'}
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

// a change to the whole idea, kept apart from what each post's own card says
// it is doing, so neither lets go of the other's
const holdOf = (idea: MonthIdea) => `idea:${idea.id}`;

// Turning an idea down, or bringing it back, is the same for all its channels.
// Until it's done, none of them can be approved with the rest.
const useForAllPosts = (idea: MonthIdea, posts: MonthPost[], review: Review, onChanged: () => Promise<unknown>, setError: (problem: string | null) => void) => {
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const run = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    review.reportActivity(holdOf(idea), { saving: true, typed: false });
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
      review.reportActivity(holdOf(idea), null);
      setBusy(false);
    }
  };
  return { busy, run };
};

export const IdeaCard: FC<{
  idea: MonthIdea;
  week: Pick<CaptionWeek, 'demo' | 'demoRewrites'>;
  review: Review;
  // the posts whose time hasn't passed
  inTime: (post: MonthPost) => boolean;
  // the owner looked at what we weren't sure about, and said yes
  checked: boolean;
  onChecked: (yes: boolean) => void;
  // why none of its posts can be approved yet
  approveLater?: string;
  // it only goes on the calendar once the owner's paid plan has started
  afterTrial: boolean;
  onChanged: () => Promise<unknown>;
  // why the last change to all its posts didn't work
  problem?: string | null;
  onProblem: (problem: string | null) => void;
}> = ({ idea, week, review, inTime, checked, onChecked, approveLater, afterTrial, onChanged, problem, onProblem }) => {
  const [open, setOpen] = useState(false);
  const lead = leadOf(idea);
  const waiting = waitingPosts(idea);
  const approved = idea.posts.filter((p) => p.status === 'APPROVED').length;
  const going = waiting.length + approved;
  const doubts = waiting.length ? doubtsOf(idea) : [];
  // the words shown are the ones we weren't sure about, when that's the doubt
  const doubted = waiting.filter((p) => p.doubts.length || p.madeWrong.length);
  const wordings = doubted.length ? doubted : [lead];
  const canTurnDown = waiting.filter(inTime);
  const turnDown = useForAllPosts(idea, canTurnDown, review, onChanged, onProblem);
  // said yes to, for once the paid plan has started
  const ahead = idea.posts.filter((p) => p.approvedAhead);
  const takeBack = useForAllPosts(idea, ahead, review, onChanged, onProblem);
  // the posts a photo of the owner's can still go on
  const { data: photos } = usePhotos();
  const canHavePhoto = canTurnDown.filter((p) => !p.approvedAhead);
  const changePhoto = useForAllPosts(idea, canHavePhoto, review, onChanged, onProblem);
  const [picking, setPicking] = useState(false);
  const cards = idea.posts.map((post) => ({ post, props: review.cardProps(post) }));
  const frozen = cards.some(({ props }) => props.approvingAll || props.locked);
  const changing = !!review.activity[holdOf(idea)];
  const inUse = changing || idea.posts.some((p) => review.activity[p.id]);
  const at = newDayjs(lead.status === 'APPROVED' ? approvedState(lead).at : lead.scheduledFor);
  const shown = idea.posts.filter((p) => p.status !== 'REJECTED');
  const offPosts = idea.posts.filter(isOffCalendar);
  const off = offPosts.length;
  // approved ones that something they told us since makes wrong
  const approvedWrong = idea.posts.filter((p) => p.status === 'APPROVED' && p.madeWrong.length);
  const wrong = [...new Set(approvedWrong.flatMap((p) => p.madeWrong))];
  const goingOut = approvedWrong.filter((p) => !isOffCalendar(p));
  // the one there is something to do about comes first
  const offWords = OFF[(['draft', 'failed'] as const).find((state) => offPosts.some((p) => offAs(p) === state)) || 'deleted'];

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
        {off > 0 ? (
          <span className="k-sticker k-sticker-wait" data-testid="month-idea-status">
            {off !== going ? `${off} of ${going} ${offLabel(offPosts)}` : offLabel(offPosts) === 'didn’t go out' ? 'Didn’t go out' : 'Off your calendar'}
          </span>
        ) : approved > 0 ? (
          <span className="k-sticker k-sticker-ok" data-testid="month-idea-status">
            {approved === going ? 'Approved' : `${approved} of ${going} approved`}
          </span>
        ) : (
          doubts.length > 0 && !checked && !approveLater && (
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
            {!open && shown.length > 1 && wordings.length === 1 && `${PLATFORMS[wordings[0].platform].label}’s version`}
          </span>
          {!open && wordings.map((post) => (
            <p key={post.id} className="whitespace-pre-wrap text-[15px] leading-[1.6] [overflow-wrap:anywhere]" data-testid="month-idea-text">
              {wordings.length > 1 && <span className="block text-[13px] text-textItemBlur">{PLATFORMS[post.platform].label}’s version</span>}
              {approvedWording(post).text}
            </p>
          ))}
          {(off > 0 || wrong.length > 0) && (
            <div
              data-testid="month-idea-off"
              className="flex clear-both flex-col items-start gap-[10px] rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[10px] text-[14px] leading-[1.5]"
            >
              <span className="font-[600]">
                {goingOut.length
                  ? `What you told us makes this wrong, and it’s still going out${off ? ` on ${listOf(goingOut.map((p) => PLATFORMS[p.platform].label))}` : ''}`
                  : wrong.length ? 'We took this off your calendar' : offWords.title}
              </span>
              {wrong.map((why) => <p key={why}>{why}</p>)}
              <span>
                {goingOut.length ? 'We couldn’t take it off for you. ' : offWords.detail}
                {(goingOut.length > 0 || offWords.link) && (
                  <Link href="/launches" className="underline">{goingOut.length ? 'Change or remove it in your calendar' : offWords.link}</Link>
                )}
              </span>
            </div>
          )}
          {doubts.length > 0 && (
            <div
              data-testid="month-idea-doubts"
              className="flex clear-both flex-col items-start gap-[10px] rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[10px] text-[14px] leading-[1.5]"
            >
              <span className="font-[600]">
                {waiting.some((p) => p.madeWrong.length) ? 'What you told us changes this one' : 'We weren’t sure about this one'}
              </span>
              <ul className="flex list-disc flex-col gap-[4px] ps-[18px]">
                {doubts.map((doubt) => <li key={doubt}>{doubt}</li>)}
              </ul>
              {checked ? (
                <span>
                  You said this looks right.{' '}
                  <button type="button" className="underline" onClick={() => onChecked(false)} disabled={frozen}>Undo</button>
                </span>
              ) : !approveLater && (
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
          className="min-h-[38px] rounded-[10px] border-[2px] border-newBorder px-[16px] py-[6px] text-[14px] font-[600] leading-[1.4] hover:bg-newBgColorInner disabled:opacity-60"
        >
          {open ? 'Close' : waiting.length ? (going > 1 ? `See or edit ${going === 2 ? 'both' : `all ${going}`}` : 'Edit') : 'See the details'}
        </button>
        {photos?.on && canHavePhoto.length > 0 && (
          <SecondaryButton
            testId="month-idea-photo"
            disabled={frozen || inUse}
            expanded={picking}
            onClick={() => setPicking(!picking)}
          >
            {picking ? 'Close your photos' : photoButton(idea, canHavePhoto.some((p) => p.graphic.photo))}
          </SecondaryButton>
        )}
        {canTurnDown.length > 0 && (
          <SecondaryButton
            testId="month-idea-no"
            disabled={turnDown.busy || frozen || inUse}
            onClick={() => turnDown.run('reject', { method: 'POST' })}
          >
            {turnDown.busy ? 'Turning it down…' : 'Not this one'}
          </SecondaryButton>
        )}
      </div>
      {picking && canHavePhoto.length > 0 && (
        <MonthPhotoPicker
          idea={idea}
          posts={canHavePhoto}
          disabled={frozen || inUse}
          saving={changePhoto.busy}
          onChoose={(photoId) => changePhoto.run('photo', { method: 'PUT', body: JSON.stringify({ photoId }) })}
          onAdding={(adding) => review.reportActivity(holdOf(idea), adding ? { saving: true, typed: false } : null)}
          onChanged={onChanged}
        />
      )}
      {ahead.length > 0 && (
        <p className="text-[14px] leading-[1.5] text-textItemBlur" data-testid="month-idea-ahead">
          It goes on your calendar once your paid plan has started.{' '}
          <button type="button" className="text-newTextColor underline disabled:opacity-60" disabled={takeBack.busy || frozen || inUse} onClick={() => takeBack.run('take-back', { method: 'POST' })}>
            {takeBack.busy ? 'Taking it back…' : 'Take back your yes to change it'}
          </button>
        </p>
      )}
      {problem && <div role="alert" className="text-[14px]">{problem}</div>}
      {open && cards.map(({ post, props }) => (
        <CaptionCard
          key={post.id}
          week={week}
          {...props}
          locked={props.locked || changing}
          approveLater={approveLater}
          afterTrial={afterTrial}
          media={<MonthMedia idea={idea} post={post} brandVersion={review.brandVersion} />}
          onChanged={onChanged}
        />
      ))}
    </article>
  );
};

// An idea the owner turned down on every channel: why, if they want to say so
// (the next month learns from it), and the way back.
export const TurnedDownIdea: FC<{
  idea: MonthIdea;
  review: Review;
  frozen: boolean;
  onChanged: () => Promise<unknown>;
  problem?: string | null;
  onProblem: (problem: string | null) => void;
}> = ({ idea, review, frozen, onChanged, problem, onProblem }) => {
  const { busy, run } = useForAllPosts(idea, idea.posts, review, onChanged, onProblem);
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
      {problem && <div role="alert" className="text-[14px]">{problem}</div>}
    </article>
  );
};
