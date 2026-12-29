'use client';
// OURS: "Your month", the hands-off month screen: four weeks of posts, written
// with their pictures and videos, for the owner to look through once and
// approve together. What could be out of date or speaks for them is on one
// short list, what our fact check wasn't sure about needs its own yes, and
// what we held back says why. Each post is approved through the weekly posts'
// own endpoint, one at a time, exactly as the owner saw it.
import { FC, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSWRConfig } from 'swr';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { isBusinessSwitchedRefusal, useCaptionChannels } from '@gitroom/frontend/ours/captions/captions.hooks';
import {
  ApproveAll,
  BatchNotice,
  BatchProgressNotice,
  LoadingState,
  Notice,
  PrimaryButton,
  Shell,
  useBatch,
  useReview,
  WherePostsGo,
} from '@gitroom/frontend/ours/captions/captions.page';
import { PLATFORMS } from '@gitroom/frontend/ours/captions/caption.card';
import {
  BusinessSwitchedError,
  profileNavigation,
  readError,
  useBusinessProfile,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { BRAND_KIT_KEY } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { BrandKitPanel } from '@gitroom/frontend/ours/graphics/brand.kit.panel';
import { PhotosPanel } from '@gitroom/frontend/ours/photos/photos.panel';
import { UkDatesPanel } from '@gitroom/frontend/ours/seasonal/uk.dates.panel';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';
import { listOf } from '@gitroom/frontend/ours/results/results.hooks';
import { isMonthResponse, type Month, MONTH_POLL_MS, type MonthChannels, type MonthIdea, monthKey, type MonthPost, type MonthResponse, useMonth } from '@gitroom/frontend/ours/month/month.hooks';
import { doubtsOf, formatOf, IdeaCard, ideaAnchor, isOffCalendar, leadOf, MonthThumb, offLabel, TurnedDownIdea, waitingPosts } from '@gitroom/frontend/ours/month/month.idea';
import { NewsPanel } from '@gitroom/frontend/ours/month/month.news';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// calendar dates (YYYY-MM-DD), not instants
const shortDay = (date: string) => newDayjs(date).format('DD/MM/YYYY');
const longDay = (date: string) => newDayjs(date).format('dddd DD/MM/YYYY');
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const Card: FC<{ title: string; testId?: string; children: ReactNode }> = ({ title, testId, children }) => (
  <section className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[20px] mobile:p-[16px]" data-testid={testId}>
    <h2 className="text-[18px] font-[600]">{title}</h2>
    {children}
  </section>
);

// Four rows of seven days, so the whole month is seen at once.
const MonthAtAGlance: FC<{ month: Month; brandVersion: string | null }> = ({ month, brandVersion }) => {
  const days = Array.from({ length: 28 }, (_, i) => newDayjs(month.monthStart).add(i, 'day'));
  return (
    <div className="grid grid-cols-7 gap-[8px] mobile:gap-[4px]" data-testid="month-at-a-glance">
      {WEEKDAYS.map((day) => (
        <span key={day} className="text-[12px] text-textItemBlur" aria-hidden="true">{day}</span>
      ))}
      {days.map((day, i) => {
        const ideas = month.ideas.filter((x) => x.date === day.format('YYYY-MM-DD') && x.posts.some((p) => p.status !== 'REJECTED'));
        const label = <span className="text-[12px] tabular-nums text-textItemBlur">{day.format(i === 0 || day.date() === 1 ? 'DD/MM' : 'D')}</span>;
        return (
          <span key={i} className="flex min-w-0 flex-col gap-[4px]" aria-hidden={!ideas.length}>
            {label}
            {ideas.map((idea) => {
              const approved = idea.posts.every((p) => p.status !== 'PENDING_APPROVAL' && !isOffCalendar(p));
              return (
                <a
                  key={idea.id}
                  href={`#${ideaAnchor(idea)}`}
                  aria-label={`${longDay(idea.date)}: ${idea.title}${approved ? ', approved' : ''}`}
                  className={clsx('rounded-[8px]', approved && 'opacity-60')}
                >
                  <MonthThumb idea={idea} brandVersion={brandVersion} />
                </a>
              );
            })}
          </span>
        );
      })}
    </div>
  );
};

// What the owner is asked to run an eye over: it may have changed since they
// told us, or it is us speaking in their name.
const CHECKS: { title: string; of: (idea: MonthIdea) => string[]; named?: boolean }[] = [
  // a price or a date is a line from a post, so it also says which one
  { title: 'Prices', of: (idea) => idea.prices, named: true },
  { title: 'News and dates', of: (idea) => idea.dates, named: true },
  { title: 'Facts we added', of: (idea) => idea.added },
  { title: 'Advice in your name', of: (idea) => (idea.advice ? [idea.advice] : []) },
];

const QuickCheck: FC<{ ideas: MonthIdea[] }> = ({ ideas }) => {
  const lists = CHECKS.map(({ title, of, named }) => ({
    title,
    named,
    lines: ideas.flatMap((idea) => of(idea).map((line) => ({ idea, line }))),
  })).filter(({ lines }) => lines.length);
  if (!lists.length) return null;
  return (
    <Card title="Run your eye over these" testId="month-quick-check">
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        These are the likeliest to be out of date, or they didn’t come from you.{' '}
        One yes at the end covers them and everything else.
      </p>
      {lists.map(({ title, named, lines }) => (
        <div key={title} className="flex flex-col gap-[6px]">
          <h3 className="text-[14px] font-[600]">{title}</h3>
          <ul className="flex flex-col">
            {lines.map(({ idea, line }) => (
              <li key={`${idea.id}:${line}`} className="border-t border-newBorder first:border-t-0">
                <a href={`#${ideaAnchor(idea)}`} className="flex gap-[12px] py-[8px] text-[14px] leading-[1.5] hover:underline">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {line}
                    {named && line !== idea.title && <span className="block text-[13px] text-textItemBlur">{idea.title}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums text-textItemBlur">{newDayjs(idea.date).format('ddd DD/MM')}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
};

// The page scrolls with the window, so the bar is fixed to it, in line with
// the posts: past the menu on a computer, the whole width on a phone.
// It grows with what it has to say, so the page keeps that much room below.
// On anything narrower than a wide window it sits above the Help button.
const Bar: FC<{ onHeight: (height: number) => void; children: ReactNode }> = ({ onHeight, children }) => {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!bar.current) return;
    const page = document.documentElement.style;
    const measure = () => {
      const height = bar.current?.offsetHeight || 0;
      onHeight(height);
      // so that anything else fixed to the bottom of the window can sit above it
      page.setProperty('--ours-bottom-bar', `${height}px`);
    };
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(bar.current);
    return () => {
      resizeObserver.disconnect();
      page.removeProperty('--ours-bottom-bar');
    };
  }, [onHeight]);
  return (
    <div ref={bar} className="pointer-events-none fixed bottom-0 end-[12px] start-[100px] z-[10] px-[40px] pb-[12px] tablet:pb-[72px] mobile:end-[8px] mobile:start-[8px] mobile:px-[8px]">
      <div
        className="pointer-events-auto mx-auto flex max-h-[60vh] max-w-[820px] flex-wrap items-center justify-between gap-[10px] overflow-y-auto rounded-[18px] border border-newBorder bg-newBgColorInner px-[20px] py-[14px] shadow-menu mobile:px-[16px]"
        data-testid="month-bar"
      >
        {children}
      </div>
    </div>
  );
};

const HeldBack: FC<{ month: Month }> = ({ month }) => {
  if (!month.held.length && !month.questions.length && !month.droppedCount) return null;
  return (
    <Card title="What we held back, and why" testId="month-held">
      {month.held.length > 0 && (
        <ul className="flex flex-col">
          {month.held.map(({ what, needs }) => (
            <li key={what} className="flex flex-col gap-[2px] border-t border-newBorder py-[10px] text-[14px] leading-[1.5] first:border-t-0 first:pt-0">
              <span className="font-[600]">{what}</span>
              <span className="text-textItemBlur">{needs}</span>
            </li>
          ))}
        </ul>
      )}
      {month.droppedCount > 0 && (
        <p className="text-[14px] leading-[1.6]" data-testid="month-dropped">
          We {month.held.length > 0 && 'also '}left out {count(month.droppedCount, 'post')} that didn’t pass our checks: a detail we couldn’t find in your business profile, or a channel’s own limits.
        </p>
      )}
      {month.questions.length > 0 && (
        <div className="flex flex-col gap-[6px]">
          <h3 className="text-[14px] font-[600]">Only you know these</h3>
          <ul className="flex list-disc flex-col gap-[4px] ps-[18px] text-[14px] leading-[1.5]">
            {month.questions.map((question) => <li key={question}>{question}</li>)}
          </ul>
        </div>
      )}
      <p className="text-[14px] leading-[1.6]">
        Add what’s missing to your <Link href="/business-profile" className="underline">business profile</Link> and your next month can use them.
      </p>
    </Card>
  );
};

const MonthPosts: FC<{
  month: Month;
  org: string;
  now?: MonthResponse['others'][number];
  writingNext: boolean;
  onShowMonth: (monthId: string) => void;
  availability: ReturnType<typeof useCaptionChannels>;
  batch: ReturnType<typeof useBatch>;
  onChanged: () => Promise<unknown>;
  onSwitched: () => void;
  typedOpen: { current: number };
  onBarHeight: (height: number) => void;
  onAddingPhotos: (adding: boolean) => void;
}> = ({ month, org, now, writingNext, onShowMonth, availability, batch, onChanged, onSwitched, typedOpen, onBarHeight, onAddingPhotos }) => {
  const posts = month.ideas.flatMap((idea) => idea.posts);
  const checkingNews = month.news[0]?.status === 'WRITING';
  const review = useReview({ captions: posts, availability, batch, typedOpen });
  // posts we weren't sure about that the owner says are right, by the version
  // they saw: a change since, or news that makes it wrong, asks again
  const [right, setRight] = useState<Record<string, string | null>>({});
  const seen = (p: MonthPost) => [p.version, ...p.madeWrong].join('\n');
  // what went wrong with an idea, kept here because turning it down or bringing
  // it back moves it to its other card
  const [problems, setProblems] = useState<Record<string, string | null>>({});
  const problemOf = (idea: MonthIdea) => ({
    problem: problems[idea.id],
    onProblem: (problem: string | null) => setProblems((all) => ({ ...all, [idea.id]: problem })),
  });
  const saidRight = (idea: MonthIdea) => waitingPosts(idea).every((p) => right[p.id] === seen(p));

  const inTime = (p: { scheduledFor: string }) => new Date(p.scheduledFor).getTime() > Date.now() + month.minLeadMs;
  const waitingIn = (idea: MonthIdea) => waitingPosts(idea).filter(inTime);
  const shown = month.ideas.filter((idea) => idea.posts.length);
  const kept = shown.filter((idea) => idea.posts.some((p) => p.status !== 'REJECTED'));
  const turnedDown = shown.filter((idea) => !kept.includes(idea));
  const waiting = kept.filter((idea) => waitingIn(idea).length);
  // in a free trial, what is after the first week waits for the paid plan
  const afterTrial = (idea: MonthIdea) => !!month.approveTo && idea.date > month.approveTo;
  const unsure = waiting.filter((idea) => doubtsOf(idea).length && !saidRight(idea));
  const sure = waiting.filter((idea) => !unsure.includes(idea));
  const ready = sure.flatMap(waitingIn);
  const forPaidPlan = sure.filter(afterTrial).flatMap(waitingIn).map((p) => p.id);
  const askAgain = waiting.flatMap(waitingIn).filter((p) => p.askAgain).length;
  const offCalendar = kept.filter((idea) => idea.posts.some(isOffCalendar));
  const approved = posts.filter((p) => p.status === 'APPROVED' && !isOffCalendar(p)).length;
  const late = posts.filter((p) => p.status === 'PENDING_APPROVAL' && !inTime(p)).length;
  const videos = kept.filter((idea) => formatOf(idea, leadOf(idea)) === 'video').length;
  const platforms = Array.from(new Set(posts.map((p) => p.platform)));
  // An idea that needed a yes stays where it was until the page is next
  // opened, so nothing moves away while the owner reads or types. One that
  // needs a yes since, because of their news, waits where it is meanwhile.
  const [asked, setAsked] = useState<string[]>([]);
  const newlyAsked = unsure.filter((idea) => !asked.includes(idea.id));
  if (newlyAsked.length && !review.typed) setAsked([...asked, ...newlyAsked.map((idea) => idea.id)]);
  const askedAbout = kept.filter((idea) => asked.includes(idea.id));
  const unsureHere = askedAbout.filter((idea) => unsure.includes(idea)).length;
  const weeks = [0, 1, 2, 3]
    .map((w) => {
      const from = newDayjs(month.monthStart).add(w * 7, 'day').format('YYYY-MM-DD');
      const to = newDayjs(from).add(6, 'day').format('YYYY-MM-DD');
      return { from, to, ideas: kept.filter((idea) => idea.date >= from && idea.date <= to && !askedAbout.includes(idea)) };
    })
    .filter(({ ideas }) => ideas.length);
  // only asked about before the posts when a channel is missing or not picked,
  // and then it stays there, so it doesn't move while the owner chooses
  const [channelsFirst, setChannelsFirst] = useState(false);
  const goes = posts.map(review.destinationFor);
  if (!channelsFirst && review.channels && goes.some((to) => !to || (to.chooseLabel && !to.choice))) setChannelsFirst(true);
  // until the channels are known, there is nothing true to say about them
  const where = review.channels && (
    <WherePostsGo review={review} waiting={posts.filter((p) => p.status === 'PENDING_APPROVAL').length} approvedCount={approved} />
  );
  const card = (idea: MonthIdea) => (
    <IdeaCard
      key={idea.id}
      idea={idea}
      week={{ demo: month.demo, demoRewrites: false }}
      review={review}
      inTime={inTime}
      checked={saidRight(idea)}
      onChecked={(yes) =>
        setRight((all) => ({ ...all, ...Object.fromEntries(waitingPosts(idea).map((p) => [p.id, yes ? seen(p) : null])) }))}
      approveLater={
        checkingNews
          ? 'We’re checking this against what you told us. You can approve it in a minute or two.'
          : undefined
      }
      afterTrial={afterTrial(idea)}
      onChanged={onChanged}
      {...problemOf(idea)}
    />
  );

  return (
    <>
      <p className="text-[16px] leading-[1.6]" data-testid="month-summary">
        {count(kept.length, 'idea')} for {listOf(platforms.map((p) => PLATFORMS[p].label))}, {count(posts.filter((p) => p.status !== 'REJECTED').length, 'post')} in all
        {videos > 0 && `, ${videos} with a short video`}. Nothing goes out until you approve it.
      </p>
      {month.demo && (
        <Notice tone="demo" testId="month-demo">
          These are sample posts made from templates and your business profile, without AI.
        </Notice>
      )}
      {month.doubts.length > 0 && (
        <Notice tone="demo" testId="month-doubts">
          {month.doubts.map((doubt) => <p key={doubt}>{doubt}</p>)}
        </Notice>
      )}
      {month.approveTo && (
        <Notice tone="demo" testId="month-trial">
          You can approve your whole month now. The first week, up to {shortDay(month.approveTo)}, goes on your calendar straight away. The rest goes
          on your calendar once your paid plan has started. If you cancel before then, the rest doesn’t go out.
        </Notice>
      )}
      {askAgain > 0 && (
        <Notice tone="demo" testId="month-ask-again">
          {count(askAgain, 'post')} {askAgain === 1 ? 'needs' : 'need'} your yes again, because something changed after you approved {askAgain === 1 ? 'it' : 'them'}: the
          words, a photo, your colours, your business profile or something you told us.
        </Notice>
      )}
      <MonthAtAGlance month={month} brandVersion={review.brandVersion} />
      <NewsPanel month={month} org={org} now={now} onShowMonth={onShowMonth} frozen={batch.busy || batch.reloadFailed} writingNext={writingNext} onChanged={onChanged} onSwitched={onSwitched} />
      {availability.error && (
        <Notice testId="month-channels-error">
          We couldn’t check your channels. You can still look through and edit your month.{' '}
          <button type="button" className="underline" onClick={() => void availability.mutate()}>
            Retry channels
          </button>
        </Notice>
      )}
      {channelsFirst && where}
      <QuickCheck ideas={waiting} />
      {askedAbout.length > 0 && (
        <section className="flex flex-col gap-[12px]" data-testid="month-unsure">
          <h2 className="text-[18px] font-[600]">
            {!unsureHere ? 'You’ve looked at these' : unsureHere === 1 ? 'One needs a yes from you' : `${unsureHere} need a yes from you`}
          </h2>
          {askedAbout.map(card)}
        </section>
      )}
      {weeks.map(({ from, to, ideas }, i) => (
        <section key={from} className="flex flex-col gap-[12px]" data-testid="month-week">
          <h2 className="mt-[8px] text-[18px] font-[600]">
            {shortDay(from)} to {shortDay(to)}
          </h2>
          {ideas.map(card)}
        </section>
      ))}
      {late > 0 && (
        <Notice testId="month-late">
          {count(late, 'post')} {late === 1 ? 'has' : 'have'} passed {late === 1 ? 'its' : 'their'} time, so {late === 1 ? 'it' : 'they'} won’t go out.
        </Notice>
      )}
      <HeldBack month={month} />
      {turnedDown.length > 0 && (
        <section className="flex flex-col gap-[12px]" data-testid="month-turned-down-list">
          <h2 className="text-[18px] font-[600]">Turned down</h2>
          {turnedDown.map((idea) => (
            <TurnedDownIdea key={idea.id} idea={idea} review={review} frozen={batch.busy || batch.reloadFailed} onChanged={onChanged} {...problemOf(idea)} />
          ))}
        </section>
      )}
      {!channelsFirst && where}
      <PhotosPanel forMonth="next" onChanged={onChanged} onAdding={onAddingPhotos} />
      <BrandKitPanel onSaved={onChanged} onBusy={review.setKitSaving} locked={review.kitLocked} />
      <Bar onHeight={onBarHeight}>
        <span className="text-[15px] font-[600]">
          {waiting.length
            ? [approved > 0 && `${count(approved, 'post')} approved`, ready.length > 0 && (approved ? `${ready.length} ready` : `${count(ready.length, 'post')} ready`)].filter(Boolean).join(' · ')
            : approved
              ? `That’s your month. ${count(approved, 'post')} approved.`
              : 'Nothing is waiting for you.'}
          {unsure.length > 0 && (
            <>
              {(approved > 0 || ready.length > 0) && ' · '}
              <a href={`#${ideaAnchor(unsure[0])}`} className="underline">{count(unsure.length, 'idea')} {unsure.length === 1 ? 'needs' : 'need'} a yes from you</a>
            </>
          )}
          {offCalendar.length > 0 && (
            <>
              {waiting.length ? ' · ' : ' '}
              <a href={`#${ideaAnchor(offCalendar[0])}`} className="underline">{count(offCalendar.length, 'idea')} {offLabel(offCalendar.flatMap((idea) => idea.posts.filter(isOffCalendar)))}</a>
            </>
          )}
        </span>
        {batch.progress && <span className="text-[14px]">Keep this page open until it’s done. A post with a video takes a little longer.</span>}
        {review.channels && review.manualOnly && ready.length > 0 && !review.channels.realEnabled ? (
          <span className="text-[14px]" data-testid="month-cant-schedule">You can’t schedule these from here yet. Copy any you like into a new post in your calendar.</span>
        ) : review.channels && review.manualOnly && ready.length > 0 ? (
          <Link href="/launches" className="flex min-h-[38px] items-center self-start rounded-[10px] bg-btnPrimary px-[18px] py-[6px] text-[14px] font-[600] text-white">
            Connect your channels to schedule them
          </Link>
        ) : checkingNews ? (
          <span className="text-[14px]">Checking them against what you told us. You can approve them in a minute or two.</span>
        ) : (
          <ApproveAll
            batch={batch}
            waiting={ready}
            captions={posts}
            destinationFor={review.destinationFor}
            brandVersion={review.brandVersion}
            typed={review.typed}
            saving={review.saving}
            label={(n) => (n === posts.length ? 'Approve the month' : `Approve ${count(n, 'post')}`)}
            dayFormat="ddd DD/MM"
            note={(going) => {
              const later = going.filter((c) => forPaidPlan.includes(c.id)).length;
              if (!later) return '';
              return `${later === going.length ? (later === 1 ? 'It goes' : 'They go') : `${later} of them ${later === 1 ? 'goes' : 'go'}`} on your calendar once your paid plan has started.`;
            }}
          />
        )}
        {!waiting.length && approved > 0 && (
          <Link href="/launches" className="self-start text-[14px] underline">See them in your calendar</Link>
        )}
      </Bar>
    </>
  );
};

// Which channels the next month is for. Nothing to choose unless more are
// connected than one month covers.
const ForChannels: FC<{ channels: MonthChannels; picked: MonthChannels['chosen']; onPick: (picked: MonthChannels['chosen']) => void }> = ({
  channels: { connected, chosen, atMost },
  picked,
  onPick,
}) => {
  if (connected.length <= atMost) {
    return (
      <p className="text-[15px] leading-[1.6]" data-testid="month-for">
        It will be for {listOf(chosen.map((p) => PLATFORMS[p].label))}.
        {!connected.length && (
          <>
            {' '}If yours are different, <Link href="/launches" className="underline">connect your channels</Link> first and we’ll write for those.
          </>
        )}
      </p>
    );
  }
  const full = picked.length >= atMost;
  return (
    <div role="group" aria-label="Which channels is it for?" className="flex flex-col gap-[8px]" data-testid="month-for">
      <span className="text-[15px] font-[600]">Which channels is it for?</span>
      <div className="flex flex-wrap gap-[8px]">
        {connected.map((p) => {
          const on = picked.includes(p);
          return (
            <button
              key={p}
              type="button"
              aria-pressed={on}
              disabled={!on && full}
              onClick={() => onPick(connected.filter((x) => (x === p ? !on : picked.includes(x))))}
              className={clsx(
                'flex h-[38px] items-center gap-[8px] rounded-[10px] border pe-[14px] ps-[8px] text-[14px] disabled:opacity-60',
                on ? 'border-btnPrimary bg-btnPrimary text-white' : 'border-newBorder enabled:hover:bg-newBgColorInner'
              )}
            >
              <img src={`/icons/platforms/${p}.png`} alt="" className="h-[22px] w-[22px] rounded-full" />
              {PLATFORMS[p].label}
            </button>
          );
        })}
      </div>
      <span className="text-[13px] leading-[1.5] text-textItemBlur">
        {picked.length ? `A month covers up to ${atMost}.${full ? ' Turn one off to pick another.' : ''}` : 'Pick at least one.'}
      </span>
    </div>
  );
};

const StartMonth: FC<{ start: string; usesTemplates: boolean }> = ({ start, usesTemplates }) => (
  <div className="flex flex-col gap-[16px]" data-testid="month-start">
    <p className="text-[16px] leading-[1.6]">
      Four weeks of posts from your business profile, most with a picture or a short video, worded for each channel they go to.
    </p>
    <ol className="flex flex-col gap-[10px] text-[15px] leading-[1.5]">
      <li><strong>We write it.</strong> It takes a few minutes, and you don’t need to stay.</li>
      <li><strong>You look through it once.</strong> Change or turn down anything you like.</li>
      <li><strong>You say yes, once.</strong> Then every post goes out at its own time. Nothing does before that.</li>
    </ol>
    <p className="text-[14px] leading-[1.6] text-textItemBlur">
      It would start on {longDay(start)}. The more your{' '}
      <Link href="/business-profile" className="text-newTextColor underline">business profile</Link> says, the more it sounds like you.
      {usesTemplates && ' For now it’s made from templates, without AI.'}
    </p>
  </div>
);

const UNSAVED = 'You’ve changed a post and not saved it yet. Save or cancel that first.';

export const MonthPage: FC = () => {
  const profile = useBusinessProfile();
  const profileSwitched = profile.error instanceof BusinessSwitchedError;
  // another month than the latest, when the owner opened it, here or from an
  // email about it
  const asked = useSearchParams()?.get('month') || undefined;
  const [opened, setOpened] = useState(asked);
  const { data, error, isLoading, isValidating, mutate, markSwitched, loadLatest, loaded, nextRead } = useMonth(!profileSwitched, opened);
  const month = data?.month;
  // Read again while their news is being worked on, or the next month is being
  // written while they look at this one. A read that fails leaves the page as
  // it is, with whatever they are typing.
  const writingNext = !!data?.others.some((other) => other.writing);
  const readAgain = month?.status === 'READY' && (writingNext || month.news[0]?.status === 'WRITING' || !!data?.others.some((other) => other.checking));
  const availability = useCaptionChannels(!profileSwitched && !error && month?.status === 'READY');
  const channelSwitched = availability.error instanceof BusinessSwitchedError;
  const switched = profileSwitched || error instanceof BusinessSwitchedError || channelSwitched;
  const fetch = useFetch();
  const { mutate: mutateAll } = useSWRConfig();
  const org = data?.organizationId;
  const { data: features } = usePlanFeatures(org);
  useEffect(() => {
    if (channelSwitched && org) markSwitched(org);
  }, [channelSwitched, org, markSwitched]);

  // As on the weekly posts: after "Approve the month" the posts reload, and
  // words the owner typed stay on screen even if that fails.
  const typedOpen = useRef(0);
  const toaster = useToaster();
  const reload = useCallback(() => {
    void mutateAll(BRAND_KIT_KEY);
    return typedOpen.current > 0 ? loadLatest() : mutate();
  }, [mutate, mutateAll, loadLatest]);
  const reloadForCard = useCallback(() => {
    void mutateAll(BRAND_KIT_KEY);
    return loadLatest();
  }, [mutateAll, loadLatest]);
  const canReload = !switched && (isValidating || !error);
  const batch = useBatch(org, switched ? undefined : month?.id, isValidating, canReload ? reload : undefined, loaded, nextRead);
  // another month takes this one's place on the screen
  const openMonth = (monthId: string) => {
    if (batch.busy) return toaster.show('We’re still approving your posts. Open the other month once that’s done.', 'warning');
    if (typedOpen.current > 0) return toaster.show(UNSAVED, 'warning');
    setOpened(monthId);
  };
  // not while the month is being approved: posts leaving the list would stop it
  const polls = readAgain && !batch.busy;
  useEffect(() => {
    if (!polls) return;
    const timer = setInterval(() => void loadLatest().catch(() => undefined), MONTH_POLL_MS);
    return () => clearInterval(timer);
  }, [polls, loadLatest]);

  const [barHeight, setBarHeight] = useState(0);
  // the month is written with the photos that are there when it starts
  const [addingPhotos, setAddingPhotos] = useState(false);

  // what the owner picked, while there are still channels to choose between
  const [pickedFor, setPickedFor] = useState<{ org: string; platforms: MonthChannels['chosen'] } | null>(null);
  const channels = data?.next?.channels;
  const choosing = channels && channels.connected.length > channels.atMost && pickedFor?.org === org;
  const picked = (choosing && pickedFor?.platforms.filter((p) => channels.connected.includes(p))) || channels?.chosen || [];

  // one start at a time, even from a quick double click
  const writing = useRef(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<{ org: string; text: string } | null>(null);
  const write = async () => {
    if (writing.current || !org) return;
    // the new month takes this one's place on the screen
    if (typedOpen.current > 0) return setStartError({ org, text: UNSAVED });
    writing.current = true;
    setStarting(true);
    setStartError(null);
    try {
      const res = await fetch('/ours/month/write', { method: 'POST', body: JSON.stringify({ organizationId: org, ...(channels?.connected.length ? { platforms: picked } : {}) }) });
      if (!res.ok) {
        if (await isBusinessSwitchedRefusal(res)) return markSwitched(org);
        return setStartError({ org, text: (await readError(res)) || 'We couldn’t start writing your month. Please try again.' });
      }
      const body = await res.json();
      if (!isMonthResponse(body)) throw new Error('load failed');
      if (body.organizationId !== org) return markSwitched(org);
      setOpened(undefined);
      void mutateAll(monthKey(org), body, { revalidate: false });
    } catch {
      // it may have started: what is saved says so. Never sent twice
      setStartError({ org, text: 'We couldn’t confirm that your month started. If it isn’t being written below, try again.' });
      void mutateAll(monthKey(org));
    } finally {
      writing.current = false;
      setStarting(false);
    }
  };

  const heading = (
    <h1 className="k-display text-[28px] mobile:text-[21px] leading-[1.15]" data-testid="month-heading">
      {month && month.status !== 'FAILED' ? `Your month, ${shortDay(month.monthStart)} to ${shortDay(month.lastDay)}` : 'A month of posts, ready for your yes'}
    </h1>
  );

  if (switched) {
    return (
      <Shell>
        <div role="alert" className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="month-switched">
          <h1 className="text-[16px] font-[600]">You switched to another business in another tab or window.</h1>
          <p className="text-[15px] leading-[1.6] text-textItemBlur">Reload this page before making any changes, so everything goes onto the right business.</p>
          <PrimaryButton onClick={() => profileNavigation.reload()}>Reload this page</PrimaryButton>
        </div>
      </Shell>
    );
  }

  // the profile is only needed to start a first month
  if (isLoading || (profile.isLoading && !month)) {
    return (
      <Shell>
        <LoadingState />
      </Shell>
    );
  }

  if (error || (profile.error && !month) || !data) {
    return (
      <Shell>
        <div role="alert" className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="month-error">
          {batch.progress && <BatchProgressNotice progress={batch.progress} />}
          {batch.result && <BatchNotice result={batch.result} dayFormat="ddd DD/MM" />}
          <h1 className="text-[15px]">We couldn’t load your month just now.</h1>
          <PrimaryButton
            onClick={() => {
              void mutate();
              void profile.mutate();
            }}
          >
            Try again
          </PrimaryButton>
        </div>
      </Shell>
    );
  }

  // decided for the free trial by OURS_MONTH_IN_TRIAL
  if (data.enabled && data.afterTrial && !month) {
    return (
      <Shell>
        {heading}
        <p className="text-[16px] leading-[1.6] text-textItemBlur" data-testid="month-after-trial">
          Four weeks of posts, written for you from what you tell us about your business. You can have your first one written once your free trial has become a paid plan. Until then, you can write and schedule your own posts in the calendar.
        </p>
        <Link
          href="/launches"
          className="flex h-[44px] items-center self-start rounded-[10px] bg-btnPrimary px-[20px] text-[15px] font-[500] text-white"
        >
          Open the calendar
        </Link>
      </Shell>
    );
  }

  if (!data.enabled || (profile.data?.profile?.status !== 'READY' && !month)) {
    return (
      <Shell>
        {data.enabled ? heading : <h1 className="k-display text-[28px] leading-[1.15]">This isn’t open yet</h1>}
        <p className="text-[16px] leading-[1.6] text-textItemBlur" data-testid="month-not-yet">
          {data.enabled
            ? 'We write it from your business profile, so tell us about your business first.' +
              (features?.websiteReads ? ' Your website’s address is enough to start.' : ' It takes a few minutes, and you only do it once.')
            : 'You can write and schedule your own posts in the calendar.'}
        </p>
        <Link
          href={data.enabled ? '/business-profile' : '/launches'}
          className="flex h-[44px] items-center self-start rounded-[10px] bg-btnPrimary px-[20px] text-[15px] font-[500] text-white"
        >
          {data.enabled ? 'Tell us about your business' : 'Open the calendar'}
        </Link>
      </Shell>
    );
  }

  const nextOpen = !!data.next && newDayjs().format('YYYY-MM-DD') >= data.next.from;
  const failed = month?.status === 'FAILED';
  const nextFailed = data.next?.errorMessage;
  const canWrite = !!data.next?.canWrite && (!month || failed || (month.status === 'READY' && nextOpen));
  const goesUsed = !!data.next && !data.next.canWrite && ' We’ve tried a few times now, so please get in touch and we’ll sort it out.';
  const button = canWrite && (
    <PrimaryButton onClick={write} disabled={starting || addingPhotos || batch.busy || !picked.length}>
      {starting ? 'Starting…' : addingPhotos ? 'Adding your photos…' : failed || nextFailed ? 'Try again' : month ? 'Write the next month' : 'Write my month'}
    </PrimaryButton>
  );
  const isFor = canWrite && channels && org && (
    <ForChannels channels={channels} picked={picked} onPick={(platforms) => setPickedFor({ org, platforms })} />
  );
  const problem = startError?.org === org && (
    <div role="alert" data-testid="month-start-error">
      <Notice><PlanMessage text={startError.text} /></Notice>
    </div>
  );

  return (
    <Shell foot={month?.status === 'READY' ? barHeight : 0}>
      {heading}
      {data.others.map((other) => (
        <p key={other.id} className="text-[14px] leading-[1.6]" data-testid="month-other">
          {month && other.monthStart < month.monthStart
            ? `Posts from ${shortDay(other.monthStart)} to ${shortDay(other.lastDay)} are still going out.`
            : `Your next month, from ${shortDay(other.monthStart)}, is ${other.writing ? 'being written' : 'here too'}.`}{' '}
          <button type="button" className="underline" disabled={batch.busy} onClick={() => openMonth(other.id)}>Open that month</button>
        </p>
      ))}
      {month?.status === 'WRITING' && (
        <div className="flex items-center gap-[14px] rounded-[18px] border border-newBorder p-[28px]" data-testid="month-writing" aria-live="polite">
          <span className="h-[10px] w-[10px] shrink-0 animate-pulse rounded-full bg-btnPrimary" />
          <div className="flex flex-col gap-[4px]">
            <span className="text-[16px]">Writing your month</span>
            <span className="text-[14px] leading-[1.5] text-textItemBlur">
              Planning four weeks, writing every post, checking each one against your profile and drawing the pictures. It takes a few minutes. You can leave this page; we’ll keep going.
            </span>
          </div>
        </div>
      )}
      {failed && (
        <div role="alert" data-testid="month-failed">
          <Notice>
            {month.errorMessage || 'Something went wrong while writing your month.'}
            {goesUsed}
          </Notice>
        </div>
      )}
      {(!month || failed) && data.next && (
        <>
          <StartMonth start={data.next.start} usesTemplates={data.usesTemplates} />
          {isFor}
          {button && <PhotosPanel forMonth="this" onAdding={setAddingPhotos} />}
          {problem}
          {button && <div>{button}</div>}
          <UkDatesPanel />
        </>
      )}
      {month?.status === 'READY' && (
        <>
          {nextOpen && data.next && (
            <div className="flex flex-col items-start gap-[10px] rounded-[18px] border border-newBorder p-[20px]" data-testid="month-next">
              {nextFailed && (
                <div role="alert" className="text-[15px] leading-[1.6]" data-testid="month-next-failed">
                  Your next month stopped partway. {nextFailed}
                  {goesUsed}
                </div>
              )}
              <span className="text-[15px] leading-[1.6]">
                Your next month starts on {longDay(data.next.start)}.
                {month.ideas.some((idea) => idea.posts.some((p) => p.status === 'PENDING_APPROVAL')) && ' You can still approve posts from this one until it ends.'}
              </span>
              {isFor}
              {problem}
              {button}
            </div>
          )}
          <MonthPosts
            key={`${org}:${month.id}`}
            month={month}
            org={data.organizationId}
            now={data.others.find((other) => other.monthStart < month.monthStart)}
            writingNext={writingNext}
            onShowMonth={openMonth}
            availability={availability}
            batch={batch}
            onChanged={reloadForCard}
            onSwitched={() => markSwitched(data.organizationId)}
            typedOpen={typedOpen}
            onBarHeight={setBarHeight}
            onAddingPhotos={setAddingPhotos}
          />
          {!nextOpen && data.next && (
            <p className="text-[14px] text-textItemBlur" data-testid="month-next-later">You can write your next month from {shortDay(data.next.from)}.</p>
          )}
        </>
      )}
    </Shell>
  );
};
