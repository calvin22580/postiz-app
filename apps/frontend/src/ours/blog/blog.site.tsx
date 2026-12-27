'use client';
// OURS: blog posts B2. Where an approved post goes: published on the owner's
// connected website on a date they choose, saved there as a draft, or copied
// by hand. Then where a sent post stands, from its calendar post.
import { FC, Ref, useState } from 'react';
import Link from 'next/link';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { DatePicker } from '@gitroom/frontend/components/launches/helpers/date.picker';
import { labelText } from '@gitroom/frontend/ours/channels/channel.label';
import { BlogSites, BlogSitePost } from '@gitroom/frontend/ours/blog/blog.hooks';

export type SiteWay = 'publish' | 'draft' | 'copy';

const nameOf = (c: { name: string; suffix: string | null }) => labelText(c.name, c.suffix);
const dateAndTime = (date: string) => newDayjs(date).format('DD/MM/YYYY [at] HH:mm');

// What the owner has chosen. The first website and tomorrow morning are only
// a starting point: nothing is sent until they press the button, which says
// what it does.
// copy: the owner can choose to copy it in instead. With no website when the
// post was first shown, that stays chosen if one is connected meanwhile, so
// the button never turns from "Approve" into "Approve and schedule" by itself.
export const useSiteChoice = (sites: BlogSites, copy = true) => {
  const [picked, setWay] = useState<SiteWay>(copy && !sites.channels.length ? 'copy' : 'publish');
  const [channelId, setChannelId] = useState<string | null>(null);
  const [date, setDate] = useState(() => newDayjs().add(1, 'day').hour(9).minute(0).second(0));
  // Kept once shown: if that website goes (disabled in another tab, say), the
  // owner picks again, so a post never moves to another one by itself.
  if (channelId === null && sites.channels.length) {
    setChannelId(sites.channels[0].id);
  }
  const channel = sites.channels.find((c) => c.id === channelId);
  const way: SiteWay = sites.channels.length ? picked : 'copy';
  return {
    way,
    setWay,
    channel,
    setChannelId,
    date,
    setDate,
    body: channel
      ? {
          integrationId: channel.id,
          ...(way === 'draft' ? { draft: true } : { date: date.toDate().toISOString() }),
        }
      : null,
  };
};

type Choice = ReturnType<typeof useSiteChoice>;

export const SitePicker: FC<{
  sites: BlogSites;
  choice: Choice;
  postId: string;
  copy?: boolean;
  disabled?: boolean;
  ref?: Ref<HTMLFieldSetElement>;
}> = ({
  sites,
  choice,
  postId,
  copy = true,
  disabled,
  ref,
}) => {
  if (!sites.channels.length) {
    return (
      <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="blog-site-connect">
        Is your website built with {sites.kinds.join(' or ')}? Connect it from{' '}
        <Link href="/launches" className="underline">
          your calendar
        </Link>{' '}
        with Add Channel, and we can put approved posts on it for you. Otherwise, copy them into your website yourself.
      </p>
    );
  }
  const options: { way: SiteWay; label: string; hint: string }[] = [
    { way: 'publish', label: 'Publish it on my website', hint: 'It goes live on the date you choose.' },
    { way: 'draft', label: 'Save it as a draft on my website', hint: 'It’s sent straight away, and you publish it from there.' },
    ...(copy ? [{ way: 'copy' as const, label: 'I’ll copy it in myself', hint: 'Nothing is sent to your website.' }] : []),
  ];
  return (
    <fieldset
      ref={ref}
      tabIndex={-1}
      disabled={disabled}
      className="flex flex-col gap-[14px] rounded-[10px] border border-newBorder bg-newBgColorInner p-[14px] outline-none"
      data-testid="blog-site"
    >
      <legend className="sr-only">Where should this post go?</legend>
      <span aria-hidden="true" className="text-[14px] font-[500]">
        Where should this post go?
      </span>
      <div className="flex flex-col gap-[10px]">
        {options.map((o) => (
          <label key={o.way} className="flex items-start gap-[10px] cursor-pointer">
            <input
              type="radio"
              name={`blog-site-${postId}`}
              checked={choice.way === o.way}
              onChange={() => choice.setWay(o.way)}
              data-testid={`blog-site-${o.way}`}
              className="mt-[4px] accent-btnPrimary"
            />
            <span className="flex flex-col">
              <span className="text-[14px]">{o.label}</span>
              <span className="text-[13px] leading-[1.5] text-textItemBlur">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {choice.way !== 'copy' && (
        <>
          {(sites.channels.length > 1 || !choice.channel || choice.way === 'publish') && (
            <div className="flex flex-wrap items-end gap-[14px]">
              {(sites.channels.length > 1 || !choice.channel) && (
                <label className="flex flex-col gap-[6px]">
                  <span className="text-[13px] text-textItemBlur">Website</span>
                  <select
                    value={choice.channel?.id || ''}
                    onChange={(e) => choice.setChannelId(e.target.value)}
                    data-testid="blog-site-channel"
                    className="h-[44px] max-w-full rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px] outline-none focus:border-btnPrimary"
                  >
                    {!choice.channel && <option value="">Choose a website</option>}
                    {sites.channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {nameOf(c)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {choice.way === 'publish' && (
                <div className="flex flex-col gap-[6px]" data-testid="blog-site-date">
                  <span className="text-[13px] text-textItemBlur">Date and time</span>
                  <div className="flex -ms-[7px] mobile:ms-0">
                    <DatePicker date={choice.date} onChange={choice.setDate} />
                  </div>
                </div>
              )}
            </div>
          )}
          <p className="text-[13px] leading-[1.5] text-textItemBlur" data-testid="blog-site-summary">
            {!choice.channel
              ? 'The website you chose can’t take posts at the moment. Choose another, or check it in your calendar.'
              : choice.way === 'publish'
              ? `This exact version goes live on ${nameOf(choice.channel)} on ${dateAndTime(choice.date.toISOString())}. You can move or remove it in your calendar until then.`
              : `This exact version is saved on ${nameOf(choice.channel)} as a draft. Visitors can’t see it until you publish it there.`}{' '}
            The search description isn’t sent: if your website has a box for it, copy it in from here.
          </p>
        </>
      )}
    </fieldset>
  );
};

const siteText = (site: BlogSitePost) => {
  if (site.state === 'SCHEDULED' && site.channelOff) {
    return `This post can’t go to ${site.channel} at the moment: it’s disabled or needs connecting again. You can put that right in your calendar.`;
  }
  switch (site.state) {
    case 'SCHEDULED':
      return site.due
        ? `On its way to ${site.channel}${site.draft ? ', as a draft' : ''}. If your website doesn’t answer, we keep trying for up to an hour and a half.`
        : site.draft
        ? `Goes to ${site.channel} as a draft on ${dateAndTime(site.date)}.`
        : !site.live
        ? `Goes to ${site.channel} on ${dateAndTime(site.date)}, but visitors won’t see it yet: that’s how you set it in your calendar.`
        : `Goes live on ${site.channel} on ${dateAndTime(site.date)}.`;
    case 'SENT':
      return site.draft
        ? `Saved on ${site.channel} as a draft. Publish it from there when you’re ready.`
        : !site.live
        ? `Sent to ${site.channel}, but visitors can’t see it until you publish it there: that’s how you set it in your calendar.`
        : `Published on ${site.channel}.`;
    case 'FAILED':
      return `This post didn’t reach ${site.channel}, or we couldn’t be sure that it did. Check your website first, then open it in your calendar to see why and try again.`;
    case 'HELD':
      return `This post was moved back to drafts in your calendar, so it won’t go to ${site.channel} until you schedule it there.`;
    case 'REMOVED':
      return `This post was removed from your calendar before it went to ${site.channel}.`;
    case 'GONE':
      return 'This post isn’t in your calendar any more. Check your website before copying it there.';
  }
};

// Where a post sent to the owner's website stands now.
export const SiteStatus: FC<{ site: BlogSitePost }> = ({ site }) => (
  <div
    className="flex flex-col gap-[6px] rounded-[10px] border border-newBorder bg-newBgColorInner px-[14px] py-[10px] text-[14px] leading-[1.6]"
    data-testid="blog-site-status"
    data-state={site.state}
  >
    <span>{siteText(site)}</span>
    {site.state !== 'GONE' && site.edited && (
      <span className="text-textItemBlur" data-testid="blog-site-edited">
        You changed it in your calendar after approving it, so what’s on your website may differ from the words here.
      </span>
    )}
    <span className="flex flex-wrap gap-x-[14px]">
      {site.state === 'SENT' && site.url && (
        <a href={site.url} target="_blank" rel="noopener noreferrer" className="underline" data-testid="blog-site-link">
          {site.draft ? 'Open the draft' : site.live ? 'See it on your website' : 'Open it on your website'}
        </a>
      )}
      {['SCHEDULED', 'FAILED', 'HELD'].includes(site.state) && (
        <Link href="/launches" className="underline">
          Open your calendar
        </Link>
      )}
    </span>
  </div>
);
