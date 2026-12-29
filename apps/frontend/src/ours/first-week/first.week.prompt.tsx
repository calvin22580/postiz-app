'use client';
// OURS (2026-12-22): the guided first week on every other screen: a quiet line
// in the footer while it is under way, and one of the two short questions when
// it is time to ask. Rendered by OursFooter; nothing for anyone it isn't for.
import { FC, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { usePathname } from 'next/navigation';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { FirstWeek, useFirstWeek, useFirstWeekActions } from '@gitroom/frontend/ours/first-week/first.week.hooks';

export const focusRing =
  'focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 focus-visible:ring-offset-newBgColorInner';

// One question, a few answers to tap and room for a line of text. Skipping it
// is an answer too: it never comes back. It sits above the Help button, and
// on a phone it is one line until they open it, so the screen stays theirs.
const Question: FC<{ question: NonNullable<FirstWeek['question']> }> = ({ question }) => {
  const { answer } = useFirstWeekActions();
  const toaster = useToaster();
  const [choice, setChoice] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);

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
    document.getElementById('ours-support-button')?.focus({ preventScroll: true });
  };

  return (
    // a page with a bar of its own along the bottom says how tall it is: the question sits above it
    <section
      aria-labelledby="first-week-question"
      data-testid="first-week-question"
      className={clsx(
        'fixed bottom-[max(76px,var(--ours-bottom-bar,0px))] end-[20px] z-[100] flex max-h-[calc(100dvh-max(76px,var(--ours-bottom-bar,0px))-20px)] w-[360px] max-w-[calc(100vw-24px)] flex-col gap-[14px] overflow-y-auto rounded-[18px] border border-newBorder bg-newBgColorInner p-[20px] text-newTextColor shadow-menu mobile:bottom-[max(68px,var(--ours-bottom-bar,0px))] mobile:end-[12px]',
        !open && 'mobile:w-auto mobile:py-[8px] mobile:pe-[8px] mobile:ps-[14px]'
      )}
    >
      <div className={clsx('flex items-start justify-between gap-[12px]', !open && 'mobile:items-center mobile:gap-[8px]')}>
        <h2
          ref={title} id="first-week-question" tabIndex={-1}
          className={clsx('text-[17px] font-[600] leading-[1.35] outline-none', !open && 'mobile:me-auto mobile:text-[14px]')}
        >
          {question.title}
        </h2>
        {!open && (
          <button
            type="button" disabled={busy}
            onClick={() => {
              setOpen(true);
              // the button that was pressed goes as the question opens
              title.current?.focus();
            }}
            className={clsx('hidden min-h-[44px] shrink-0 rounded-[10px] bg-btnPrimary px-[14px] text-[14px] font-[600] text-white disabled:opacity-60 mobile:block', focusRing)}
          >
            Answer
          </button>
        )}
        <button
          type="button" disabled={busy} onClick={() => send(true)}
          className={clsx(
            '-my-[10px] shrink-0 rounded-[6px] py-[10px] text-[14px] text-textItemBlur underline underline-offset-4', focusRing,
            !open && 'mobile:my-0 mobile:min-h-[44px] mobile:px-[8px]'
          )}
        >
          Skip
        </button>
      </div>
      <div role="group" aria-labelledby="first-week-question" className={clsx('flex flex-wrap gap-[8px]', !open && 'mobile:hidden')}>
        {question.choices.map((c) => (
          <button
            key={c.key} type="button" aria-pressed={choice === c.key} onClick={() => setChoice(c.key)}
            className={clsx(
              'min-h-[36px] rounded-[10px] border-[2px] px-[14px] text-[14px]', focusRing,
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
            Anything to add? (optional)
            <textarea
              value={note} onChange={(event) => setNote(event.target.value)} maxLength={question.noteLength} rows={2}
              className={clsx('resize-none rounded-[10px] border-[2px] border-newBorder bg-newBgColorInner px-[12px] py-[8px]', focusRing)}
            />
          </label>
          <button
            type="button" disabled={busy} onClick={() => send(false)}
            className={clsx('min-h-[40px] self-start rounded-[10px] bg-btnPrimary px-[20px] text-[14px] font-[600] text-white disabled:opacity-60', focusRing)}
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
          className={clsx('me-auto mobile:basis-full rounded-[4px] text-[13px] text-newTextColor underline underline-offset-4', focusRing)}
        >
          Continue your first week ({done} of {Object.keys(data.steps).length} done)
        </Link>
      )}
      {/* not over the plan screen, where they may be deciding */}
      {data.question && path !== '/plan' && <Question key={data.question.key} question={data.question} />}
    </>
  );
};
