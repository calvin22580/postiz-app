'use client';
// OURS: "Promote something". One offer, event, new thing or quiet spell,
// told once, becomes posts for each channel, a Google advert, a Facebook and
// Instagram advert, an email and words for the website and the window.
import { FC, ReactNode, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { LoadingState, Notice, PrimaryButton, Shell } from '@gitroom/frontend/ours/captions/captions.page';
import { BusinessSwitchedError, profileNavigation } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { NotFoundError } from '@gitroom/frontend/ours/captions/captions.hooks';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';
import { CampaignForm } from '@gitroom/frontend/ours/campaigns/campaign.form';
import { campaignsUsedMessage } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import { CampaignsOverview, CampaignStatus, useCampaigns, useCampaignsStatus } from '@gitroom/frontend/ours/campaigns/campaigns.hooks';

export const DEMO_NOTE = 'Demo mode: no AI service is connected, so this is written from fixed templates. It shows how it works, not how it would read.';

// calendar dates (YYYY-MM-DD), not instants
export const datesOf = ({ startsOn, endsOn }: { startsOn: string; endsOn?: string }) => {
  const day = (date: string) => newDayjs(date).format('DD/MM/YYYY');
  return endsOn && endsOn !== startsOn ? `${day(startsOn)} to ${day(endsOn)}` : day(startsOn);
};

// The states both screens share while there is nothing of their own to show.
// children: what the owner still has to be told, whatever failed.
export const CampaignsState: FC<{ error?: Error; loading: boolean; off: boolean; retry: () => void; children?: ReactNode }> = ({ error, loading, off, retry, children }) => {
  if (off) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">This isn’t open yet</h1>
        <p className="text-[16px] leading-[1.6] text-textItemBlur" data-testid="campaigns-off">
          You can write and schedule your own posts in the calendar.
        </p>
        <Link href="/launches" className="flex h-[44px] items-center self-start rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white">
          Open Calendar
        </Link>
      </Shell>
    );
  }
  if (error instanceof BusinessSwitchedError) {
    return (
      <Shell>
        <div role="alert" className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="campaigns-switched">
          <h1 className="text-[16px] font-[600]">You switched to another business in another tab or window.</h1>
          <p className="text-[15px] leading-[1.6] text-textItemBlur">Reload this page before making any changes, so everything goes onto the right business.</p>
          <PrimaryButton onClick={() => profileNavigation.reload()}>Reload this page</PrimaryButton>
        </div>
      </Shell>
    );
  }
  if (error instanceof NotFoundError) {
    return (
      <Shell>
        <div role="alert" className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="campaigns-not-found">
          <h1 className="text-[16px] font-[600]">We can’t find that campaign.</h1>
          <p className="text-[15px] leading-[1.6] text-textItemBlur">
            It may belong to another of your businesses. If you switched business in another tab, reload this page first.
          </p>
          <Link href="/promote" className="text-[14px] underline">All campaigns</Link>
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      {loading ? (
        <LoadingState />
      ) : (
        <div role="alert" className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="campaigns-error">
          {children}
          <h1 className="text-[15px]">We couldn’t load this just now.</h1>
          <PrimaryButton onClick={retry}>Try again</PrimaryButton>
        </div>
      )}
    </Shell>
  );
};

const STATUS: Record<CampaignStatus, string> = { WRITING: 'Being written', READY: 'Ready', FAILED: 'Couldn’t be written' };

const CampaignList: FC<{ campaigns: CampaignsOverview['campaigns'] }> = ({ campaigns }) => (
  <section className="flex flex-col gap-[10px]" data-testid="campaigns-list">
    <h2 className="text-[18px] font-[600]">Your campaigns</h2>
    <ul className="flex flex-col gap-[8px]">
      {campaigns.map((c) => (
        <li key={c.id}>
          <Link
            href={`/promote/${c.id}`}
            className="flex items-center justify-between gap-[12px] rounded-[14px] border border-newBorder px-[16px] py-[12px] hover:bg-newBgColor"
          >
            <span className="flex min-w-0 flex-col gap-[2px]">
              <span className="text-[15px] font-[600] [overflow-wrap:anywhere]">{c.headline}</span>
              <span className="text-[13px] tabular-nums text-textItemBlur">{datesOf(c)}</span>
            </span>
            <span className={clsx('k-sticker shrink-0', c.status === 'READY' ? 'k-sticker-ok' : c.status === 'FAILED' ? 'k-sticker-off' : 'k-sticker-wait')}>
              {STATUS[c.status]}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  </section>
);

export const CampaignsPage: FC = () => {
  const status = useCampaignsStatus();
  const { data, error, isLoading, mutate, markSwitched } = useCampaigns();
  const { data: features } = usePlanFeatures(data?.organizationId);
  // Once open, the form stays for that business: the list reloads when a
  // campaign starts, and the last one allowed would take away the form with
  // whatever it had to say.
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (data && data.left > 0 && openFor !== data.organizationId) setOpenFor(data.organizationId);
  // a failed read keeps the page, so no typed answers are lost
  if (status.data?.on === false || !data || error instanceof BusinessSwitchedError) {
    return (
      <CampaignsState
        off={status.data?.on === false}
        error={error}
        loading={isLoading || (!data && !error)}
        retry={() => void mutate()}
      />
    );
  }
  return (
    <Shell>
      <div className="flex flex-col gap-[8px]">
        <h1 className="k-display text-[28px] mobile:text-[21px] leading-[1.15]">Promote something</h1>
        <p className="text-[16px] leading-[1.6] text-textItemBlur">
          Tell us about one thing. We’ll write the posts, a Google advert, a Facebook and Instagram advert, an email and
          a sign for your window, all telling the same story.
        </p>
      </div>
      {data.demo && <Notice tone="demo" testId="campaigns-demo">{DEMO_NOTE}</Notice>}
      {!data.profileReady ? (
        <div className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="campaigns-profile-first">
          <p className="text-[15px] leading-[1.6]">
            We write as your business, so tell us about it first.{' '}
            {features?.websiteReads === false ? 'Your name and what you do are enough to start.' : 'Your website’s address is enough to start.'}
          </p>
          <Link href="/business-profile" className="flex h-[44px] items-center rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white">
            Tell us about your business
          </Link>
        </div>
      ) : data.left > 0 || openFor === data.organizationId ? (
        <CampaignForm
          key={data.organizationId}
          organizationId={data.organizationId}
          currency={data.currency}
          onSwitched={() => markSwitched(data.organizationId)}
        />
      ) : (
        <Notice testId="campaigns-none-left">
          {campaignsUsedMessage(data.limit, data.trial)}
        </Notice>
      )}
      {data.campaigns.length > 0 && <CampaignList campaigns={data.campaigns} />}
    </Shell>
  );
};
