'use client';
// OURS: data for the blog post card on the review screen (blog posts B1, B2).
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export type BlogPostStatus = 'WRITING' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'FAILED';

// Where a post for the owner's website stands (B2), from its calendar post
export type BlogSitePost =
  | { state: 'GONE'; canSendAgain: false }
  | {
      state: 'SCHEDULED' | 'SENT' | 'FAILED' | 'HELD' | 'REMOVED';
      channel: string;
      // disabled or needing to be connected again
      channelOff: boolean;
      // saved on the website as a draft, not published
      draft: boolean;
      date: string;
      url: string | null;
      // changed in the calendar after it was approved
      edited: boolean;
      canSendAgain: boolean;
    };

// The connected websites an approved post can go to
export interface BlogSites {
  on: boolean;
  // the kinds of website we can send to, by name
  kinds: string[];
  channels: { id: string; name: string; suffix: string | null; identifier: string }[];
}

export interface BlogPost {
  id: string;
  // the version shown, sent back with an approval or an edit
  version: string;
  // null: the owner copies the post into their website
  site: BlogSitePost | null;
  status: BlogPostStatus;
  // the owner's answer to "Anything new to tell customers?"
  news: string | null;
  title: string;
  // the summary search engines show under the title
  description: string;
  // "## " headings, "- " list items, blank lines between paragraphs
  body: string;
  words: number;
  facts: { field: string; value: string }[];
  // written from templates because no AI service is connected
  demo: boolean;
  errorMessage: string | null;
  startedAt: string;
  editedAt: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  rewritesLeft: number;
  // the version before the AI rewrites, which the owner can go back to
  previous: { title: string; description: string; body: string; edited: boolean } | null;
  // details in the owner's own words that the profile doesn't have
  notInProfile: string[];
}

export type BlogOverview =
  | { on: false }
  | {
      on: true;
      demo: boolean;
      allowance: { used: number; limit: number; resetsOn: string | null };
      maxRewrites: number;
      newsMax: number;
      // this month's answer, offered again after a failed or rejected post
      news: string | null;
      sites: BlogSites;
      // newest first
      posts: BlogPost[];
    };

// How soon to look again at a post on its way to the website: often at first,
// then each minute while a site that doesn't answer is tried again (up to
// about an hour and a half).
const lookAgain = (posts: BlogPost[]) => {
  const late = posts.flatMap((p) =>
    p.site?.state === 'SCHEDULED' ? [Date.now() - new Date(p.site.date).getTime()] : []
  ).filter((ms) => ms >= 0);
  if (!late.length) return 0;
  const latest = Math.min(...late);
  return latest < 3 * 60 * 1000 ? 5000 : latest < 2 * 60 * 60 * 1000 ? 60000 : 0;
};

export const useBlogPosts = () => {
  const fetch = useFetch();
  return useSWR<BlogOverview>(
    'ours-blog-posts',
    async () => {
      const res = await fetch('/ours/blog-posts');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    {
      refreshInterval: (data) =>
        !data?.on ? 0 : data.posts.some((p) => p.status === 'WRITING') ? 1500 : lookAgain(data.posts),
      revalidateOnFocus: false,
    }
  );
};
