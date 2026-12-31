'use client';
// OURS: one campaign ("Promote something"): what the owner told us, the posts
// to approve (the weekly posts' own cards and approve call, one at a time,
// exactly as the owner saw them) and the pieces to copy out.
import { FC, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useSWRConfig } from 'swr';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { type CaptionWeek, useCaptionChannels } from '@gitroom/frontend/ours/captions/captions.hooks';
import { ApproveAll, BatchNotice, BatchProgressNotice, ChannelsUnchecked, Notice, Shell, useBatch, useReview, WherePostsGo } from '@gitroom/frontend/ours/captions/captions.page';
import { CaptionCard } from '@gitroom/frontend/ours/captions/caption.card';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { BRAND_KIT_KEY } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { BrandKitPanel } from '@gitroom/frontend/ours/graphics/brand.kit.panel';
import { PHOTOS_KEY } from '@gitroom/frontend/ours/photos/photos.hooks';
import { PhotosPanel } from '@gitroom/frontend/ours/photos/photos.panel';
import { CampaignForm } from '@gitroom/frontend/ours/campaigns/campaign.form';
import { EmailPiece, GooglePiece, MetaPiece, WebsitePiece } from '@gitroom/frontend/ours/campaigns/campaign.pieces';
import { CampaignsState, datesOf, DEMO_NOTE } from '@gitroom/frontend/ours/campaigns/campaigns.page';
import { type Campaign, useCampaign, useCampaignsStatus } from '@gitroom/frontend/ours/campaigns/campaigns.hooks';
import { money } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';

const TABS = [
  ['posts', 'Posts'],
  ['google', 'Google advert'],
  ['meta', 'Facebook advert'],
  ['email', 'Email'],
  ['website', 'Website and window'],
] as const;
type Tab = (typeof TABS)[number][0];

const CampaignPosts: FC<{
  week: CaptionWeek;
  droppedCount: number;
  availability: ReturnType<typeof useCaptionChannels>;
  batch: ReturnType<typeof useBatch>;
  onChanged: () => Promise<unknown>;
  typedOpen: { current: number };
}> = ({ week, droppedCount, availability, batch, onChanged, typedOpen }) => {
  const review = useReview({ captions: week.captions, availability, batch, typedOpen });
  const waiting = week.captions.filter((c) => c.status === 'PENDING_APPROVAL');
  const approvedCount = week.captions.filter((c) => c.status === 'APPROVED').length;
  const days = week.captions.reduce((all, c) => {
    const key = newDayjs(c.scheduledFor).format('YYYY-MM-DD');
    (all[key] = all[key] || []).push(c);
    return all;
  }, {} as Record<string, CaptionWeek['captions']>);
  return (
    <section className="flex flex-col gap-[14px]" data-testid="campaign-posts">
      <div className="flex flex-col gap-[4px]">
        <h2 className="text-[18px] font-[600]">Posts for your channels</h2>
        <p className="text-[14px] leading-[1.6] text-textItemBlur">
          {review.manualOnly && waiting.length
            ? `${waiting.length} of ${week.captions.length} ${week.captions.length === 1 ? 'post is' : 'posts are'} ready to copy, each for the day it’s under.`
            : waiting.length
            ? `${waiting.length} of ${week.captions.length} ${week.captions.length === 1 ? 'post is' : 'posts are'} waiting for your yes. Nothing is posted until you approve it.`
            : `${approvedCount} of ${week.captions.length} ${week.captions.length === 1 ? 'post' : 'posts'} approved.`}
          {droppedCount > 0 && ` We left out ${droppedCount} more, because of something you hadn’t told us, an advertising rule or a platform’s own limits.`}
        </p>
      </div>
      <BrandKitPanel onSaved={onChanged} onBusy={review.setKitSaving} locked={review.kitLocked} />
      <PhotosPanel onChanged={onChanged} />
      <ChannelsUnchecked availability={availability} waiting={waiting.length} />
      <WherePostsGo review={review} waiting={waiting.length} approvedCount={approvedCount} />
      <ApproveAll
        batch={batch}
        // a post whose time has passed can't be scheduled any more
        waiting={waiting.filter((c) => new Date(c.scheduledFor).getTime() > Date.now() + week.minLeadMs)}
        captions={week.captions}
        destinationFor={review.destinationFor}
        brandVersion={review.brandVersion}
        typed={review.typed}
        saving={review.saving}
        label={(n) => `Approve ${n === 1 ? 'the post' : `all ${n} posts`}`}
        dayFormat="ddd DD/MM"
      />
      {Object.entries(days).map(([day, captions]) => (
        <div key={day} className="flex flex-col gap-[12px]" data-testid="campaign-day">
          <h3 className="text-[16px] font-[600]">{newDayjs(day).format('dddd DD/MM/YYYY')}</h3>
          {captions.map((c) => (
            // covered={false}: a new version from the profile alone would lose
            // what is being promoted, so these can be edited, not written again
            <CaptionCard key={c.id} week={week} covered={false} {...review.cardProps(c)} onChanged={onChanged} />
          ))}
        </div>
      ))}
    </section>
  );
};

const About: FC<{ campaign: Campaign }> = ({ campaign: { brief, currency } }) => (
  <p className="text-[15px] leading-[1.6] text-textItemBlur" data-testid="campaign-about">
    {[
      datesOf(brief),
      brief.price && `${money(brief.price, currency)}${brief.usualPrice ? ` (usually ${money(brief.usualPrice, currency)})` : ''}`,
      brief.conditions,
    ].filter(Boolean).join(' · ')}
  </p>
);

export const CampaignPage: FC<{ id: string }> = ({ id }) => {
  const [tab, setTab] = useState<Tab>('posts');
  const status = useCampaignsStatus();
  const { data, error, isLoading, isValidating, mutate, markSwitched, loadLatest, loaded, nextRead } = useCampaign(id);
  const campaign = data?.campaign;
  const org = data?.organizationId;
  const availability = useCaptionChannels(!error && campaign?.status === 'READY');
  const channelSwitched = availability.error instanceof BusinessSwitchedError;
  useEffect(() => {
    if (channelSwitched && org) markSwitched(org);
  }, [channelSwitched, org, markSwitched]);

  // As on the weekly posts: after "Approve all" the posts reload, and words
  // the owner typed stay on screen even if that fails. The brand kit and the
  // photos are part of each picture, so they reload too.
  const { mutate: mutateAll } = useSWRConfig();
  const typedOpen = useRef(0);
  const reloadForCard = useCallback(async () => {
    void mutateAll(BRAND_KIT_KEY);
    try {
      return await loadLatest();
    } finally {
      void mutateAll(PHOTOS_KEY);
    }
  }, [loadLatest, mutateAll]);
  const reload = useCallback(async () => {
    if (typedOpen.current > 0) return reloadForCard();
    void mutateAll(BRAND_KIT_KEY);
    try {
      return await mutate();
    } finally {
      void mutateAll(PHOTOS_KEY);
    }
  }, [mutate, mutateAll, reloadForCard]);
  const batch = useBatch(org, campaign?.id, isValidating, isValidating || !error ? reload : undefined, loaded, nextRead);

  // answers being changed after a campaign that couldn't be written stay on
  // screen when a read in the background fails
  const changing = campaign?.status === 'FAILED' && !(error instanceof BusinessSwitchedError);
  if (status.data?.on === false || !campaign || !org || (error && !changing)) {
    return (
      <CampaignsState
        off={status.data?.on === false}
        error={error}
        loading={isLoading || (!campaign && !error)}
        retry={() => void mutate()}
      >
        {batch.progress && <BatchProgressNotice progress={batch.progress} />}
        {batch.result && <BatchNotice result={batch.result} dayFormat="ddd DD/MM" />}
      </CampaignsState>
    );
  }

  return (
    <Shell>
      <Link href="/promote" className="self-start text-[14px] underline">All campaigns</Link>
      <div className="flex flex-col gap-[8px]">
        <h1 className="k-display text-[28px] leading-[1.15] mobile:text-[21px] [overflow-wrap:anywhere]" data-testid="campaign-heading">
          {campaign.brief.headline}
        </h1>
        <About campaign={campaign} />
      </div>
      {campaign.status === 'WRITING' && (
        <div className="flex items-center gap-[14px] rounded-[18px] border border-newBorder p-[28px]" data-testid="campaign-writing" aria-live="polite">
          <span className="h-[10px] w-[10px] shrink-0 animate-pulse rounded-full bg-btnPrimary" />
          <div className="flex flex-col gap-[4px]">
            <span className="text-[16px]">Writing your campaign</span>
            <span className="text-[14px] leading-[1.5] text-textItemBlur">
              This usually takes a minute or two. You can leave this page; we’ll keep going.
            </span>
          </div>
        </div>
      )}
      {campaign.status === 'FAILED' && (
        <>
          <div role="alert" data-testid="campaign-failed">
            <Notice>{campaign.errorMessage || 'Something went wrong while writing your campaign.'}</Notice>
          </div>
          <CampaignForm
            organizationId={org}
            currency={campaign.currency}
            before={campaign.brief}
            onSwitched={() => markSwitched(org)}
          />
        </>
      )}
      {campaign.status === 'READY' && campaign.posts && (
        <>
          {campaign.demo && <Notice tone="demo" testId="campaign-demo">{DEMO_NOTE}</Notice>}
          <div role="group" aria-label="In this campaign" className="flex flex-wrap gap-[8px]">
            {TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                data-testid={`campaign-tab-${key}`}
                onClick={() => setTab(key)}
                className={clsx(
                  'min-h-[36px] rounded-full border px-[14px] text-[14px] mobile:px-[10px]',
                  tab === key ? 'border-btnPrimary bg-btnPrimary text-white' : 'border-newBorder hover:bg-newBgColor'
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {/* hidden, not taken away: a post can hold words the owner is typing */}
          <div className={clsx(tab !== 'posts' && 'hidden')}>
            <CampaignPosts
              key={`${org}:${campaign.id}`}
              week={campaign.posts}
              droppedCount={campaign.droppedCount}
              availability={availability}
              batch={batch}
              onChanged={reloadForCard}
              typedOpen={typedOpen}
            />
          </div>
          {tab === 'google' && <GooglePiece campaign={campaign} />}
          {tab === 'meta' && <MetaPiece campaign={campaign} />}
          {tab === 'email' && <EmailPiece campaign={campaign} />}
          {tab === 'website' && <WebsitePiece campaign={campaign} />}
        </>
      )}
    </Shell>
  );
};
