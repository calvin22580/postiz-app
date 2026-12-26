'use client';
// OURS (2026-12-20): the building blocks the plan screens share (Stripe or
// test billing in plan.page.tsx, Autumn billing in autumn.plan.tsx).
import { FC } from 'react';
import clsx from 'clsx';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';

// calendar dates (YYYY-MM-DD), not instants
export const formatDate = (date: string) => newDayjs(date).format('DD/MM/YYYY');

export const money = (minor: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);

export const Button: FC<{
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  testId?: string;
  // focused when it appears, after the button that was pressed has gone
  focus?: boolean;
}> = ({ children, onClick, disabled, primary, testId, focus }) => (
  <button
    type="button"
    autoFocus={focus}
    disabled={disabled}
    onClick={onClick}
    data-testid={testId}
    className={clsx(
      'min-h-[40px] px-[16px] py-[8px] rounded-[10px] text-[14px] font-[500] focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2',
      primary ? 'bg-btnPrimary text-white' : 'border border-newBorder',
      disabled && 'opacity-60'
    )}
  >
    {children}
  </button>
);

export const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 bg-newBgColorInner overflow-auto p-[40px] mobile:p-[16px]">
    <div className="max-w-[820px] mx-auto flex flex-col gap-[28px]">{children}</div>
  </div>
);

export const Card: FC<{ children: React.ReactNode; className?: string; testId?: string }> = ({
  children,
  className,
  testId,
}) => (
  <section
    data-testid={testId}
    className={clsx('flex flex-col gap-[16px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px]', className)}
  >
    {children}
  </section>
);

export const Notice: FC<{ children: React.ReactNode; tone?: 'plain' | 'attention'; testId?: string }> = ({
  children,
  tone = 'plain',
  testId,
}) => (
  <div
    role={tone === 'attention' ? 'alert' : undefined}
    data-testid={testId}
    className={clsx(
      'rounded-[10px] border px-[16px] py-[12px] text-[14px] leading-[1.6]',
      tone === 'attention' ? 'border-amber-500/40 bg-amber-500/10' : 'border-newBorder bg-newBgColor'
    )}
  >
    {children}
  </div>
);
