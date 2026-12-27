'use client';
// OURS: the way in from the calendar, called from upstream's
// launches.component.tsx by one marked line. Nothing while it is switched off,
// or before a channel that can take these posts is connected.
import { FC } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { BackToPost } from '@gitroom/frontend/ours/many-posts/many.posts.back';
import { useManyPosts } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';

export const ManyPostsLink: FC = () => {
  const { data } = useManyPosts();
  if (!data?.on || !data.channels.some((c) => !c.why)) return null;
  return (
    <p className="text-[14px] leading-[1.45]">
      Got a list of posts?{' '}
      <Link href="/many-posts" className={clsx('rounded-[4px] font-[600] underline underline-offset-4', focusRing)} data-testid="many-posts-link">
        Add them all at once
      </Link>{' '}
      <BackToPost />
    </p>
  );
};
