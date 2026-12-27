'use client';
// OURS (2026-12-22): the guided first week on every other screen: a quiet line
// in the footer while it is under way, and one of the short questions when
// it is time to ask. Rendered by OursFooter; nothing for anyone it isn't for.
import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { usePathname } from 'next/navigation';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { FirstWeek, useFirstWeek, useFirstWeekActions } from '@gitroom/frontend/ours/first-week/first.week.hooks';

export const focusRing =
  'focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 focus-visible:ring-offset-newBgColorInner';

// One question, a few answers to tap and room for a line of text. Skipping it
// is an answer too: it never comes back.
const Question: FC<{ question: NonNullable<FirstWeek['question']> }> = ({ question }) => {
  const { answer } = useFirstWeekActions();
  const toaster = useToaster();
  const [choice, setChoice] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (skip: boolean) => {
    setBusy(true);
    const sent = await answer(skip ? { question: question.key } : { question: question.key, choice: choice!, note });
    setBusy(false);
    if (!sent) {
      toaster.show('We couldn’t save that. Please try again.', 'warning');
      return;
    }
    if (!skip) toaster.show('Thank you. That helps us make it better.', 'success');
    // the button that was pressed is gone with the question
    document.getElementById('first-week-help')?.focus({ preventScroll: true });
  };

  return (
    <section
      aria-labelledby="first-week-question"
      data-testid="first-week-question"
      className="fixed bottom-[20px] end-[20px] z-[100] flex max-h-[calc(100dvh-40px)] w-[360px] max-w-[calc(100vw-24px)] flex-col gap-[14px] overflow-y-auto rounded-[18px] border border-newBorder bg-newBgColorInner p-[20px] text-newTextColor shadow-menu mobile:bottom-[12px] mobile:end-[12px]"
    >
      <div className="flex items-start justify-between gap-[12px]">
        <h2 id="first-week-question" className="text-[17px] font-[600] leading-[1.35]">{question.title}</h2>
        <button
          type="button" disabled={busy} onClick={() => send(true)}
          className={clsx('-my-[10px] shrink-0 rounded-[6px] py-[10px] text-[14px] text-textItemBlur underline underline-offset-4', focusRing)}
        >
          Skip
        </button>
      </div>
      <div role="group" aria-labelledby="first-week-question" className="flex flex-wrap gap-[8px]">
        {question.choices.map((c) => (
          <button
            key={c.key} type="button" aria-pressed={choice === c.key} onClick={() => setChoice(c.key)}
            className={clsx(
              'min-h-[36px] rounded-full border-[2px] px-[14px] text-[14px]', focusRing,
              choice === c.key ? 'border-btnPrimary font-[600]' : 'border-newBorder hover:bg-newBgLineColor'
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      {choice && (
        <>
          <label className="flex flex-col gap-[6px] text-[14px]">
            {question.noteLabel}
            <textarea
              value={note} onChange={(event) => setNote(event.target.value)} maxLength={question.noteLength} rows={2}
              className={clsx('resize-none rounded-[10px] border-[2px] border-newBorder bg-newBgColorInner px-[12px] py-[8px]', focusRing)}
            />
          </label>
          <button
            type="button" disabled={busy} onClick={() => send(false)}
            className={clsx('min-h-[40px] self-start rounded-full bg-btnPrimary px-[20px] text-[14px] font-[600] text-white disabled:opacity-60', focusRing)}
          >
            Send
          </button>
        </>
      )}
    </section>
  );
};

export const FirstWeekPrompt: FC = () => {
  const path = usePathname();
  const { data } = useFirstWeek();
  if (!data?.on) return null;
  const done = Object.values(data.steps).filter(Boolean).length;
  return (
    <>
      {data.active && path !== '/first-week' && (
        <Link
          href="/first-week" data-testid="first-week-prompt"
          className={clsx('me-auto rounded-[4px] text-[13px] text-newTextColor underline underline-offset-4', focusRing)}
        >
          Continue your first week ({done} of {Object.keys(data.steps).length} done)
        </Link>
      )}
      <a
        id="first-week-help" href="/help.html" target="_blank" rel="noopener"
        className={clsx('me-[16px] rounded-[4px] hover:text-newTextColor hover:underline', focusRing)}
      >
        Help
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      {/* not over the plan screen, where they may be deciding, and how they
          heard of us not over the guide, where they read that a post is on its way */}
      {data.question && path !== '/plan' && !(data.question.key === 'heard' && path === '/first-week') && <Question key={data.question.key} question={data.question} />}
    </>
  );
};
