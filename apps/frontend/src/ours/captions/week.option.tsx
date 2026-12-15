'use client';
// OURS (2026-12-15): keep optional settings close to the drafts. Errors
// stay visible even if the owner closes the panel while a save is pending.
import type { FC, ReactNode } from 'react';
import clsx from 'clsx';

export const WeekOption: FC<{
  title: string;
  testId: string;
  message: string | null;
  children: ReactNode;
}> = ({ title, testId, message, children }) => (
  <section className="flex-auto min-w-0 has-[details[open]]:basis-full" data-testid={testId}>
    <details className="rounded-[10px] border border-newBorder bg-newBgColor">
      <summary className="cursor-pointer rounded-[10px] px-[12px] py-[12px] text-[14px] font-[600]">
        {title}
      </summary>
      {/* OURS (2026-12-15): the embedded settings use compact controls.
          Allow room for the full colour value and the widest UK nation. */}
      <div
        className={clsx(
          'flex flex-col gap-[16px] p-[16px] pt-[4px] [container-type:inline-size]',
          '[&_button]:min-h-[1.5em] [&_input[type=text]]:min-h-[1.6em] [&_input[type=text]]:min-w-[6.5em]',
          '[&_label:has(>select)]:flex-wrap [&_select]:min-h-[1.6em] [&_select]:max-w-full',
          '[@container(max-width:10em)]:[&_select]:px-[2px]'
        )}
      >
        {children}
      </div>
    </details>
    {message && <div role="alert" className="py-[8px] text-[14px]">{message}</div>}
  </section>
);
