'use client';
// OURS (2026-12-27): data for the link page screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type { PageLink, PagePost } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';

export interface LinkPageDraft {
  name: string;
  title: string;
  intro: string;
  phone: string;
  whatsapp: string;
  email: string;
  links: PageLink[];
  postsFrom: string | null;
}

export interface LinkPageOverview {
  organizationId: string;
  canChange: boolean;
  // what the page's address starts with
  base: string;
  saved: boolean;
  online: boolean;
  // it has been online, so its address stays
  nameFixed: boolean;
  // we took it down
  blocked: boolean;
  // when it was last saved; null before the first save
  version: string | null;
  page: LinkPageDraft;
  channels: { id: string; label: string }[];
}

// The menu's answer: is the link page switched on at all?
export const useLinkPageStatus = () => {
  const fetch = useFetch();
  return useSWR<{ on: boolean }>(
    'ours-link-page-status',
    async () => {
      const res = await fetch('/ours/link-page/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

export const useLinkPage = () => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<LinkPageOverview>(
    orgId ? ['ours-link-page', orgId] : null,
    async () => {
      const res = await fetch('/ours/link-page');
      if (!res.ok) throw new Error('load failed');
      const body = await res.json();
      if (!body?.page || !Array.isArray(body.channels)) throw new Error('load failed');
      if (body.organizationId !== orgId) throw new BusinessSwitchedError();
      return body;
    },
    {
      // never while the owner is typing
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
    }
  );
};

// The posts the page would show from this channel.
export const useLinkPagePosts = (channel: string | null) => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<PagePost[]>(
    orgId && channel ? ['ours-link-page-posts', orgId, channel] : null,
    async () => {
      const res = await fetch(`/ours/link-page/posts?channel=${encodeURIComponent(channel!)}`);
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false }
  );
};
