'use client';
// OURS: two quicker ways to the same step, above the starter posts: photos,
// and a list the owner already has. Each shows only while it is switched on
// and one of their channels can take its posts, as on the calendar.
import { FC } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { BackToPost } from '@gitroom/frontend/ours/many-posts/many.posts.back';
import { useManyPosts } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { takeForFirstWeek } from '@gitroom/frontend/ours/many-posts/many.posts.store';
import { usePhotoPosts } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';

const link = clsx('inline-block rounded-[4px] py-[8px] font-[600] underline underline-offset-4', focusRing);

export const WaysIn: FC = () => {
  const { data: photos } = usePhotoPosts();
  const { data: list } = useManyPosts();
  const takesPhotos = !!photos?.on && photos.channels.some((c) => !c.why);
  const takesList = !!list?.on && list.channels.some((c) => !c.why);
  if (!takesPhotos && !takesList) return null;
  return (
    <div className="flex flex-col text-[15px] leading-[1.6]" data-testid="first-week-ways">
      {takesPhotos && (
        <p>
          <Link href="/photo-posts" className={link}>Send your photos</Link> and we write the posts.
        </p>
      )}
      {takesList && (
        <p>
          <Link href="/many-posts" className={link} onClick={() => takeForFirstWeek(list.organizationId)}>Paste a list of posts</Link> you already have. <BackToPost />
        </p>
      )}
    </div>
  );
};
