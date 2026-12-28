'use client';
// OURS: "Your first week" says that a month of posts can be written, to owners
// who have none yet. The menu's "Your month" is easily missed.
import { FC } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { useMonth } from '@gitroom/frontend/ours/month/month.hooks';
import { Notice } from '@gitroom/frontend/ours/plans/plan.ui';

export const MonthOffer: FC = () => {
  const { handsOffMonth } = useVariables();
  const { data } = useMonth(!!handsOffMonth);
  if (!handsOffMonth || !data?.enabled || data.afterTrial || data.month || !data.next?.canWrite) return null;
  return (
    <Notice testId="first-week-month">
      We can also write four weeks of posts for you, from what you tell us about your business. Nothing goes out until you approve it.{' '}
      <Link href="/month" className={clsx('rounded-[4px] font-[600] underline underline-offset-4', focusRing)}>
        See Your month
      </Link>
    </Notice>
  );
};
