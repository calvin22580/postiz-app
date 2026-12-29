'use client';
// OURS: data for the "Promote something" screens.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { type CaptionWeek, usePostsToReview } from '@gitroom/frontend/ours/captions/captions.hooks';
import type { CampaignBrief } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import type { CampaignPieces } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.checks';

export type CampaignStatus = 'WRITING' | 'READY' | 'FAILED';

export interface CampaignsOverview {
  organizationId: string;
  // written from templates, because no AI service is connected
  demo: boolean;
  profileReady: boolean;
  // campaigns in any 30 days (or the free trial), and how many of them are left
  trial: boolean;
  limit: number;
  left: number;
  currency: string;
  // newest first
  campaigns: (CampaignBrief & { id: string; status: CampaignStatus; startedAt: string })[];
}

export interface Campaign {
  id: string;
  status: CampaignStatus;
  errorMessage: string | null;
  startedAt: string;
  demo: boolean;
  // posts that broke one of our rules and were left out
  droppedCount: number;
  brief: CampaignBrief;
  currency: string;
  pieces: CampaignPieces | null;
  // when to run its adverts, in words: null for today, or for no last day
  advertDays: { from: string | null; until: string | null };
  // the owner's page with a label on it for each place
  links: { google: string | null; meta: string | null; email: string | null };
  // the email's address is a counted link ("What this brought you")
  emailCounted: boolean;
  // its posts, in the shape of a week of them
  posts: CaptionWeek | null;
}

export interface CampaignResponse {
  organizationId: string;
  campaign: Campaign;
}

// The menu's answer: are campaigns switched on at all?
export const useCampaignsStatus = () => {
  const fetch = useFetch();
  return useSWR<{ on: boolean }>(
    'ours-campaigns-status',
    async () => {
      const res = await fetch('/ours/campaigns/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

const isOverview = (body: unknown): body is CampaignsOverview =>
  !!body && Array.isArray((body as CampaignsOverview).campaigns) && !!(body as CampaignsOverview).organizationId;

const pollWriting = (data: CampaignsOverview) => (data.campaigns.some((c) => c.status === 'WRITING') ? 1500 : 0);

export const useCampaigns = () =>
  usePostsToReview({
    enabled: true,
    key: (orgId) => `ours-campaigns:${orgId}`,
    path: '/ours/campaigns',
    valid: isOverview,
    pollEvery: pollWriting,
  });

const isCampaignResponse = (body: unknown): body is CampaignResponse =>
  !!body && !!(body as CampaignResponse).campaign?.brief && !!(body as CampaignResponse).organizationId;

const pollCampaign = (data: CampaignResponse) => (data.campaign.status === 'WRITING' ? 1500 : 0);

export const useCampaign = (id: string) =>
  usePostsToReview({
    enabled: true,
    key: (orgId) => `ours-campaign:${orgId}:${id}`,
    path: `/ours/campaigns/${encodeURIComponent(id)}`,
    valid: isCampaignResponse,
    pollEvery: pollCampaign,
  });
