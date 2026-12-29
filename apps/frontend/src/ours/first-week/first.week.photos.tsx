'use client';
// OURS (2026-12-28): a quicker way to the same step, above the starter posts.
// Shown only while photos can be turned into posts and one of the owner's
// channels can take them, as on the calendar.
import { FC } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { usePhotoPosts } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';

const link = clsx('inline-block rounded-[4px] py-[8px] font-[600] underline underline-offset-4', focusRing);

export const PhotosFirst: FC = () => {
  const { data } = usePhotoPosts();
  if (!data?.on || !data.channels.some((channel) => !channel.why)) return null;
  return (
    <p className="text-[15px] leading-[1.6]" data-testid="first-week-photos">
      <Link href="/photo-posts" className={link}>Send your photos</Link> and we write the posts.
    </p>
  );
};
