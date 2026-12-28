'use client';
// OURS (2026-12-25): the Help button in the corner of our signed-in screens,
// and the ways to reach a person that it opens. Rendered by OursFooter, so
// upstream's own <Support /> (Discord) stays untouched and off.
import { FC, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { usePathname } from 'next/navigation';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { useFirstWeek } from '@gitroom/frontend/ours/first-week/first.week.hooks';
import { chatLink, support } from '@gitroom/frontend/ours/support/support';

const row = clsx(
  'flex min-h-[44px] shrink-0 flex-col justify-center rounded-[10px] border border-newBorder px-[14px] py-[8px] hover:bg-newBgLineColor',
  focusRing
);

export const SupportButton: FC = () => {
  const [open, setOpen] = useState(false);
  // Nothing loads from Crisp until the customer asks for the chat. After that
  // the frame stays, hidden while closed, so they don't lose their place.
  const [chat, setChat] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // the help pages exist only while the guided first week is on
  const { data: firstWeek } = useFirstWeek();
  const email = legalFacts().contactEmail;
  // OURS (2026-12-28): on a phone or tablet it would lie over the button that
  // starts the free trial, so there it waits at the end of the plan screen until it's opened
  const onPlan = usePathname() === '/plan';

  useEffect(() => {
    if (!open) return;
    // a chat stays open while the customer tries things on the screen behind it
    const outside = (event: Event) => {
      if (!chat && !area.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, chat]);

  // The button that asked for the chat is gone by now, so the chat gets the focus.
  useEffect(() => {
    if (chat) frame.current?.focus();
  }, [chat]);

  // The button comes first, so Tab goes from it into what it opens.
  return (
    <div
      ref={area}
      className={clsx(
        'fixed bottom-[20px] end-[20px] z-[110] flex flex-col-reverse items-end gap-[10px] text-[14px] text-newTextColor mobile:bottom-[12px] mobile:end-[12px]',
        onPlan && !open && 'mobile:static'
      )}
    >
      <button
        ref={button} id="ours-support-button" type="button" aria-expanded={open} aria-controls={open ? 'ours-support' : undefined}
        onClick={() => setOpen(!open)}
        className={clsx('flex min-h-[44px] items-center gap-[8px] rounded-full bg-btnPrimary px-[18px] font-[600] text-white shadow-menu', focusRing)}
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5Z"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          />
        </svg>
        {open && chat ? 'Close chat' : 'Help'}
      </button>
      {(open || chat) && (
        <section
          id="ours-support"
          aria-labelledby="ours-support-title"
          className={clsx(
            'max-h-[calc(100dvh-96px)] max-w-[calc(100vw-24px)] flex-col overflow-y-auto gap-[12px] rounded-[18px] border border-newBorder bg-newBgColorInner p-[20px] shadow-menu',
            open ? 'flex' : 'hidden',
            chat ? 'h-[600px] w-[380px]' : 'w-[320px]'
          )}
        >
          <h2 id="ours-support-title" className="text-[17px] font-[600] leading-[1.35]">Need a hand?</h2>
          <p className="text-textItemBlur">{support.reply}</p>
          {chat ? (
            <>
              <p className="text-[13px] text-textItemBlur">
                Leave your email address in the chat, so we can still reach you if you’ve gone. Please don’t send passwords or card numbers. If the chat doesn’t
                open, email <a href={`mailto:${email}`} className={clsx('rounded-[4px] underline underline-offset-2', focusRing)}>{email}</a>.
              </p>
              <iframe ref={frame} src={chatLink(support.chat)} title="Live chat" className="min-h-[320px] w-full flex-1 rounded-[10px] border border-newBorder" />
            </>
          ) : (
            <>
              {support.chat && (
                <button type="button" onClick={() => setChat(true)} className={clsx(row, 'text-start')}>
                  <span className="font-[600]">Chat with us</span>
                  <span className="text-[13px] text-textItemBlur">Opens a chat run by Crisp, which saves cookies on this device so it can keep your chat going.</span>
                </button>
              )}
              <a href={`mailto:${email}`} className={row}>
                <span className="font-[600]">Email us</span>
                <span className="text-[13px] text-textItemBlur">{email}</span>
              </a>
              {firstWeek?.on && (
                <a href="/help.html" target="_blank" rel="noopener" className={row}>
                  <span className="font-[600]">Read the help pages</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
              <p className="text-[13px] text-textItemBlur">Please don’t send passwords or card numbers.</p>
            </>
          )}
        </section>
      )}
    </div>
  );
};
