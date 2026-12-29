'use client';
// OURS: counted links on "What this brought you": the clicks on each, and a
// form to make one. The owner copies the address and puts it where they like;
// we never change a link inside their posts.
import { FC, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { CopyButton } from '@gitroom/frontend/ours/blog/blog.card';
import { SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { isBusinessSwitchedRefusal } from '@gitroom/frontend/ours/captions/captions.hooks';
import { Card } from '@gitroom/frontend/ours/plans/plan.ui';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type { Brought, CountedLink } from '@gitroom/frontend/ours/brought/brought.hooks';
import { LABEL_MAX, LINKS_MAX, URL_MAX } from '@gitroom/nestjs-libraries/ours/brought/brought.config';

const FIELD =
  'h-[44px] w-full rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] text-[15px] outline-none focus:border-btnPrimary';
// the page as people know it: without https:// and the labels for statistics
const pageOf = (url: string) => {
  const [page, query = ''] = url.replace(/^https?:\/\//i, '').replace(/#.*$/, '').split(/\?(.*)/);
  const kept = query.split('&').filter((part) => part && !/^utm_/i.test(part)).join('&');
  return page.replace(/\/$/, '') + (kept && `?${kept}`);
};
const PLACES = ['Instagram bio', 'Facebook Page', 'TikTok bio', 'Email signature'];

// One save at a time, until the page shows it, with what went wrong in words.
// True once it is saved.
export const useSave = (onSaved: () => Promise<unknown>, onSwitched: () => void) => {
  const fetch = useFetch();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const save = async (path: string, method: 'POST' | 'PUT', body: object, failed: string) => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, { method, body: JSON.stringify(body) });
      if (res.ok) {
        await onSaved().catch(() => setError('That’s saved, but we couldn’t show it here. Please reload the page.'));
        return true;
      }
      if (await isBusinessSwitchedRefusal(res)) onSwitched();
      else setError((await readError(res)) || failed);
      return false;
    } catch {
      setError(failed);
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { save, busy, error, clear: () => setError(null) };
};

export const SaveError: FC<{ error: string | null; testId: string }> = ({ error, testId }) =>
  error && (
    <div role="alert" className="text-[14px] leading-[1.6] text-red-500" data-testid={testId}>
      <PlanMessage text={error} />
    </div>
  );

type Edits = { organizationId: string; onSaved: () => Promise<unknown>; onSwitched: () => void };

const NewLink: FC<Edits & { first: boolean }> = ({ organizationId, onSaved, onSwitched, first }) => {
  const id = useId();
  const [open, setOpen] = useState(first);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const { save, busy, error, clear } = useSave(onSaved, onSwitched);
  const make = async () => {
    if (await save('/ours/brought/links', 'POST', { organizationId, label, url }, 'We couldn’t make the link. Please try again.')) {
      setLabel('');
      setUrl('');
      setOpen(false);
    }
  };
  if (!open) {
    return (
      <>
        <SaveError error={error} testId="brought-link-error" />
        <span className="self-start">
          <SecondaryButton testId="brought-link-new" onClick={() => { setOpen(true); clear(); }}>Make another counted link</SecondaryButton>
        </span>
      </>
    );
  }
  return (
    <form
      className="flex flex-col gap-[14px] rounded-[12px] border border-newBorder p-[16px]"
      data-testid="brought-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={`${id}-url`} className="text-[15px] font-[600]">Which page should people land on?</label>
        <input
          id={`${id}-url`} type="text" inputMode="url" autoCapitalize="none" value={url} maxLength={URL_MAX} required
          placeholder="www.yourbusiness.co.uk" className={FIELD} data-testid="brought-link-url"
          onChange={(e) => { setUrl(e.target.value); clear(); }}
        />
      </div>
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={`${id}-label`} className="text-[15px] font-[600]">Where will you use it?</label>
        <input
          id={`${id}-label`} type="text" value={label} maxLength={LABEL_MAX} required aria-describedby={`${id}-hint`}
          className={FIELD} data-testid="brought-link-label"
          onChange={(e) => { setLabel(e.target.value); clear(); }}
        />
        <div className="flex flex-wrap gap-[8px]">
          {PLACES.map((place) => (
            <button
              key={place} type="button" onClick={() => { setLabel(place); clear(); }}
              className="min-h-[32px] rounded-full border border-newBorder px-[12px] text-[13px] hover:bg-newBgColorInner"
            >
              {place}
            </button>
          ))}
        </div>
        <span id={`${id}-hint`} className="text-[13px] leading-[1.5] text-textItemBlur">
          Use each link in one place only, so you can tell which place brought the click.
        </span>
      </div>
      <SaveError error={error} testId="brought-link-error" />
      <button
        type="submit" disabled={busy} data-testid="brought-link-make"
        className="min-h-[44px] self-start rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white disabled:opacity-60"
      >
        {busy ? 'Making it…' : 'Make the link'}
      </button>
    </form>
  );
};

const LinkRow: FC<Edits & { link: CountedLink; clicks: number | null }> = ({ link, clicks, organizationId, onSaved, onSwitched }) => {
  const id = useId();
  const [url, setUrl] = useState<string | null>(null);
  const { save, busy, error, clear } = useSave(onSaved, onSwitched);
  const change = async () => {
    if (await save(`/ours/brought/links/${link.id}`, 'PUT', { organizationId, url }, 'We couldn’t save that. Please try again.')) {
      setUrl(null);
    }
  };
  return (
    <li className="flex flex-col gap-[10px] px-[14px] py-[12px]" data-testid="brought-link">
      <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px]">
        <div className="flex min-w-0 flex-1 basis-[220px] flex-col gap-[2px]">
          <span className="text-[15px] font-[600] [overflow-wrap:anywhere]">{link.label}</span>
          <span className="text-[14px] text-btnText [overflow-wrap:anywhere]" data-testid="brought-link-address">{link.address}</span>
          <span className="text-[13px] text-textItemBlur [overflow-wrap:anywhere]">
            {link.blocked ? (
              <>
                We’ve switched this link off. If you think that’s a mistake, write to{' '}
                <a href="mailto:support@kanosena.com" className="underline">support@kanosena.com</a>.
              </>
            ) : (
              <>
                Opens {pageOf(link.url)}{' '}
                <button type="button" className="underline" onClick={() => { setUrl(link.url); clear(); }} aria-label={`Change the page ${link.label} opens`} data-testid="brought-link-change">
                  Change
                </button>
              </>
            )}
          </span>
        </div>
        <span role="group" aria-label={link.label} className="flex items-center gap-[14px]">
          {clicks !== null && (
            <span className="text-[15px] tabular-nums" data-testid="brought-link-clicks">
              {clicks.toLocaleString('en-GB')} {clicks === 1 ? 'click' : 'clicks'}
            </span>
          )}
          {!link.blocked && <CopyButton label="Copy" text={link.address} testId="brought-link-copy" />}
        </span>
      </div>
      {url === null ? <SaveError error={error} testId="brought-link-change-error" /> : (
        <form
          className="flex flex-col gap-[8px]"
          onSubmit={(e) => {
            e.preventDefault();
            void change();
          }}
        >
          <label htmlFor={id} className="text-[14px]">The page it opens. The counted link itself stays the same.</label>
          <input
            id={id} type="text" inputMode="url" autoCapitalize="none" autoFocus value={url} maxLength={URL_MAX} required className={FIELD}
            data-testid="brought-link-new-url" onChange={(e) => { setUrl(e.target.value); clear(); }}
          />
          <SaveError error={error} testId="brought-link-change-error" />
          <span className="flex gap-[10px]">
            <button type="submit" disabled={busy} className="min-h-[38px] rounded-full bg-btnPrimary px-[16px] text-[14px] font-[500] text-white disabled:opacity-60">
              {busy ? 'Saving…' : 'Save'}
            </button>
            <SecondaryButton onClick={() => setUrl(null)}>Cancel</SecondaryButton>
          </span>
        </form>
      )}
    </li>
  );
};

export const LinksCard: FC<Edits & { data: Brought; since: string | null; monthName: string }> = ({ data, since, monthName, ...edits }) => {
  const { clicks, links, linksLeft } = data;
  const counted = new Map(clicks?.links.map((link) => [link.id, link.clicks]));
  // most clicked first, then the ones made since
  const shown = [...(clicks?.links || []), ...links.filter((link) => !counted.has(link.id))];
  return (
    <Card testId="brought-clicks">
      <div className="flex flex-col gap-[4px]">
        <h2 className="text-[17px] font-[600]">Clicks on your links</h2>
        <p className={clsx('text-[15px] leading-[1.6]', links.length > 0 && 'text-textItemBlur')}>
          {!links.length
            ? 'We can’t tell yet whether your posts send people to your website. Make a counted link, put it where people will see it, and we’ll count the clicks from then on.'
            : !clicks
            ? `You had no counted links in ${monthName}, so we don’t know if anyone clicked.`
            : since
            ? `We started counting on ${since}, so earlier clicks aren’t in here.`
            : `How many times each one was clicked in ${monthName}.`}
        </p>
      </div>
      {shown.length > 0 && (
        <ul className="flex flex-col divide-y divide-newBorder rounded-[12px] border border-newBorder">
          {shown.map((link) => <LinkRow key={link.id} link={link} clicks={counted.get(link.id) ?? null} {...edits} />)}
        </ul>
      )}
      {linksLeft > 0 ? <NewLink first={!links.length} {...edits} /> : (
        <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="brought-links-full">
          You have {LINKS_MAX} counted links, which is as many as we can count for now.
        </p>
      )}
      {links.length > 0 && (
        <p className="text-[13px] leading-[1.6] text-textItemBlur">
          We count clicks, not people: someone who clicks twice counts twice, and so do your own clicks. We leave out the robots we
          can recognise and a link opened over and over from one place, and don’t record who clicked. Some email services open links to check
          them, and we can’t always tell. Your links stop working if you delete your account.
        </p>
      )}
    </Card>
  );
};
