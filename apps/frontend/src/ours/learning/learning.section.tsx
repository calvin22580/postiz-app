'use client';
// OURS: business learning on the "What we've learned" screen. The owner lets
// us read their website, watches it being read, then checks what we learned
// about the business. Every fact shows where it came from, and posts only use
// the ones the owner says yes to.
import { FC, FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { pageLabel } from '@gitroom/frontend/ours/profile/profile.field';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { useBrandMemory } from '@gitroom/frontend/ours/memory/memory.hooks';
import { Card, Notice, primary, quiet, WordsEditor } from '@gitroom/frontend/ours/memory/memory.parts';
import {
  BusinessReading,
  isReading,
  LearnedFact,
  LearningOn,
  ReadPage,
  useBusinessLearning,
  useLearningAction,
} from '@gitroom/frontend/ours/learning/learning.hooks';
import type { FactCategory } from '@gitroom/nestjs-libraries/ours/learning/business.facts';

// the most a fact and a pasted post can hold (checked again by the server)
const MAX_FACT_LENGTH = 240;
const MAX_SAMPLE_LENGTH = 3000;

// What the owner picks from when they tell us something themselves.
const CATEGORIES: { key: FactCategory; label: string }[] = [
  { key: 'service', label: 'A service' },
  { key: 'product', label: 'A product' },
  { key: 'message', label: 'What you stand for' },
  { key: 'customers', label: 'Who you help' },
  { key: 'area', label: 'Where you work' },
  { key: 'how-it-works', label: 'How something works' },
  { key: 'history', label: 'Your story' },
  { key: 'policy', label: 'Something customers should know' },
  { key: 'price', label: 'A price' },
  { key: 'offer', label: 'An offer' },
  { key: 'event', label: 'An event or a date' },
  { key: 'credentials', label: 'A qualification or an award' },
  { key: 'advice', label: 'A tip you share' },
];

const GROUPS: { key: string; title: string; has: FactCategory[] }[] = [
  { key: 'stand-for', title: 'What you stand for', has: ['message', 'history'] },
  { key: 'do', title: 'What you do', has: ['service', 'product', 'how-it-works'] },
  { key: 'who', title: 'Who you help, and where', has: ['customers', 'area'] },
  { key: 'know', title: 'Good to know', has: ['policy', 'advice'] },
];
// Prices, offers, dates and credentials go together whatever they are about,
// so the rest of each group can be answered in one go.
const ONE_BY_ONE = { key: 'one-by-one', title: 'Prices, offers, dates and awards' };

const grouped = (facts: LearnedFact[]) =>
  [
    ...GROUPS.map((g) => ({
      key: g.key,
      title: g.title,
      facts: facts.filter((f) => !f.needsOwnYes && g.has.includes(f.category)),
    })),
    { ...ONE_BY_ONE, facts: facts.filter((f) => f.needsOwnYes) },
  ].filter((g) => g.facts.length);

const formatDate = (date: string) => newDayjs(date).format('DD/MM/YYYY');
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const sameWords = (a: string, b: string) =>
  a.replace(/\W+/g, ' ').trim().toLowerCase() === b.replace(/\W+/g, ' ').trim().toLowerCase();

const outline =
  'h-[36px] px-[14px] rounded-[8px] border border-newBorder text-[14px] whitespace-nowrap hover:border-btnPrimary';

// ---- reading the website ----

const StartForm: FC<{ data: LearningOn; again?: boolean; onStarted?: () => void }> = ({ data, again, onStarted }) => {
  const act = useLearningAction();
  const [url, setUrl] = useState(data.websiteUrl);
  const [permitted, setPermitted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { used, limit, resetsOn } = data.allowance;
  const left = limit - used;

  if (left <= 0) {
    return (
      <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="learning-none-left">
        {limit
          ? `You’ve used all the website reads included in your plan.${resetsOn ? ` More from ${formatDate(resetsOn)}.` : ''}`
          : 'Reading your website isn’t part of your plan, but you can still tell us about your business yourself.'}{' '}
        See{' '}
        <Link href="/plan" className="underline">
          Plan and usage
        </Link>
        .
      </p>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (starting || !url.trim() || !permitted) return;
    setStarting(true);
    setError(null);
    const problem = await act('/start', 'POST', { url: url.trim(), permitted });
    setStarting(false);
    if (problem) setError(problem);
    else onStarted?.();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-[14px]" data-testid="learning-start">
      <label htmlFor="ours-learning-website" className="text-[14px] font-[500]">
        Your website address
      </label>
      <input
        id="ours-learning-website"
        disabled={starting}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="yourbusiness.co.uk"
        inputMode="url"
        autoComplete="url"
        className="h-[48px] rounded-[10px] border border-newBorder bg-newBgColor px-[16px] text-[16px] outline-none focus:border-btnPrimary"
      />
      <label className="flex items-start gap-[10px] text-[14px] leading-[1.5] cursor-pointer">
        <input
          type="checkbox"
          checked={permitted}
          disabled={starting}
          onChange={(e) => setPermitted(e.target.checked)}
          className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
        />
        This is my website, or I’m allowed to let you read it
      </label>
      {error && (
        <div className="text-[14px] text-red-500" role="alert">
          <PlanMessage text={error} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]">
        <button
          type="submit"
          disabled={starting || !url.trim() || !permitted}
          className={clsx(
            'h-[44px] px-[22px] rounded-full bg-btnPrimary text-white text-[15px] font-[500]',
            (starting || !url.trim() || !permitted) && 'opacity-60'
          )}
        >
          {starting ? 'Starting…' : again ? 'Read it again' : 'Read my website'}
        </button>
        <span className="text-[13px] text-textItemBlur">
          Uses 1 of your {count(left, 'website read', 'website reads')} left
        </span>
      </div>
    </form>
  );
};

const STAGES = [
  { key: 'checking', label: 'Finding your pages' },
  { key: 'reading', label: 'Reading your pages and posts' },
  { key: 'learning', label: 'Learning from what we read' },
] as const;

const Reading: FC<{ reading: BusinessReading }> = ({ reading }) => {
  const { progress } = reading;
  const current =
    reading.status === 'LEARNING' ? 2 : Math.max(0, STAGES.findIndex((s) => s.key === progress?.stage));
  return (
    <Card testId="learning-progress">
      <h2 className="text-[17px] font-[600]">Getting to know {hostOf(reading.websiteUrl)}</h2>
      <ol className="flex flex-col gap-[14px]" aria-live="polite">
        {STAGES.map((stage, i) => (
          <li key={stage.key} className="flex items-start gap-[12px]">
            <span
              className={clsx(
                'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border text-[12px]',
                i < current && 'border-btnPrimary bg-btnPrimary text-white',
                i === current && 'border-btnPrimary',
                i > current && 'border-newBorder'
              )}
            >
              {i < current ? '✓' : i === current ? <span className="h-[8px] w-[8px] rounded-full bg-btnPrimary animate-pulse" /> : null}
            </span>
            <span className={clsx('flex flex-col gap-[2px] min-w-0 text-[15px]', i > current && 'text-textItemBlur')}>
              {stage.label}
              {stage.key === 'reading' && i === current && progress && (
                <span className="text-[13px] text-textItemBlur truncate">
                  {progress.done} of {progress.total}
                  {progress.title ? ` · ${progress.title}` : ''}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        This takes a few minutes, because we read the whole site. You can leave this page; we’ll keep going.
      </p>
    </Card>
  );
};

// ---- the facts ----

const Source: FC<{ fact: LearnedFact; pages: ReadPage[] }> = ({ fact, pages }) => {
  const [open, setOpen] = useState(false);
  const details = [
    fact.over && fact.trueUntil
      ? `Ended on ${formatDate(fact.trueUntil)}, so we no longer use it`
      : fact.trueUntil && `Until ${formatDate(fact.trueUntil)}`,
  ].filter(Boolean);
  if (!fact.sourceUrl) {
    return (
      <span className="text-[13px] text-textItemBlur">
        {[fact.sourceKind === 'photo' ? 'From what you told us about a photo' : 'In your own words', ...details].join(' · ')}
      </span>
    );
  }
  const label = pageLabel(fact.sourceUrl, pages);
  return (
    <span className="flex flex-col gap-[6px]">
      <span className="flex flex-wrap items-baseline gap-x-[6px] text-[13px] text-textItemBlur">
        <span>
          {fact.sourceKind === 'blog' ? 'From your post ' : 'From '}
          <a href={fact.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
            {label === 'Homepage' ? 'your homepage' : `“${label}”`}
          </a>
          {fact.statedOn ? `, ${formatDate(fact.statedOn)}` : ''}
          {details.map((d) => ` · ${d}`)}
        </span>
        {fact.quote && !sameWords(fact.quote, fact.value) && (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="underline-offset-[3px] hover:underline">
            {open ? 'Hide the words' : 'See the words'}
          </button>
        )}
      </span>
      {open && (
        <span className="border-l-2 border-newBorder pl-[14px] text-[14px] leading-[1.5]" data-testid="learning-quote">
          “{fact.quote}”
        </span>
      )}
    </span>
  );
};

const FactRow: FC<{ fact: LearnedFact; pages: ReadPage[] }> = ({ fact, pages }) => {
  const act = useLearningAction();
  const toaster = useToaster();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const waiting = fact.status === 'suggested';

  const run = async (path: string, done: string, body?: object) => {
    setBusy(true);
    const problem = await act(path, 'POST', body);
    setBusy(false);
    toaster.show(problem || done, problem ? 'warning' : 'success');
  };

  return (
    <li className="flex flex-col gap-[10px] py-[16px] first:pt-0 last:pb-0" data-testid="learning-fact" data-status={fact.status}>
      {editing ? (
        <WordsEditor
          initial={fact.value}
          label="Put this right"
          saveLabel="Save"
          maxLength={MAX_FACT_LENGTH}
          testId="learning-edit"
          onCancel={() => setEditing(false)}
          onSave={async (value) => {
            const problem = await act(`/facts/${fact.id}`, 'PUT', { value });
            if (!problem) toaster.show('Saved in your words', 'success');
            return problem;
          }}
        />
      ) : (
        <>
          <div className="flex flex-col gap-[4px]">
            <span className="text-[16px] leading-[1.5]" data-testid="learning-fact-text">
              {fact.value}
            </span>
            <Source fact={fact} pages={pages} />
          </div>
          <div className={clsx('flex flex-wrap items-center gap-x-[18px] gap-y-[8px]', busy && 'opacity-60 pointer-events-none')}>
            {fact.status !== 'confirmed' && (
              <button
                type="button"
                className={waiting ? outline : quiet}
                onClick={() => run('/facts/confirm', 'We’ll use it in your posts', { ids: [fact.id] })}
              >
                {waiting ? 'Yes, that’s right' : 'It is right, use it'}
              </button>
            )}
            <button type="button" className={quiet} onClick={() => setEditing(true)}>
              Change
            </button>
            {fact.status !== 'turned-down' && (
              <button
                type="button"
                className={quiet}
                onClick={() => run(`/facts/${fact.id}/turn-down`, waiting ? 'We won’t use it' : 'We’ve stopped using it')}
              >
                {waiting ? 'Not right' : 'Stop using it'}
              </button>
            )}
          </div>
        </>
      )}
    </li>
  );
};

// One group at a time: the first one still waiting is open, and answering
// the last fact in it opens the next.
const ToCheck: FC<{ facts: LearnedFact[]; pages: ReadPage[] }> = ({ facts, pages }) => {
  const act = useLearningAction();
  const toaster = useToaster();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = grouped(facts);
  const open = groups.some((g) => g.key === picked) ? picked : groups[0]?.key;

  const confirmAll = async (group: { title: string; facts: LearnedFact[] }) => {
    setBusy(true);
    const problem = await act('/facts/confirm', 'POST', { ids: group.facts.map((f) => f.id) });
    setBusy(false);
    toaster.show(problem || 'We’ll use these in your posts', problem ? 'warning' : 'success');
  };

  return (
    <>
      {groups.map((g) => (
        <Card key={g.key} testId={`learning-group-${g.key}`}>
          <h3>
            <button
              type="button"
              onClick={() => setPicked(g.key)}
              aria-expanded={g.key === open}
              className="flex w-full items-baseline justify-between gap-[16px] text-start"
            >
              <span className="text-[17px] font-[600]">{g.title}</span>
              <span className="shrink-0 text-[13px] text-textItemBlur">{g.facts.length} to check</span>
            </button>
          </h3>
          {g.key === open && (
            <>
              {g.key === ONE_BY_ONE.key && (
                <p className="text-[14px] leading-[1.6] text-textItemBlur">
                  These go out of date or could mislead a customer, so please answer each one.
                </p>
              )}
              <ul className="flex flex-col divide-y divide-newBorder">
                {g.facts.map((f) => (
                  <FactRow key={f.id} fact={f} pages={pages} />
                ))}
              </ul>
              {g.key !== ONE_BY_ONE.key && g.facts.length > 1 && (
                <button
                  type="button"
                  onClick={() => confirmAll(g)}
                  disabled={busy}
                  className={clsx(primary, 'w-fit', busy && 'opacity-60')}
                >
                  {busy ? 'Saving…' : `All ${g.facts.length} are right`}
                </button>
              )}
            </>
          )}
        </Card>
      ))}
    </>
  );
};

// Facts the owner has answered, closed until they want to look.
const Answered: FC<{ facts: LearnedFact[]; pages: ReadPage[]; title: string; text: string; testId: string }> = ({
  facts,
  pages,
  title,
  text,
  testId,
}) => {
  const [open, setOpen] = useState(false);
  if (!facts.length) return null;
  return (
    <Card testId={testId}>
      <div className="flex flex-col gap-[4px]">
        <h3 className="text-[17px] font-[600]">{title}</h3>
        <p className="text-[14px] leading-[1.6] text-textItemBlur">{text}</p>
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={clsx(quiet, 'w-fit')}>
        {open ? 'Hide them' : `Show ${facts.length === 1 ? 'it' : `all ${facts.length}`}`}
      </button>
      {open &&
        grouped(facts).map((g) => (
          <div key={g.key} className="flex flex-col gap-[14px]">
            <h4 className="text-[14px] font-[600] text-textItemBlur">{g.title}</h4>
            <ul className="flex flex-col divide-y divide-newBorder">
              {g.facts.map((f) => (
                <FactRow key={f.id} fact={f} pages={pages} />
              ))}
            </ul>
          </div>
        ))}
    </Card>
  );
};

const AddFact: FC<{ title: string }> = ({ title }) => {
  const act = useLearningAction();
  const toaster = useToaster();
  const [category, setCategory] = useState<FactCategory>(CATEGORIES[0].key);
  return (
    <Card testId="learning-add">
      <div className="flex flex-col gap-[4px]">
        <h3 className="text-[17px] font-[600]">{title}</h3>
        <p className="text-[14px] leading-[1.6] text-textItemBlur">
          Tell us in your own words and we can use it straight away. Please leave out anything you wouldn’t want in a
          public post.
        </p>
      </div>
      <WordsEditor
        initial=""
        label="Something about your business"
        saveLabel="Add"
        maxLength={MAX_FACT_LENGTH}
        placeholder="For example: We do free home visits across Leeds"
        testId="learning-add-form"
        onSave={async (value) => {
          const problem = await act('/facts', 'POST', { category, value });
          if (!problem) toaster.show('Added. We’ll use it in your posts', 'success');
          return problem;
        }}
      >
        <select
          aria-label="What it’s about"
          value={category}
          onChange={(e) => setCategory(e.target.value as FactCategory)}
          className="h-[42px] w-fit max-w-full rounded-[8px] border border-newBorder bg-newBgColor px-[12px] text-[15px] outline-none focus:border-btnPrimary"
        >
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </WordsEditor>
    </Card>
  );
};

const Learned: FC<{ data: LearningOn; reading: BusinessReading }> = ({ data, reading }) => {
  const [showPages, setShowPages] = useState(false);
  const [again, setAgain] = useState(false);
  const { suggested, confirmed } = data.facts;
  const posts = reading.pages.filter((p) => p.kind === 'post').length;
  const pages = reading.pages.length - posts;
  const read = [pages && count(pages, 'page', 'pages'), posts && count(posts, 'blog post', 'blog posts')]
    .filter(Boolean)
    .join(' and ');
  return (
    <>
      <div className="flex flex-col gap-[8px]">
        <h2 className="text-[21px] font-[600]" data-testid="learning-heading">
          Here’s what we’ve learned about you
        </h2>
        <p className="text-[15px] leading-[1.6] text-textItemBlur" data-testid="learning-summary">
          We read {read} on {hostOf(reading.websiteUrl)}.{' '}
          {suggested.length
            ? 'Tell us what’s right and change what isn’t. Your posts only use what you say yes to.'
            : confirmed.length
              ? 'You’ve answered everything we found. Your next posts will use it.'
              : 'We didn’t find anything we could be sure of. Tell us about your business yourself below.'}
        </p>
        <div className="flex flex-wrap gap-x-[18px] gap-y-[6px]">
          <button type="button" className={quiet} onClick={() => setShowPages(!showPages)} aria-expanded={showPages}>
            {showPages ? 'Hide what we read' : 'See what we read'}
          </button>
          <button type="button" className={quiet} onClick={() => setAgain(!again)} aria-expanded={again}>
            Read my website again
          </button>
        </div>
      </div>
      {reading.demo && (
        <Notice tone="attention" testId="learning-demo">
          Demo mode: no AI service is connected, so these were picked out with simple rules instead of AI. They’re less
          complete, but each one still links to where it came from.
        </Notice>
      )}
      {showPages && (
        <Card testId="learning-pages">
          <ul className="flex flex-col gap-[8px] max-h-[320px] overflow-auto">
            {reading.pages.map((p) => (
              <li key={p.url} className="flex flex-wrap items-baseline gap-x-[8px] text-[14px]">
                <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline break-words min-w-0">
                  {pageLabel(p.url, reading.pages)}
                </a>
                {p.kind === 'post' && (
                  <span className="text-[13px] text-textItemBlur">
                    Blog post{p.publishedOn ? `, ${formatDate(p.publishedOn)}` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {again && (
        <Card>
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            We’ll look for anything new. Everything you’ve already answered stays as it is.
          </p>
          <StartForm data={data} again onStarted={() => setAgain(false)} />
        </Card>
      )}
      <ToCheck facts={suggested} pages={reading.pages} />
    </>
  );
};

export const LearningFacts: FC = () => {
  const { data, error, mutate } = useBusinessLearning();
  const { mutate: reloadLessons } = useBrandMemory();
  const reading = data?.on ? data.reading : null;
  const running = isReading(reading);
  const wasRunning = useRef(false);

  // how they sound is learned in the same read, and shows further down
  useEffect(() => {
    if (wasRunning.current && !running) void reloadLessons();
    wasRunning.current = running;
  }, [running, reloadLessons]);

  if (error && !data) {
    return (
      <Notice testId="learning-error">
        We couldn’t load what we know about your business.{' '}
        <button type="button" className="underline" onClick={() => mutate()}>
          Try again
        </button>
      </Notice>
    );
  }
  if (!data?.on) return null;
  const pages = reading?.pages || [];

  return (
    <>
      {running && reading ? (
        <Reading reading={reading} />
      ) : reading?.status === 'READY' ? (
        <Learned data={data} reading={reading} />
      ) : (
        <Card testId="learning-intro">
          <div className="flex flex-col gap-[6px]">
            <h2 className="text-[19px] font-[600]">
              {reading ? 'We couldn’t read your website' : 'Let us get to know your business'}
            </h2>
            <p className="text-[15px] leading-[1.6]" data-testid={reading ? 'learning-failed' : undefined}>
              {reading
                ? reading.errorMessage
                : 'Like anyone new to your team, we’d like to start by reading everything on your website: every main page and your blog. Then we’ll show you what we learned, and you put us right.'}
            </p>
            {!reading && (
              <p className="text-[14px] leading-[1.6] text-textItemBlur">
                We only read pages anyone can see. We skip customer reviews, and leave out people’s names and contact
                details where we can.
              </p>
            )}
          </div>
          <StartForm data={data} again={!!reading} />
        </Card>
      )}
      {!running && (
        <>
          <Answered
            facts={data.facts.confirmed}
            pages={pages}
            title={`We can use ${count(data.facts.confirmed.length, 'fact', 'facts')} in your posts`}
            text="You said yes to these, or told us yourself."
            testId="learning-confirmed"
          />
          <AddFact title={reading ? 'Is something missing?' : 'Rather tell us yourself?'} />
          <Answered
            facts={data.facts.turnedDown}
            pages={pages}
            title="Not right"
            text="We don’t use these, and won’t ask you about them again."
            testId="learning-turned-down"
          />
        </>
      )}
    </>
  );
};

// ---- posts the owner is proud of ----

export const LearningSamples: FC = () => {
  const { data } = useBusinessLearning();
  const act = useLearningAction();
  const toaster = useToaster();
  const [adding, setAdding] = useState(false);
  // they only teach us how the owner sounds, which brand memory keeps
  if (!data?.on || !data.voice) return null;
  return (
    <Card testId="learning-samples">
      <div className="flex flex-col gap-[4px]">
        <h2 className="text-[17px] font-[600]">Posts you’re proud of</h2>
        <p className="text-[14px] leading-[1.6] text-textItemBlur">
          Paste a few of your own posts that sound just like you. We learn how you write from them the next time we read
          your website. We never repost them.
        </p>
      </div>
      {!!data.samples.length && (
        <ul className="flex flex-col divide-y divide-newBorder">
          {data.samples.map((s) => (
            <li key={s.id} className="flex items-baseline justify-between gap-[16px] py-[12px] first:pt-0 last:pb-0" data-testid="learning-sample">
              <span className="min-w-0 text-[15px] leading-[1.5] line-clamp-2 break-words">{s.text}</span>
              <button
                type="button"
                className={clsx(quiet, 'shrink-0')}
                onClick={async () => {
                  const problem = await act(`/samples/${s.id}`, 'DELETE');
                  toaster.show(problem || 'Post taken away', problem ? 'warning' : 'success');
                }}
              >
                Take away
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <WordsEditor
          initial=""
          label="One of your own posts"
          saveLabel="Add this post"
          maxLength={MAX_SAMPLE_LENGTH}
          long
          testId="learning-sample-form"
          onCancel={() => setAdding(false)}
          onSave={async (text) => {
            const problem = await act('/samples', 'POST', { text });
            if (!problem) {
              setAdding(false);
              toaster.show('Post added', 'success');
            }
            return problem;
          }}
        />
      ) : (
        data.samples.length < data.maxSamples && (
          <button type="button" className={clsx(outline, 'w-fit')} onClick={() => setAdding(true)}>
            {data.samples.length ? 'Add another post' : 'Add a post'}
          </button>
        )
      )}
    </Card>
  );
};

// From the business profile: where to find all of this. Nothing while off.
export const LearningLink: FC = () => {
  const { data } = useBusinessLearning();
  if (!data?.on) return null;
  const waiting = data.facts.suggested.length;
  return (
    <Notice testId="learning-link">
      {isReading(data.reading)
        ? 'We’re reading your website now. '
        : waiting
          ? `We’ve found ${count(waiting, 'thing', 'things')} about your business for you to check. `
          : data.reading
            ? 'Everything else we know about your business is on its own page. '
            : 'Would you like us to get to know your business properly? We can read your whole website and your blog. '}
      <Link href="/learned" className="underline">
        What we’ve learned
      </Link>
    </Notice>
  );
};
