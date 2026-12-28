'use client';
// OURS (2026-12-28): what the plan has done so far, under the plan and its
// buttons on Plan and usage. Nothing at all until a post has gone out, and
// nothing while it loads or when it can't: the plan is what the page is for.
import { FC } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { Card } from './plan.ui';

interface SoFar {
  organizationId: string;
  // a post on several channels counts once
  sent: number;
  channels: number;
  scheduled: number;
  // some posts repeat, and are in neither number
  repeats: boolean;
}

const usePostsSoFar = (orgId: string) => {
  const fetch = useFetch();
  return useSWR<SoFar>(
    ['ours-posts-so-far', orgId],
    async () => {
      const res = await fetch('/ours/posts-so-far');
      if (!res.ok) throw new Error('load failed');
      const data: SoFar = await res.json();
      if (data?.organizationId !== orgId) throw new BusinessSwitchedError();
      return data;
    },
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
};

export const PostsSoFar: FC<{ orgId: string }> = ({ orgId }) => {
  const { data, error } = usePostsSoFar(orgId);
  if (error || !data?.sent) return null;
  const { sent, channels, scheduled, repeats } = data;
  return (
    <Card testId="plan-posts-so-far" className="gap-[8px]">
      <h2 className="text-[17px] font-[600]">Your posts so far</h2>
      <p className="text-[14px]">
        {sent === 1 ? '1 post has' : `${sent} posts have`} gone out on {channels} {channels === 1 ? 'channel' : 'channels'}.
        {scheduled > 0 && ` ${scheduled} more ${scheduled === 1 ? 'is' : 'are'} scheduled.`}
        {channels > 1 && ' A post to two channels counts as two.'}
        {repeats && ' Repeating posts aren’t counted.'}{' '}
        {/* the calendar opens on today, which is often empty */}
        <Link href="/launches?display=list&list=published" className="underline">See your posts</Link>
      </p>
    </Card>
  );
};
