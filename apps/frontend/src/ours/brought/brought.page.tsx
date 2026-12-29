'use client';
// OURS: "What this brought you": one plain page a month. The posts that went
// out, the clicks on the owner's counted links and the owner's own answer to
// one question. Numbers we don't have are said to be missing, never shown as
// 0, and nothing here claims a sale the owner didn't tell us about.
import { FC, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { Notice, Shell } from '@gitroom/frontend/ours/captions/captions.page';
import { SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { CampaignsState } from '@gitroom/frontend/ours/campaigns/campaigns.page';
import { Card } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { listOf } from '@gitroom/frontend/ours/results/results.hooks';
import { Brought, useBrought, useBroughtStatus } from '@gitroom/frontend/ours/brought/brought.hooks';
import { LinksCard, SaveError, useSave } from '@gitroom/frontend/ours/brought/brought.links';
import { MonthAnswer, NOTE_MAX } from '@gitroom/nestjs-libraries/ours/brought/brought.config';

const count = (n: number) => new Intl.NumberFormat('en-GB').format(n);
const posts = (n: number) => `${count(n)} ${n === 1 ? 'post' : 'posts'}`;
// calendar months (YYYY-MM), not instants
const nameOf = (month: string) => newDayjs(`${month}-01`).format('MMMM');
const nameAndYear = (month: string) => newDayjs(`${month}-01`).format('MMMM YYYY');
// a calendar day (YYYY-MM-DD) where the business is, whatever the reader's zone
const dayOf = (day: string) => day.split('-').reverse().join('/');

const Fact: FC<{ value: string; small?: boolean; testId: string; children: ReactNode }> = ({ value, small, testId, children }) => (
  <div className="flex min-w-0 flex-col gap-[6px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px] mobile:p-[16px]" data-testid={testId}>
    <span className={clsx('font-[600] tabular-nums leading-[1.2]', small ? 'text-[19px]' : 'text-[34px]')}>{value}</span>
    <span className="text-[14px] leading-[1.5] text-textItemBlur [overflow-wrap:anywhere]">{children}</span>
  </div>
);

const SAID: Record<MonthAnswer, string> = { yes: 'Yes', no: 'Not that you know of', unsure: 'You’re not sure' };
const OWNER_SAID: Record<MonthAnswer, string> = { yes: 'Yes', no: 'Not that the owner knows of', unsure: 'The owner isn’t sure' };

// The month in three facts.
const InShort: FC<{ data: Brought }> = ({ data: { posts: p, clicks, question } }) => (
  <div className="grid grid-cols-3 gap-[12px] mobile:grid-cols-1" data-testid="brought-short">
    <Fact value={count(p.out)} testId="brought-posts-out">
      {p.out === 0 ? 'posts that we have a record of' : p.out === 1 ? 'post went out' : 'posts went out'}{p.channels.length > 0 && ` on ${listOf(p.channels.slice(0, 3))}${p.channels.length > 3 ? ` and ${p.channels.length - 3} more` : ''}`}
    </Fact>
    {clicks ? (
      <Fact value={count(clicks.total)} testId="brought-clicks-total">{clicks.total === 1 ? 'click' : 'clicks'} on your counted links</Fact>
    ) : (
      <Fact value="We don’t know" small testId="brought-clicks-total">if anyone clicked through to your website. There was no counted link</Fact>
    )}
    {question.answer ? (
      <Fact value={(question.isOwner ? SAID : OWNER_SAID)[question.answer]} small testId="brought-said">
        {question.answer === 'yes'
          ? `${question.isOwner ? 'You' : 'The owner'} told us a post brought in work`
          : `${question.isOwner ? 'Your' : 'Their'} answer on whether a post brought in work`}
      </Fact>
    ) : (
      <Fact value="We don’t know" small testId="brought-said">
        {question.canAnswer ? 'if a post brought you work. Only you can tell us, just below' : 'if a post brought in any work'}
      </Fact>
    )}
  </div>
);

const CHOICES: [MonthAnswer, string][] = [['yes', 'Yes'], ['no', 'Not that I know of'], ['unsure', 'I’m not sure']];

const Question: FC<{ data: Brought; onSaved: () => Promise<unknown>; onSwitched: () => void }> = ({ data, onSaved, onSwitched }) => {
  const { question, month, organizationId } = data;
  const id = useId();
  const [changing, setChanging] = useState(question.early);
  const [answer, setAnswer] = useState<MonthAnswer | null>(question.answer);
  const [note, setNote] = useState(question.note || '');
  const { save, busy, error, clear } = useSave(onSaved, onSwitched);
  // the form goes once it is saved, so the saved answer is read out instead
  const saved = useRef(false);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (changing || !saved.current || !said.current) return;
    saved.current = false;
    said.current.focus();
  }, [changing, question.answer]);
  const cancel = () => {
    setAnswer(question.answer);
    setNote(question.note || '');
    clear();
    setChanging(false);
  };
  if (question.answer && !changing) {
    return (
      <Card testId="brought-question">
        <h2 className="text-[17px] font-[600]">Did a post bring you work in {nameOf(month)}?</h2>
        <p ref={said} tabIndex={-1} className="text-[15px] leading-[1.6] outline-none" data-testid="brought-answer">
          {question.isOwner ? 'You' : 'The owner'} said: {CHOICES.find(([key]) => key === question.answer)![1]}
          {question.note && <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">. “{question.note}”</span>}
        </p>
        <SaveError error={error} testId="brought-answer-error" />
        {question.canAnswer && (
          <span className="self-start"><SecondaryButton testId="brought-answer-change" onClick={() => setChanging(true)}>Change your answer</SecondaryButton></span>
        )}
      </Card>
    );
  }
  const send = async () => {
    if (!answer) return;
    saved.current = true;
    if (await save('/ours/brought/answer', 'POST', { organizationId, month, answer, ...(answer === 'yes' && note.trim() ? { note } : {}) }, 'We couldn’t save your answer. Please try again.')) {
      setChanging(false);
    } else {
      saved.current = false;
    }
  };
  return (
    <Card testId="brought-question">
      <h2 className="text-[17px] font-[600]">Did a post bring you work in {nameOf(month)}?</h2>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        A call, a booking, someone who came in and mentioned it. We can’t see those, so we ask.
        {question.early && ' You answered before the month was over. Is it still right?'}
      </p>
      <form
        className="flex flex-col gap-[14px]"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <fieldset className="min-w-0">
          <legend className="sr-only">Did a post bring you work in {nameOf(month)}?</legend>
          <div className="flex flex-wrap gap-[8px]">
            {CHOICES.map(([key, label]) => (
              <label key={key} className="cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name={id}
                  checked={answer === key}
                  onChange={() => { setAnswer(key); clear(); }}
                  data-testid={`brought-answer-${key}`}
                />
                <span className="flex min-h-[44px] items-center rounded-full border border-newBorder px-[18px] text-[15px] peer-checked:border-btnPrimary peer-checked:bg-btnPrimary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-current peer-focus-visible:ring-offset-2">
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {answer === 'yes' && (
          <div className="flex flex-col gap-[6px]">
            <label htmlFor={`${id}-note`} className="text-[15px] font-[600]">
              What was it? <span className="font-[400] text-textItemBlur">(optional)</span>
            </label>
            <textarea
              id={`${id}-note`} rows={2} value={note} maxLength={NOTE_MAX} data-testid="brought-note" onChange={(e) => { setNote(e.target.value); clear(); }}
              placeholder="Two boiler services after the post about winter checks"
              className="w-full resize-y rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] py-[10px] text-[15px] leading-[1.5] outline-none focus:border-btnPrimary"
            />
            <span className="text-[13px] leading-[1.5] text-textItemBlur">Leave out customers’ names. We won’t use your words in a post or an advert.</span>
          </div>
        )}
        <SaveError error={error} testId="brought-answer-error" />
        {answer && (
          <span className="flex flex-wrap items-center gap-[10px]">
            <button
              type="submit" disabled={busy} data-testid="brought-answer-save"
              className="min-h-[44px] rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Save my answer'}
            </button>
            {question.answer && <SecondaryButton testId="brought-answer-cancel" disabled={busy} onClick={cancel}>Cancel</SecondaryButton>}
          </span>
        )}
      </form>
    </Card>
  );
};

const PostsCard: FC<{ data: Brought }> = ({ data: { posts: p, month } }) => (
  <Card testId="brought-posts">
    <h2 className="text-[17px] font-[600]">Posts that went out</h2>
    {p.out === 0 ? (
      <p className="text-[15px] leading-[1.6]">
        We have no record of a post going out in {nameOf(month)}.{' '}
        <Link href="/launches" className="underline">Open Calendar</Link>
      </p>
    ) : (
      <>
        {p.checked > 0 && (
          <p className="text-[15px] leading-[1.6]" data-testid="brought-reported">
            {p.interactions === null
              ? 'Your channels haven’t told us yet how these posts did.'
              : p.reported === p.out
              ? `So far your channels report ${count(p.interactions)} likes, comments, shares and other taps on ${p.out === 1 ? 'this post' : 'these posts'}.`
              : `So far your channels report ${count(p.interactions)} likes, comments, shares and other taps, on ${count(p.reported)} of these ${posts(p.out)}. We don’t have figures for the rest.`}
          </p>
        )}
        <ul className="flex flex-col divide-y divide-newBorder">
          {p.list.map((post) => (
            <li key={post.id} className="flex flex-col gap-[4px] py-[10px]" data-testid="brought-post">
              <span className="flex flex-wrap items-center gap-x-[10px] text-[13px] tabular-nums text-textItemBlur">
                <span>{dayOf(post.day)}</span>
                <span className="[overflow-wrap:anywhere]">{post.channel}</span>
                {post.repeats && <span>Repeats</span>}
                {post.url && (
                  <a href={post.url} target="_blank" rel="noopener noreferrer" className="underline" aria-label={`See the ${dayOf(post.day)} post on ${post.channel}`}>
                    See it
                  </a>
                )}
              </span>
              <span className="text-[15px] leading-[1.5] [overflow-wrap:anywhere]">{post.text || 'A post without words'}</span>
              {(post.reach !== null || post.interactions !== null) && (
                <span className="text-[13px] tabular-nums text-textItemBlur">
                  {[
                    post.reach !== null && `Views or people reached: ${count(post.reach)}`,
                    post.interactions !== null && `${count(post.interactions)} likes, comments, shares and other taps`,
                  ].filter(Boolean).join(' · ')}
                </span>
              )}
            </li>
          ))}
        </ul>
        {p.out > p.list.length && (
          <p className="text-[14px] text-textItemBlur">
            And {posts(p.out - p.list.length)} more, in <Link href="/launches" className="underline">your calendar</Link>.
          </p>
        )}
      </>
    )}
    {p.failed > 0 && (
      <Notice testId="brought-failed">
        {p.failed === 1 ? '1 post had a problem and may not have gone out.' : `${count(p.failed)} posts had a problem and may not have gone out.`}{' '}
        <Link href="/launches" className="underline">See why in Calendar</Link>
      </Notice>
    )}
    {p.sandbox > 0 && (
      <Notice tone="demo" testId="brought-sandbox">
        {p.sandbox === 1 ? '1 Sandbox post is' : `${count(p.sandbox)} Sandbox posts are`} left out. The Sandbox is for testing: nobody saw{' '}
        {p.sandbox === 1 ? 'it' : 'them'}.
      </Notice>
    )}
  </Card>
);

const CantSee: FC = () => (
  <Card testId="brought-cant-see">
    <h2 className="text-[17px] font-[600]">What we can’t see</h2>
    <ul className="flex list-disc flex-col gap-[6px] ps-[20px] text-[15px] leading-[1.6]">
      <li>Phone calls, visits and messages. That’s why we ask you.</li>
      <li>Clicks on any link that isn’t one of your counted links.</li>
      <li>Clicks on adverts you run. Google Ads and Meta Ads Manager count those.</li>
      <li>Likes and views for posts you made yourself in the calendar, or that repeat. We only collect those for posts we wrote that go out once.</li>
      <li>Posts you’ve deleted here, or on a channel you’ve disconnected.</li>
      <li>The earlier times a post went out, if you’ve changed it since and sent it again.</li>
    </ul>
  </Card>
);

const Months: FC<{ data: Brought; onPick: (month: string) => void; focus: (el: HTMLElement | null) => void }> = ({
  data: { month, soFar, earlier, later },
  onPick,
  focus,
}) => (
  <nav aria-label="Months" className="flex flex-wrap items-center gap-[12px]">
    {/* a new heading for each month, also one that was already loaded, so it takes the focus */}
    <h2 key={month} ref={focus} tabIndex={-1} className="text-[19px] font-[600] outline-none" data-testid="brought-month">
      {nameAndYear(month)}{soFar && ', so far'}
    </h2>
    {earlier && <SecondaryButton testId="brought-earlier" onClick={() => onPick(earlier)}>← {nameOf(earlier)}</SecondaryButton>}
    {later && <SecondaryButton testId="brought-later" onClick={() => onPick(later)}>{nameOf(later)} →</SecondaryButton>}
  </nav>
);

export const BroughtPage: FC = () => {
  const [month, setMonth] = useState<string | null>(null);
  const status = useBroughtStatus();
  const { data, error, isLoading, mutate, markSwitched, loadLatest } = useBrought(month);
  const org = data?.organizationId;
  const switched = useCallback(() => {
    if (org) markSwitched(org);
  }, [org, markSwitched]);
  // another month replaces the page, so whoever uses a keyboard or a screen
  // reader is taken to its heading
  const picked = useRef(false);
  const pick = (to: string) => {
    picked.current = true;
    setMonth(to);
  };
  const focus = useCallback((el: HTMLElement | null) => {
    if (!el || !picked.current) return;
    picked.current = false;
    el.focus();
  }, []);
  // a failed refresh keeps the page, so nothing typed is lost
  if (status.data?.on === false || !data || error instanceof BusinessSwitchedError) {
    return (
      <CampaignsState
        off={status.data?.on === false}
        error={error}
        loading={isLoading || (!data && !error)}
        retry={() => void mutate()}
      />
    );
  }
  const { clicks, question, askAbout } = data;
  return (
    <Shell>
      <div className="flex flex-col gap-[8px]">
        <h1 className="k-display text-[28px] mobile:text-[21px] leading-[1.15]" data-testid="brought-heading">What this brought you</h1>
        <p className="text-[16px] leading-[1.6] text-textItemBlur">Only what we can count, and what you tell us. When we don’t know, we say so.</p>
      </div>
      <Months data={data} onPick={pick} focus={focus} />
      {askAbout && (
        <Notice testId="brought-ask-about">
          Did a post bring you work in {nameOf(askAbout)}?{' '}
          <button type="button" className="underline" onClick={() => pick(askAbout)}>Tell us about {nameOf(askAbout)}</button>
        </Notice>
      )}
      <InShort data={data} />
      {(question.canAnswer || question.answer) && (
        <Question key={`${data.organizationId}:${data.month}`} data={data} onSaved={loadLatest} onSwitched={switched} />
      )}
      <LinksCard
        key={data.organizationId}
        data={data}
        since={clicks?.since ? dayOf(clicks.since) : null}
        monthName={nameOf(data.month)}
        organizationId={data.organizationId}
        onSaved={loadLatest}
        onSwitched={switched}
      />
      <PostsCard data={data} />
      <CantSee />
    </Shell>
  );
};
