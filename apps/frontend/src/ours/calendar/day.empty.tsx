'use client';
// OURS (2026-12-24): what an empty Day says (QA R27-003). Phones and tablets
// open Calendar in Day, and with no channel and no post it was a date above a
// blank area. Without a plan nothing can be scheduled yet, so that comes
// first; then Add Channel, the toolbar button above. The plan is only read.
import { FC } from 'react';
import Link from 'next/link';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { usePlanOverview } from '@gitroom/frontend/ours/plans/plans.hooks';

export const dayEmptyText = (noPlan: boolean, channels: number) =>
  noPlan
    ? 'Nothing is scheduled. To schedule posts, start your free trial on Plan and usage, then add a channel.'
    : channels === 0
    ? 'Nothing is scheduled. Choose Add Channel to connect a social account, then add a post.'
    : 'Nothing is scheduled for this day.';

export const DayEmpty: FC<{ channels: number }> = ({ channels }) => {
  const user = useUser();
  const orgId = typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
  const { data: overview } = usePlanOverview(orgId);
  const noPlan = overview?.plan.status === 'ended' || overview?.plan.status === 'trial-ended';
  return (
    <div
      className="flex flex-col items-center gap-[10px] text-center text-[14px] leading-[1.5] text-textItemBlur px-[16px] py-[40px]"
      data-testid="day-empty"
    >
      <p>{dayEmptyText(noPlan, channels)}</p>
      {noPlan && (
        <Link href="/plan" className="underline text-textColor">
          Open Plan and usage
        </Link>
      )}
    </div>
  );
};
