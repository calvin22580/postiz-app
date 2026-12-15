'use client';
// OURS (2026-12-15): keep optional settings close to the drafts. Errors
// stay visible even if the owner closes the panel while a save is pending.
import type { FC, ReactNode } from 'react';

export const WeekOption: FC<{
  title: string;
  testId: string;
  message: string | null;
  children: ReactNode;
}> = ({ title, testId, message, children }) => (
  <section className="flex-auto min-w-0 has-[details[open]]:basis-full" data-testid={testId}>
    <details className="rounded-[10px] border border-newBorder bg-newBgColor">
      <summary className="cursor-pointer rounded-[10px] px-[12px] py-[12px] text-[14px] font-[600] focus-visible:ring-2 focus-visible:ring-btnPrimary">
        {title}
      </summary>
      <div className="flex flex-col gap-[16px] p-[16px] pt-[4px] [&_:focus-visible]:ring-2 [&_:focus-visible]:ring-btnPrimary">
        {children}
      </div>
    </details>
    {message && <div role="alert" className="py-[8px] text-[14px]">{message}</div>}
  </section>
);
