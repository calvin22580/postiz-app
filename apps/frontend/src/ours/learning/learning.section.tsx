'use client';
// OURS: business learning on the "What we've learned" screen. The owner lets
// us read their website, watches it being read, then checks what we learned
// about the business. Every fact shows where it came from, and posts only use
// the ones the owner says yes to.
import { FC, FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { hostOf, pageLabel, sameText } from '@gitroom/frontend/ours/profile/profile.field';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { useBrandMemory } from '@gitroom/frontend/ours/memory/memory.hooks';
import { Card, formatDate, Notice, primary, quiet, WordsEditor } from '@gitroom/frontend/ours/memory/memory.parts';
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

// What the owner picks from when they tell us something themselves.
const CATEGORIES: Record<FactCategory, string> = {
  service: 'A service',
  product: 'A product',
  message: 'What you stand for',
  customers: 'Who you help',
  area: 'Where you work',
  'how-it-works': 'How something works',
  history: 'Your story',
  policy: 'Something customers should know',
  price: 'A price',
  offer: 'An offer',
  event: 'An event or a date',
  closed: 'When you’re closed or booked up',
  news: 'Some news',
  credentials: 'A qualification or an award',
  advice: 'A tip you share',
};

const GROUPS = {
  'stand-for': 'What you stand for',
  do: 'What you do',
  who: 'Who you help, and where',
  know: 'Good to know',
  'one-by-one': 'Prices, offers, dates and awards',
};
type Group = keyof typeof GROUPS;
const GROUP_OF: Record<FactCategory, Group> = {
  message: 'stand-for',
  history: 'stand-for',
  service: 'do',
  product: 'do',
  'how-it-works': 'do',
  customers: 'who',
  area: 'who',
  policy: 'know',
  advice: 'know',
  price: 'one-by-one',
  offer: 'one-by-one',
  event: 'one-by-one',
  closed: 'one-by-one',
  news: 'one-by-one',
  credentials: 'one-by-one',
};

// Whatever needs its own yes goes together, so the rest of each group can be
// answered in one go.
const grouped = (facts: LearnedFact[]) =>
  (Object.keys(GROUPS) as Group[])
    .map((key) => ({
      key,
      title: GROUPS[key],
      facts: facts.filter((f) => (f.needsOwnYes ? 'one-by-one' : GROUP_OF[f.category]) === key),
    }))
    .filter((g) => g.facts.length);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sameWords = (a: string, b: string) => sameText(a.replace(/\W+/g, ' '), b.replace(/\W+/g, ' '));

const outline =
  'h-[36px] px-[14px] rounded-[8px] border border-newBorder text-[14px] whitespace-nowrap hover:border-btnPrimary';

// The address of one page, rather than of a website or of its part for one
// country (/en-gb/). The reader goes by the same (crawler/site.pages.ts).
const NOT_THE_PAGE = /^(utm_\w+|\w*clk?id|\w*braid|srsltid|_\w+|(mc|mtm|pk|gad|hsa|fb|li|y|trk|ref)_\w+|mkt_tok|dm_i|rwg_token|igshid|igsh|mibextid|sfnsn|epik|gclsrc|s_kwcid|ef_id|si|trk|ref|referrer|source|campaign|hl|lang|language|locale|country|currency)$/;
const isOnePage = (url: string) => {
  const [address, ...after] = url.trim().toLowerCase().replace(/^https?:\/\//, '').split('#');
  const [place, ...query] = address.split('?');
  const [, ...path] = place.split('/').filter(Boolean);
  const page = path.join('/').replace(/^(?:[a-z]{2}(?:[-_][a-z]{2})?(?:\/|$))+/, '');
  return (
    (!!page && !/^(?:index|home|homepage|default)(?:\.\w+)?$/.test(page)) ||
    [...new URLSearchParams(query.join('?')).keys()].some((k) => !NOT_THE_PAGE.test(k)) ||
    /^!?\/+[^/]/.test(after.join('#'))
  );
};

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
    const { problem } = await act('/start', 'POST', { url: url.trim(), permitted });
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
      {isOnePage(url) && (
        <p className="text-[13px] leading-[1.5] text-textItemBlur" data-testid="learning-one-page">
          We’ll read this page and any under it. If the whole website is yours, give us its front page and we’ll read
          everything.
        </p>
      )}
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
            'h-[44px] px-[22px] rounded-[10px] bg-btnPrimary text-white text-[15px] font-[500]',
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
      <span className="sr-only" role="status">
        {STAGES[current].label}
      </span>
      <ol className="flex flex-col gap-[14px]">
        {STAGES.map((stage, i) => (
          <li key={stage.key} className="flex items-start gap-[12px]" aria-current={i === current ? 'step' : undefined}>
            <span
              aria-hidden="true"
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
              <span>
                {stage.label}
                {i < current && <span className="sr-only"> (done)</span>}
              </span>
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

const Tick: FC<{ checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }> = ({ checked, onChange, children }) => (
  <label className="flex items-start gap-[10px] text-[14px] leading-[1.5] cursor-pointer">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
    />
    <span>{children}</span>
  </label>
);

const dayBox =
  'h-[42px] rounded-[8px] border border-newBorder bg-newBgColor px-[12px] text-[15px] outline-none focus:border-btnPrimary';

// Offers and events end, and then posts stop using them. So they give the last
// day of one, or say that it doesn't end.
interface End {
  last: string;
  never: boolean;
}
const NO_END: End = { last: '', never: false };
const mustEnd = (category: FactCategory) => category === 'offer' || category === 'event';
const endToSend = (category: FactCategory, { last, never }: End) => ({ trueUntil: (!(mustEnd(category) && never) && last) || null });
// The server would take a missing one as "leave it as it was".
const askItsEnd = (category: FactCategory, { last, never }: End) =>
  mustEnd(category) && !last && !never
    ? 'Please choose its last day, so posts know when to stop saying it. You can change it later. Or tick that it doesn’t end.'
    : null;

const LastDay: FC<{ category: FactCategory; end: End; onChange: (end: End) => void }> = ({ category, end, onChange }) => (
  <div className="flex flex-col gap-[10px]">
    {!(mustEnd(category) && end.never) && (
      <label className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px] text-[14px]">
        Last day it’s true
        <input
          type="date"
          value={end.last}
          min={newDayjs().format('YYYY-MM-DD')}
          onChange={(e) => onChange({ ...end, last: e.target.value })}
          className={dayBox}
        />
        {!mustEnd(category) && <span className="text-[13px] text-textItemBlur">Leave it empty if it doesn’t end</span>}
      </label>
    )}
    {mustEnd(category) && (
      <Tick checked={end.never} onChange={(never) => onChange({ ...end, never })}>
        It doesn’t end, such as {category === 'offer' ? 'a student discount' : 'a quiz every Thursday'}
      </Tick>
    )}
  </div>
);

// The days of being closed. We never read them out of the owner's words: a
// post that says it on the wrong day sends customers away.
interface DaysClosed {
  first: string;
  last: string;
  everyWeek: boolean;
}
const NO_DAYS: DaysClosed = { first: '', last: '', everyWeek: false };
const daysToSend = ({ first, last, everyWeek }: DaysClosed) => ({
  trueFrom: (!everyWeek && first) || null,
  trueUntil: (!everyWeek && last) || null,
  everyWeek,
});

const DaysClosedPicker: FC<{ days: DaysClosed; onChange: (days: DaysClosed) => void }> = ({ days, onChange }) => {
  const today = newDayjs().format('YYYY-MM-DD');
  return (
    <div className="flex flex-col gap-[10px]" role="group" aria-label="When you’re closed or booked up" data-testid="learning-days-closed">
      {!days.everyWeek && (
        <>
          <div className="flex flex-wrap gap-x-[16px] gap-y-[10px]">
            <label className="flex flex-col gap-[6px] text-[14px]">
              First day
              <input type="date" value={days.first} onChange={(e) => onChange({ ...days, first: e.target.value })} className={dayBox} />
            </label>
            <label className="flex flex-col gap-[6px] text-[14px]">
              Last day
              <input
                type="date"
                value={days.last}
                min={days.first > today ? days.first : today}
                onChange={(e) => onChange({ ...days, last: e.target.value })}
                className={dayBox}
              />
            </label>
          </div>
          <p className="text-[13px] leading-[1.5] text-textItemBlur">
            Posts go by these days, not by your words. Not sure of the last one yet? Choose your best guess. You can
            change it later.
          </p>
        </>
      )}
      <Tick checked={days.everyWeek} onChange={(everyWeek) => onChange({ ...days, everyWeek })}>
        It’s every week, such as every Monday
      </Tick>
    </div>
  );
};

const Source: FC<{ fact: LearnedFact; pages: ReadPage[] }> = ({ fact, pages }) => {
  const [open, setOpen] = useState(false);
  const details = [
    fact.trueFrom && fact.trueFrom > newDayjs().format('YYYY-MM-DD') && `Starts on ${formatDate(fact.trueFrom)}`,
    fact.over && fact.trueUntil
      ? `Ended on ${formatDate(fact.trueUntil)}, so we no longer use it`
      : fact.trueUntil && `${fact.untilGiven ? 'Until' : 'We’ll stop using it after'} ${formatDate(fact.trueUntil)}`,
    fact.category === 'closed' && !fact.quote && !fact.trueUntil && 'Every week',
  ].filter(Boolean);
  if (!fact.sourceUrl) {
    return (
      <span className="text-[13px] text-textItemBlur">
        {['In your own words', ...details].join(' · ')}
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

const FactRow: FC<{ fact: LearnedFact; pages: ReadPage[]; maxLength: number }> = ({ fact, pages, maxLength }) => {
  const act = useLearningAction();
  const toaster = useToaster();
  // the words they start from
  const [editing, setEditing] = useState<string | null>(null);
  const [end, setEnd] = useState(NO_END);
  const [days, setDays] = useState(NO_DAYS);
  const [wholePrice, setWholePrice] = useState(false);
  const [busy, setBusy] = useState(false);
  const waiting = fact.status === 'suggested';
  // the website says two things, or not what they told us before, and the
  // owner knows which is right
  const other = waiting ? fact.otherValue : null;
  const inProfile = !!other && !fact.otherUrl && !fact.otherId;
  const used = 'We’ll use it in your posts';
  const closed = fact.category === 'closed';
  // "yes" doesn't say whether this one ends
  const endless = fact.status !== 'confirmed' && mustEnd(fact.category) && !fact.trueUntil;

  const edit = () => {
    const noDays = !fact.trueFrom && !fact.trueUntil;
    setDays({
      first: fact.trueFrom || (noDays ? '' : newDayjs().format('YYYY-MM-DD')),
      // posts name the last day they choose, so not our own estimate
      last: (fact.untilGiven && fact.trueUntil) || '',
      everyWeek: noDays,
    });
    setEnd({ last: fact.trueUntil || '', never: fact.status === 'confirmed' && !fact.trueUntil });
    setEditing(fact.wholePrice || fact.value);
  };
  const stopEditing = () => {
    setEditing(null);
    setWholePrice(false);
  };
  const run = async (path: string, done: string, body?: object, method: 'POST' | 'PUT' = 'POST') => {
    setBusy(true);
    const { problem, insteadOf } = await act(path, method, body);
    setBusy(false);
    toaster.show(problem || `${done}${insteadOf}`, problem ? 'warning' : 'success');
  };

  return (
    <li className="flex flex-col gap-[10px] py-[16px] first:pt-0 last:pb-0" data-testid="learning-fact" data-status={fact.status}>
      {editing !== null ? (
        <WordsEditor
          initial={editing}
          label="Put this right"
          saveLabel="Save"
          maxLength={maxLength}
          testId="learning-edit"
          onCancel={stopEditing}
          onSave={async (value) => {
            const unsaid = askItsEnd(fact.category, end);
            if (unsaid) return unsaid;
            const ends = closed ? daysToSend(days) : endToSend(fact.category, end);
            const { problem, insteadOf } = await act(`/facts/${fact.id}`, 'PUT', { value, ...ends, wholePrice }, true);
            if (!problem) {
              toaster.show(`Saved in your words${insteadOf}`, 'success');
              stopEditing();
            }
            return problem;
          }}
        >
          {closed ? (
            <DaysClosedPicker days={days} onChange={setDays} />
          ) : (
            (fact.needsOwnYes || fact.trueUntil) && <LastDay category={fact.category} end={end} onChange={setEnd} />
          )}
          {fact.leavesOutVat && (
            <Tick checked={wholePrice} onChange={setWholePrice}>
              This is all a customer pays, with any VAT in it
            </Tick>
          )}
        </WordsEditor>
      ) : (
        <>
          <div className="flex flex-col gap-[4px]">
            <span className="text-[16px] leading-[1.5]" data-testid="learning-fact-text">
              {fact.value}
            </span>
            <Source fact={fact} pages={pages} />
          </div>
          {other && (
            <p className="border-l-2 border-newBorder pl-[14px] text-[14px] leading-[1.5]" data-testid="learning-other">
              {fact.otherUrl === fact.sourceUrl ? (
                'The same page also says'
              ) : fact.otherUrl ? (
                <>
                  Another page,{' '}
                  <a href={fact.otherUrl} target="_blank" rel="noopener noreferrer" className="underline">
                    {pageLabel(fact.otherUrl, pages)}
                  </a>
                  , says
                </>
              ) : inProfile ? (
                <>
                  Your{' '}
                  <Link href="/business-profile" className="underline">
                    business profile
                  </Link>{' '}
                  says
                </>
              ) : (
                'You told us before'
              )}
              : {other}
              <span className="block text-textItemBlur">
                Which is right?{!fact.leavesOutVat && ' If both are, press Change and say when each applies.'}
              </span>
            </p>
          )}
          {fact.leavesOutVat && (
            <p className="text-[14px] leading-[1.5]" data-testid="learning-vat">
              A public post has to give the whole price.{' '}
              {fact.wholePrice
                ? `Does ${other ? 'the first one' : 'this'} leave VAT out?`
                : `${other ? 'The first one' : 'This'} is before VAT, so what does it come to with VAT?`}
            </p>
          )}
          {waiting && endless && (
            <p className="text-[13px] leading-[1.5] text-textItemBlur" data-testid="learning-no-day">
              We couldn’t see when this ends, and posts need to know when to stop saying it.
            </p>
          )}
          <div className={clsx('flex flex-wrap items-center gap-x-[18px] gap-y-[8px]', busy && 'opacity-60 pointer-events-none')}>
            {fact.leavesOutVat ? (
              <>
                <button type="button" className={waiting ? outline : quiet} onClick={edit}>
                  Give the whole price
                </button>
                {fact.wholePrice && (
                  <button
                    type="button"
                    className={waiting ? outline : quiet}
                    onClick={() => {
                      if (endless) {
                        setWholePrice(true);
                        return edit();
                      }
                      return run(
                        `/facts/${fact.id}`,
                        used,
                        { value: fact.wholePrice, wholePrice: true },
                        'PUT'
                      );
                    }}
                  >
                    No, that’s all a customer pays
                  </button>
                )}
              </>
            ) : waiting && endless && !other ? (
              <>
                <button
                  type="button"
                  className={outline}
                  onClick={() => run(`/facts/${fact.id}`, used, { value: fact.value, trueUntil: null }, 'PUT')}
                >
                  Yes, and it doesn’t end
                </button>
                <button type="button" className={outline} onClick={edit}>
                  Yes, until a set day
                </button>
              </>
            ) : (
              fact.status !== 'confirmed' &&
              !fact.over && (
                <button
                  type="button"
                  className={waiting ? outline : quiet}
                  onClick={() => (endless ? edit() : run('/facts/confirm', used, { ids: [fact.id] }))}
                >
                  {other ? 'The first one' : waiting ? 'Yes, that’s right' : 'It is right, use it'}
                </button>
              )
            )}
            {other && !fact.otherLeavesOutVat && (
              <button
                type="button"
                className={outline}
                onClick={() => {
                  if (inProfile) {
                    return run(`/facts/${fact.id}/turn-down`, 'We’ll keep using what your business profile says', { profileIsRight: true });
                  }
                  // we don't know the first day of that one
                  if (closed && fact.otherUrl) {
                    setDays({ ...NO_DAYS, last: (fact.otherUntilGiven && fact.otherUntil) || '' });
                    return setEditing(other);
                  }
                  if (mustEnd(fact.category) && fact.otherUrl && !fact.otherUntil) {
                    setEnd(NO_END);
                    setWholePrice(true);
                    return setEditing(other);
                  }
                  return run(
                    `/facts/${fact.id}`,
                    fact.otherUrl ? used : 'We’ll keep using what you told us',
                    { value: other, trueUntil: fact.otherUntil, wholePrice: true },
                    'PUT'
                  );
                }}
              >
                {fact.leavesOutVat ? 'The second one, that’s all a customer pays' : 'The second one'}
              </button>
            )}
            {!fact.leavesOutVat && (
              <button type="button" className={quiet} onClick={edit}>
                Change
              </button>
            )}
            {fact.status !== 'turned-down' && !(other && fact.otherId) && (waiting || !fact.over) && (
              <button
                type="button"
                className={quiet}
                onClick={() => run(`/facts/${fact.id}/turn-down`, waiting ? 'We won’t use it' : 'We’ve stopped using it')}
              >
                {other ? 'Neither' : waiting ? 'Not right' : 'Stop using it'}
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
const ToCheck: FC<{ facts: LearnedFact[]; pages: ReadPage[]; maxLength: number }> = ({ facts, pages, maxLength }) => {
  const act = useLearningAction();
  const toaster = useToaster();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = grouped(facts);
  const open = groups.some((g) => g.key === picked) ? picked : groups[0]?.key;

  const confirmAll = async (group: { title: string; facts: LearnedFact[] }) => {
    setBusy(true);
    const { problem } = await act('/facts/confirm', 'POST', { ids: group.facts.map((f) => f.id) });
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
              {g.key === 'one-by-one' && (
                <p className="text-[14px] leading-[1.6] text-textItemBlur">
                  These go out of date or could mislead a customer, so please answer each one.
                </p>
              )}
              <ul className={clsx('flex flex-col divide-y divide-newBorder', busy && 'opacity-60 pointer-events-none')}>
                {g.facts.map((f) => (
                  <FactRow key={f.id} fact={f} pages={pages} maxLength={maxLength} />
                ))}
              </ul>
              {g.key !== 'one-by-one' && g.facts.length > 1 && (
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
const Answered: FC<{
  facts: LearnedFact[];
  pages: ReadPage[];
  maxLength: number;
  title: string;
  text: string;
  testId: string;
}> = ({ facts, pages, maxLength, title, text, testId }) => {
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
                <FactRow key={f.id} fact={f} pages={pages} maxLength={maxLength} />
              ))}
            </ul>
          </div>
        ))}
    </Card>
  );
};

const AddFact: FC<{ title: string; maxLength: number }> = ({ title, maxLength }) => {
  const act = useLearningAction();
  const toaster = useToaster();
  const [category, setCategory] = useState<FactCategory>('service');
  const [end, setEnd] = useState(NO_END);
  const [days, setDays] = useState(NO_DAYS);
  const closed = category === 'closed';
  const ends = GROUP_OF[category] === 'one-by-one';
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
        maxLength={maxLength}
        placeholder={closed ? 'For example: We’re closed for a refit' : 'For example: We do free home visits across Leeds'}
        testId="learning-add-form"
        onSave={async (value) => {
          const unsaid = askItsEnd(category, end);
          if (unsaid) return unsaid;
          const { problem, insteadOf } = await act('/facts', 'POST', {
            category,
            value,
            ...(closed ? daysToSend(days) : endToSend(category, ends ? end : NO_END)),
          });
          if (!problem) {
            setEnd(NO_END);
            setDays(NO_DAYS);
            toaster.show(`Added. We’ll use it in your posts${insteadOf}`, 'success');
          }
          return problem;
        }}
      >
        <select
          aria-label="What it’s about"
          value={category}
          onChange={(e) => setCategory(e.target.value as FactCategory)}
          className="h-[42px] w-fit max-w-full rounded-[8px] border border-newBorder bg-newBgColor px-[12px] text-[15px] outline-none focus:border-btnPrimary"
        >
          {(Object.keys(CATEGORIES) as FactCategory[]).map((key) => (
            <option key={key} value={key}>
              {CATEGORIES[key]}
            </option>
          ))}
        </select>
        {closed ? <DaysClosedPicker days={days} onChange={setDays} /> : ends && <LastDay category={category} end={end} onChange={setEnd} />}
      </WordsEditor>
    </Card>
  );
};

const Learned: FC<{ data: LearningOn; reading: BusinessReading }> = ({ data, reading }) => {
  const [showPages, setShowPages] = useState(false);
  const [again, setAgain] = useState(false);
  const { suggested, confirmed, turnedDown } = data.facts;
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
          {suggested.length ? (
            <>
              Tell us what’s right and change what isn’t. We use these in your posts once you say yes. The basics, such as
              your services, are on your{' '}
              <Link href="/business-profile" className="underline">
                business profile
              </Link>
              , and your posts use those too.
            </>
          ) : confirmed.length ? (
            'You’ve answered everything we found. Your next posts will use what you said yes to.'
          ) : turnedDown.length ? (
            'You’ve answered everything we found. Tell us about your business in your own words below.'
          ) : (
            'We didn’t find anything we could be sure of. Tell us about your business yourself below.'
          )}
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
    </>
  );
};

// Their month was written before they told us when they are closed, so it is
// checked against that, and whatever is wrong comes off their calendar.
const monthChecked = ({ status, posts }: NonNullable<LearningOn['month']>) => {
  const some = count(posts, 'post', 'posts');
  const one = posts === 1;
  switch (status) {
    case 'checking':
      return 'We’re checking your month of posts against when you’re closed. It takes a minute or two, and you can leave this page.';
    case 'unchecked':
      return 'We couldn’t check your month of posts against when you’re closed, so please look through it yourself.';
    case 'going-out':
      return `${some} in your month ${one ? 'doesn’t' : 'don’t'} fit with when you’re closed, and ${one ? 'is' : 'are'} still going out: we couldn’t take ${one ? 'it' : 'them'} off your calendar. Please change ${one ? 'it' : 'them'} there.`;
    case 'changed':
      return `${some} in your month ${one ? 'doesn’t' : 'don’t'} fit with when you’re closed. ${one ? 'It won’t' : 'None of them will'} go out until you’ve had a look.`;
    case 'left-off':
      return `${some} we took off your calendar, because you were going to be closed, ${one ? 'is' : 'are'} still off it. If that has changed, you can put ${one ? 'it' : 'them'} back.`;
  }
};
export const MonthChecked: FC<{ month: NonNullable<LearningOn['month']> }> = ({ month }) => (
  <Notice tone="attention" testId="learning-month">
    {monthChecked(month)}{' '}
    <Link href="/month" className="underline">
      Look at your month
    </Link>
  </Notice>
);

export const LearningFacts: FC = () => {
  const { data, error, mutate } = useBusinessLearning();
  const { mutate: reloadLessons } = useBrandMemory();
  const reading = data?.on ? data.reading : null;
  const running = isReading(reading);
  const wasRunning = useRef(false);

  // how they sound is learned in the same read, and shows further down. One
  // that failed gives its allowance back just after it says so.
  useEffect(() => {
    if (wasRunning.current && !running) {
      void reloadLessons();
      void mutate();
    }
    wasRunning.current = running;
  }, [running, reloadLessons, mutate]);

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
  const shared = { pages: reading?.pages || [], maxLength: data.maxFactLength };
  const inUse = data.facts.confirmed.filter((f) => !f.over).length;

  return (
    <>
      {data.month && <MonthChecked month={data.month} />}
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
            {(reading || !!data.allowance.limit) && (
              <p className="text-[15px] leading-[1.6]" data-testid={reading ? 'learning-failed' : undefined}>
                {reading
                  ? reading.errorMessage
                  : 'Like anyone new to your team, we’d like to start by reading everything on your website: every main page and your blog. Then we’ll show you what we learned, and you put us right.'}
              </p>
            )}
            {!reading && !!data.allowance.limit && (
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
          {!!data.facts.suggested.length && reading?.status !== 'READY' && (
            <h2 className="text-[17px] font-[600]">Still to check from last time</h2>
          )}
          <ToCheck facts={data.facts.suggested} {...shared} />
          <Answered
            facts={data.facts.confirmed}
            {...shared}
            title={inUse ? `We can use ${count(inUse, 'fact', 'facts')} in your posts` : 'What you’ve said yes to'}
            text="You said yes to these, or told us yourself."
            testId="learning-confirmed"
          />
          {!!data.leftOut.length && (
            <Card testId="learning-left-out">
              <div className="flex flex-col gap-[4px]">
                <h3 className="text-[17px] font-[600]">In your business profile, but not in your posts</h3>
                <p className="text-[14px] leading-[1.6] text-textItemBlur">
                  These don’t match what’s on this page, so we leave them out. Please put them right in your{' '}
                  <Link href="/business-profile" className="underline">
                    business profile
                  </Link>
                  .
                </p>
              </div>
              <ul className="flex flex-col gap-[8px] text-[15px] leading-[1.5]">
                {data.leftOut.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </Card>
          )}
          <AddFact title={reading ? 'Is something missing?' : 'Rather tell us yourself?'} maxLength={data.maxFactLength} />
          <Answered
            facts={data.facts.turnedDown}
            {...shared}
            title="Not right"
            text="We don’t use these in your posts, and won’t ask you about them again."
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
                  const { problem } = await act(`/samples/${s.id}`, 'DELETE');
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
          maxLength={data.maxSampleLength}
          long
          testId="learning-sample-form"
          onCancel={() => setAdding(false)}
          onSave={async (text) => {
            const { problem } = await act('/samples', 'POST', { text });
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
            : data.allowance.limit
              ? 'Would you like us to get to know your business properly? We can read your whole website and your blog. '
              : 'You can tell us more about your business on its own page. '}
      <Link href="/learned" className="underline">
        What we’ve learned
      </Link>
    </Notice>
  );
};
