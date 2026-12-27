'use client';
// OURS: the pages behind the one "Results" menu entry, side by side. A new
// results page joins by adding its line here, and leaves the menu alone.
import { FC } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';
import { usePostResultsStatus } from '@gitroom/frontend/ours/post-results/post.results.hooks';

export const ResultsTabs: FC<{ current: '/post-results' | '/results' }> = ({ current }) => {
  const { data: status } = usePostResultsStatus();
  // "What worked" counts only the posts we write each week, so it shows only
  // on a plan that includes them
  const { data: features } = usePlanFeatures(useUser()?.orgId);
  if (!status?.on) {
    return null;
  }
  const pages = [
    { path: '/post-results', name: 'How your posts did' },
    ...(features?.weeklyPosts || current === '/results' ? [{ path: '/results', name: 'What worked' }] : []),
  ];
  if (pages.length < 2) {
    return null;
  }
  return (
    <nav aria-label="Results" className="flex gap-[20px] overflow-x-auto border-b border-newBorder" data-testid="results-tabs">
      {pages.map(({ path, name }) => (
        <Link
          key={path}
          href={path}
          aria-current={path === current ? 'page' : undefined}
          className={clsx(
            'flex min-h-[44px] shrink-0 items-center border-b-[2px] text-[15px] font-[500]',
            path === current ? 'border-btnPrimary' : 'border-transparent text-textItemBlur'
          )}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
};
