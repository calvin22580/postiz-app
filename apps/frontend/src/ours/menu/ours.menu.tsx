'use client';
// OURS: our entries in the left menu. Spread into upstream's menu with one
// logged line in components/layout/top.menu.tsx (called inside upstream's
// useMenuItem hook, so this is a hook too).
import { ReactNode } from 'react';
import { useBroughtStatus } from '@gitroom/frontend/ours/brought/brought.hooks';
import { useCampaignsStatus } from '@gitroom/frontend/ours/campaigns/campaigns.hooks';
import { useConnectorStatus } from '@gitroom/frontend/ours/connector/connector.hooks';
import { useFirstWeek } from '@gitroom/frontend/ours/first-week/first.week.hooks';
import { usePhotoPosts } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';

// The menu rail is 64px wide and upstream's MenuItem cuts a label that does
// not fit (9-10px text), so our labels stay short enough for 64px of
// Instrument Sans at 10px ("Weekly posts", the longest, is about 63px; "Plan
// and usage" was 71px and "Business profile" 74px). The page's own name stays
// in the header: upstream's Title (components/layout/title.tsx) shows the
// first entry whose path matches, hidden ones included, so a hidden entry
// with the full name goes before each shortened one. TopMenu skips hidden
// entries, as it does for upstream's own.
const headerTitles = (t: (key: string, fallback: string) => string) => [
  {
    name: t('ours_business_profile', 'Business profile'),
    icon: null as ReactNode,
    path: '/business-profile',
    hide: true,
  },
  {
    name: t('ours_plan_usage', 'Plan and usage'),
    icon: null as ReactNode,
    path: '/plan',
    hide: true,
  },
  {
    name: t('ours_first_week', 'Your first week'),
    icon: null as ReactNode,
    path: '/first-week',
    hide: true,
  },
  {
    name: t('ours_photo_posts', 'Photos to posts'),
    icon: null as ReactNode,
    path: '/photo-posts',
    hide: true,
  },
  {
    name: t('ours_promote_something', 'Promote something'),
    icon: null as ReactNode,
    path: '/promote',
    hide: true,
  },
  {
    name: t('ours_what_this_brought_you', 'What this brought you'),
    icon: null as ReactNode,
    path: '/what-this-brought-you',
    hide: true,
  },
];

export const useOursFirstMenu = (
  t: (key: string, fallback: string) => string
) => {
  // "AI assistants" (Use Kanosena in Claude and ChatGPT) shows only while the
  // assistant connector is on
  const { data: connector } = useConnectorStatus();
  // "Promote" (one offer or event, a whole campaign) shows only while
  // campaigns are switched on
  const { data: campaigns } = useCampaignsStatus();
  // "Results" (What this brought you, a page a month) shows only while it is
  // switched on. On every plan: it counts the owner's own posts too.
  const { data: brought } = useBroughtStatus();
  // "First week" shows only to a new owner, until it is done or put away
  const { data: firstWeek } = useFirstWeek();
  // "Photo posts" shows only while photos into posts is on
  const { data: photoPosts } = usePhotoPosts();
  // "Weekly posts", and "What worked", which counts only those, show only on a
  // plan that includes them. Standard covers scheduling the owner's own posts.
  // Hidden rather than left out, so each page keeps its name in the header.
  // Until the plan is known they wait, so they don't come and go on Standard;
  // when it can't be read they show, and the pages explain.
  const { data: features, error } = usePlanFeatures(useUser()?.orgId);
  const hide = features ? !features.weeklyPosts : !error;
  return [
    ...headerTitles(t),
    ...(firstWeek?.on && firstWeek.active
      ? [
          {
            name: t('ours_menu_first_week', 'First week'),
            icon: (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M10 6h11M10 12h11M10 18h11M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ),
            path: '/first-week',
          },
        ]
      : []),
    ...(photoPosts?.on
      ? [
          {
            name: t('ours_menu_photo_posts', 'Photo posts'),
            icon: (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM4 16l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9h.01"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ),
            path: '/photo-posts',
          },
        ]
      : []),
    {
      name: t('ours_menu_business', 'Business'),
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
        >
          <path
            d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 10h.01M15 10h.01"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/business-profile',
    },
    {
      name: t('ours_weekly_posts', 'Weekly posts'),
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
        >
          <path
            d="M8 3v3M16 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8 13h8M8 16.5h5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/captions',
      hide,
    },
    ...(campaigns?.on
      ? [
          {
            name: t('ours_menu_promote', 'Promote'),
            icon: (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M4 10v4h3l9 5V5l-9 5H4ZM7 14l1.5 6H11l-1.3-4.5M19 9.5a4 4 0 0 1 0 5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ),
            path: '/promote',
          },
        ]
      : []),
    {
      name: t('ours_what_worked', 'What worked'),
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
        >
          <path
            d="M3 17l5-5 4 4 8-8M15 8h5v5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/results',
      hide,
    },
    ...(brought?.on
      ? [
          {
            name: t('ours_menu_results', 'Results'),
            icon: (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M11 4.5a8.5 8.5 0 1 0 8.5 8.5H11V4.5ZM15 3v6h6a6 6 0 0 0-6-6Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ),
            path: '/what-this-brought-you',
          },
        ]
      : []),
    {
      name: t('ours_menu_plan', 'Plan'),
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
        >
          <path
            d="M4 20V10M10 20V4M16 20v-7M22 20H2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      path: '/plan',
    },
    ...(connector?.on
      ? [
          {
            name: t('ours_ai_assistants', 'AI assistants'),
            icon: (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ),
            path: '/connect-claude',
          },
        ]
      : []),
  ];
};
