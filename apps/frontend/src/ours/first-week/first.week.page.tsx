'use client';
// OURS (2026-12-22): "Your first week": five steps from a new account to a
// full first week of posts (ours/docs/guided-first-week.md). A step is done
// when it has really happened in the account; there is nothing to tick.
import { FC, Fragment, ReactNode, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { fromUtc, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { AddProviderComponent, CustomVariables } from '@gitroom/frontend/components/launches/add.provider.component';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { connectionLink } from '@gitroom/frontend/ours/onboarding/connection.link';
import { Card, Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import {
  CHANNEL_NEEDS, missingFields, Starter, starterContent, starterLines, STARTERS,
} from '@gitroom/frontend/ours/first-week/first.week.content';
import { Trade, tradeStarter, useTrades, withoutUnfinished } from '@gitroom/frontend/ours/first-week/trade.posts';
import {
  FirstWeek, FirstWeekChannel, OfferedChannel, useFirstWeek, useFirstWeekActions, useOfferedChannels,
} from '@gitroom/frontend/ours/first-week/first.week.hooks';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { PhotosFirst } from '@gitroom/frontend/ours/first-week/first.week.photos';
import { rememberConnect } from '@gitroom/frontend/ours/first-week/first.week.return';
import { FreePostImage, FreePosts } from '@gitroom/frontend/ours/three-posts/free.posts';
import { useMyThreePosts } from '@gitroom/frontend/ours/three-posts/three.posts.hooks';

const primaryButton = clsx(
  'inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-btnPrimary px-[22px] text-[15px] font-[600] text-white disabled:opacity-60', focusRing
);
const plainButton = clsx(
  'inline-flex min-h-[44px] items-center justify-center rounded-[10px] border-[2px] border-newBorder px-[20px] text-[15px] font-[600] hover:bg-newBgLineColor disabled:opacity-60', focusRing
);
const textLink = clsx('rounded-[4px] underline underline-offset-4', focusRing);

// Something further down (or up) has just changed: go there, on a phone and
// with a screen reader too. After the screen has been drawn again.
const goTo = (id: string) =>
  setTimeout(() => {
    const target = document.getElementById(id);
    target?.scrollIntoView?.({ block: 'center' });
    target?.focus({ preventScroll: true });
  }, 50);

// Where the calendar keeps its channels, which a phone hides behind a picture.
const OnAPhone: FC = () => (
  <span className="hidden mobile:inline"> Tap the picture beside Create Post to see your channels.</span>
);

// Opens in a new tab, so nobody loses their place.
const HelpLink: FC<{ href: string; children: ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener" className={textLink}>
    {children}
    <span className="sr-only"> (opens in a new tab)</span>
  </a>
);

const Step: FC<{
  number: number; title: string; done: boolean; open: boolean; summary?: string; action?: ReactNode; children?: ReactNode;
}> = ({ number, title, done, open, summary, action, children }) => (
  <li data-testid={`first-week-step-${number}`} data-done={done} aria-current={open && !done ? 'step' : undefined}>
    <Card className={clsx(!open && !done && 'opacity-70')}>
      <div className="flex items-center gap-[14px]">
        <span
          aria-hidden="true"
          className={clsx(
            'flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full text-[14px] font-[600]',
            done || open ? 'bg-btnPrimary text-white' : 'border-[2px] border-newBorder'
          )}
        >
          {done ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : number}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id={`first-week-${number}`} tabIndex={-1} className={clsx('rounded-[4px] text-[17px] font-[600] leading-[1.35]', focusRing)}>
            {title}
            {done && <span className="sr-only"> (done)</span>}
          </h2>
          {summary && <p className="text-[14px] leading-[1.5] text-textItemBlur [overflow-wrap:anywhere]">{summary}</p>}
          {action}
        </div>
      </div>
      {open && children}
    </Card>
  </li>
);

// Starts a connection the way Add Channel does, with its own form for a
// platform that has one. Anything rarer opens Add Channel for that platform.
const useConnect = () => {
  const fetch = useFetch();
  const router = useRouter();
  const modal = useModals();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  // a slow answer never gets in the way of what they went on to
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const connect = async (channel: OfferedChannel) => {
    pending.current?.abort();
    const { signal } = (pending.current = new AbortController());
    if (channel.customFields) {
      modal.openModal({
        title: `Connect ${channel.name}`,
        withCloseButton: true,
        children: (
          <CustomVariables
            identifier={channel.identifier}
            variables={channel.customFields}
            onboarding={true}
            gotoUrl={(url) => {
              rememberConnect(true);
              router.push(url);
            }}
          />
        ),
      });
      return;
    }
    if (channel.isExternal || channel.isWeb3 || channel.isChromeExtension) {
      rememberConnect(true);
      modal.openModal({
        title: 'Add Channel',
        withCloseButton: true,
        onClose: () => rememberConnect(false),
        children: <AddProviderComponent invite={false} social={[channel]} article={[]} onboarding={true} />,
      });
      return;
    }
    setBusy(true);
    // useFetch opens its own message for a refusal (a limit, say) and then
    // never answers, so the button comes back by itself
    const again = setTimeout(() => setBusy(false), 10_000);
    const response = await fetch(`/integrations/social/${channel.identifier}?onboarding=true`, { signal }).catch(() => null);
    const url = response && (await connectionLink(response));
    if (signal.aborted) return;
    if (url) {
      rememberConnect(true);
      window.location.href = url;
      return;
    }
    clearTimeout(again);
    setBusy(false);
    toaster.show(`We couldn’t open the ${channel.name} sign-in. Please try again in a minute.`, 'warning');
  };
  return { busy, connect };
};

const ConnectStep: FC<{ week: FirstWeek }> = ({ week }) => {
  const { data, error, mutate } = useOfferedChannels();
  const offered = data?.map((c) => ({ ...c, name: CHANNEL_NEEDS[c.identifier]?.name || c.name }));
  const [picked, setPicked] = useState<string | null>(null);
  const { busy, connect } = useConnect();
  const channel = offered?.find((c) => c.identifier === picked);
  const needs = channel && CHANNEL_NEEDS[channel.identifier];
  const unfinished = week.channels.find((c) => c.state === 'unfinished');
  const lapsed = week.channels.find((c) => c.state === 'reconnect');

  return (
    <>
      {unfinished && (
        <Notice tone="attention" testId="first-week-unfinished">
          You’ve signed in, but still need to choose which Page or account to use.{' '}
          <Link href={`/first-week?added=${unfinished.identifier}&continue=${unfinished.id}`} className={textLink}>
            Finish choosing
          </Link>
        </Notice>
      )}
      {lapsed && (
        <Notice tone="attention" testId="first-week-lapsed">
          {lapsed.name} needs you to sign in again. <Link href="/launches" className={textLink}>Open your calendar</Link> and choose
          it in the channel list.<OnAPhone />
        </Notice>
      )}
      <p className="text-[15px] leading-[1.6]">
        A channel is where your posts go. Start with the one your customers already use. You can add more later.
      </p>
      {error ? (
        <Notice>
          We couldn’t load the channels.{' '}
          <button type="button" className={textLink} onClick={() => mutate()}>Try again</button>
        </Notice>
      ) : !offered ? (
        <div className="h-[56px] animate-pulse rounded-[12px] bg-newBgLineColor" aria-busy="true" />
      ) : !offered.length ? (
        <Notice>No channels can be added right now. Please try again later.</Notice>
      ) : (
        <div role="group" aria-label="Choose a channel" className="grid grid-cols-2 gap-[10px] mobile:grid-cols-1">
          {offered.map((c) => (
            <button
              key={c.identifier}
              type="button"
              aria-pressed={picked === c.identifier}
              onClick={() => {
                setPicked(c.identifier);
                goTo('first-week-needs');
              }}
              className={clsx(
                'flex min-h-[56px] items-center gap-[12px] rounded-[12px] border-[2px] px-[14px] text-start text-[15px] font-[600]',
                picked === c.identifier ? 'border-btnPrimary bg-newBgColorInner' : 'border-newBorder hover:bg-newBgLineColor', focusRing
              )}
            >
              <span aria-hidden="true" className="shrink-0">
                <PlatformIcon identifier={c.identifier} size={28} iconClassName="rounded-[6px]" />
              </span>
              {c.name}
            </button>
          ))}
        </div>
      )}
      {channel && (
        <div
          id="first-week-needs" tabIndex={-1} role="group" aria-label={`Connect ${channel.name}`}
          className={clsx('flex flex-col gap-[14px] rounded-[4px]', focusRing)} data-testid="first-week-needs"
        >
          {needs && (
            <>
              <h3 className="text-[15px] font-[600]">Before you connect</h3>
              <ul className="flex list-disc flex-col gap-[6px] ps-[20px] text-[15px] leading-[1.6]">
                {needs.before.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </>
          )}
          <div className="flex flex-wrap items-center gap-[16px]">
            <button type="button" className={primaryButton} disabled={busy} onClick={() => connect(channel)}>
              {busy ? 'Opening…' : `Connect ${channel.name}`}
            </button>
            {needs?.help && <HelpLink href={needs.help}>Not sure? Read the short guide</HelpLink>}
          </div>
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            {channel.customFields ? 'A short form opens.' : 'You’ll sign in on their site and come straight back here.'} Connecting
            doesn’t post anything.
          </p>
        </div>
      )}
    </>
  );
};

// Which line of work they're in, for posts written for it. Kept by the page
// only: nothing is saved about it.
const TradePicker: FC<{ trades: Trade[]; trade: string; onChange: (slug: string) => void }> = ({ trades, trade, onChange }) => (
  <label className="flex flex-col gap-[6px] text-[14px]">
    <span className="font-[600]">What do you do?</span>
    <select
      value={trade} onChange={(event) => onChange(event.target.value)} data-testid="first-week-trade"
      className={clsx('h-[44px] w-full max-w-[420px] rounded-[10px] border-[2px] border-newBorder bg-newBgColorInner px-[12px] text-[15px]', focusRing)}
    >
      <option value="">Choose your line of work</option>
      {[...new Set(trades.map(({ group }) => group))].map((group) => (
        <optgroup key={group} label={group}>
          {trades.filter((t) => t.group === group).map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}
        </optgroup>
      ))}
    </select>
  </label>
);

// A trade's post with a box in each gap, so the words around it say what goes
// there.
const FillIn: FC<{
  starter: Starter; values: Record<string, string>; missing: string[]; onChange: (values: Record<string, string>) => void;
}> = ({ starter, values, missing, onChange }) => (
  <div className="rounded-[12px] border border-newBorder bg-newBgColorInner p-[16px] text-[15px] leading-[2.6]" data-testid="starter-fill-in">
    {starter.sentences!.map((parts, s) => (
      <span key={s} id={`starter-sentence-${s}`}>
        {parts.map((part, i) => {
          if (i % 2 === 0) return part;
          const label = starter.fields.find(({ key }) => key === part)!.label;
          return (
            <input
              key={part}
              id={'starter-' + part}
              value={values[part] || ''}
              onChange={(event) => onChange({ ...values, [part]: event.target.value })}
              maxLength={300}
              placeholder={label}
              aria-label={label}
              // the same gap can come up twice: the words around it say which
              aria-describedby={`starter-sentence-${s}`}
              aria-required={true}
              aria-invalid={missing.includes(part)}
              // as wide as what is in it
              style={{ width: `calc(${Math.max(label.length, (values[part] || '').length) + 1}ch + 24px)` }}
              className={clsx(
                'h-[36px] max-w-full rounded-[8px] border-[2px] bg-newBgColor px-[10px] text-[15px] placeholder:text-textColor placeholder:opacity-70', focusRing,
                missing.includes(part) ? 'border-amber-500' : 'border-newBorder'
              )}
            />
          );
        })}{' '}
      </span>
    ))}
  </div>
);

// Starter posts, then the usual editor with the owner's words in it.
const WriteStep: FC<{
  week: FirstWeek; onSaved: (step?: number) => void; trade: string; onTrade: (slug: string) => void;
}> = ({ week, onSaved, trade: slug, onTrade }) => {
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const user = useUser();
  const { data: integrations } = useIntegrationList();
  // OURS (2026-12-27): the free posts they signed up from
  const { data: free } = useMyThreePosts();
  const [starter, setStarter] = useState<Starter | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const trades = useTrades();
  const trade = trades?.find((t) => t.slug === slug);
  const starters = trade ? trade.posts.map((post) => tradeStarter(trade, post)) : STARTERS;
  const ready = week.channels.filter((c) => c.state === 'ready');
  // every channel that takes an ordinary post, else the first of the others
  const usual = ready.filter((c) => !CHANNEL_NEEDS[c.identifier]?.apart);
  const chosen = usual.length ? usual : ready.slice(0, 1);
  const missing = starter && tried ? missingFields(starter, values) : [];

  const pick = (next: Starter) => {
    setStarter(next);
    setTried(false);
    // the business name typed at sign-up
    setValues(Object.fromEntries(next.fields.map((field) => [field.key, field.business ? user?.orgName || '' : ''])));
    goTo('starter');
  };

  const open = async (content?: string, image?: FreePostImage[], day?: string, onUsed?: () => void) => {
    if (busy) return;
    const opener = document.activeElement as HTMLElement | null;
    // where to look next: after the first post, the step that says when it
    // goes out; after another one, how many days are planned
    const step = week.steps.post ? 5 : 4;
    let saved = false;
    let closing = false;
    setBusy(true);
    const slot = await fetch('/posts/find-slot').then((res) => (res.ok ? res.json() : null)).catch(() => null);
    setBusy(false);
    if (!slot?.date || !integrations?.length) {
      toaster.show('We couldn’t open the editor. Please try again.', 'warning');
      return;
    }
    const next = fromUtc(slot.date);
    // a free post on the day it says it was written for, if that is still to come
    const written = day && newDayjs(`${day}T${next.format('HH:mm')}`);
    modal.openModal({
      id: 'add-edit-modal',
      closeOnClickOutside: false,
      removeLayout: true,
      closeOnEscape: false,
      withCloseButton: false,
      askClose: true,
      fullScreen: true,
      classNames: { modal: 'w-[100%] max-w-[1400px] text-textColor' },
      children: (
        <AddEditModal
          allIntegrations={integrations.map((p: any) => ({ ...p }))}
          integrations={integrations}
          selectedChannels={chosen.map((c) => c.id)}
          {...(content ? { onlyValues: [{ content, image }] } : {})}
          reopenModal={() => open(content, image, day, onUsed)}
          // the editor also calls this when it can't tell whether a save went
          // through, and again if the answer comes after it has closed
          mutate={() => {
            saved = true;
            // a save that went through closes the editor straight after
            closing = true;
            setTimeout(() => (closing = false));
            onSaved();
          }}
          onClose={() => {
            if (closing) onUsed?.();
            modal.closeAll();
            if (saved) onSaved(step);
            else opener?.focus();
          }}
          date={written && written.isAfter(newDayjs()) ? written : next}
        />
      ),
      size: '80%',
      title: '',
    });
  };

  if (!ready.length) {
    return (
      <Notice tone="attention" testId="first-week-no-channel">
        None of your channels can take a post at the moment. In <Link href="/launches" className={textLink}>your calendar</Link>,
        choose the channel to sign in again, or choose Add Channel.<OnAPhone />
      </Notice>
    );
  }

  const needs = [...new Set(chosen.flatMap((c) => CHANNEL_NEEDS[c.identifier]?.editor ?? []))];
  // offered only when something of theirs would be left in it
  const shorter = starter && missing.length ? withoutUnfinished(starter, missing) : null;
  return (
    <>
      {free?.state === 'ready' && <FreePosts free={free} busy={busy} button={plainButton} onOpen={open} />}
      <PhotosFirst />
      <p className="text-[15px] leading-[1.6]">
        {free?.state === 'ready' ? 'Or pick a starter' : 'Pick a starter'} and fill in the gaps, or write your own.
      </p>
      {trades && (
        <TradePicker
          trades={trades} trade={slug}
          onChange={(next) => {
            onTrade(next);
            setStarter(null);
          }}
        />
      )}
      <div role="group" aria-label="Choose a starter post" className="grid grid-cols-2 gap-[10px] mobile:grid-cols-1">
        {starters.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={starter?.key === s.key}
            onClick={() => pick(s)}
            className={clsx(
              'flex flex-col gap-[2px] rounded-[12px] border-[2px] px-[14px] py-[12px] text-start',
              starter?.key === s.key ? 'border-btnPrimary bg-newBgColorInner' : 'border-newBorder hover:bg-newBgLineColor', focusRing
            )}
          >
            <span className="text-[15px] font-[600]">{s.title}</span>
            <span className="text-[14px] leading-[1.5] text-textItemBlur">{s.hint}</span>
          </button>
        ))}
      </div>
      {starter && (
        <form
          id="starter" tabIndex={-1} aria-label={starter.title} noValidate
          className={clsx('flex flex-col gap-[14px] rounded-[4px]', focusRing)}
          onSubmit={(event) => {
            event.preventDefault();
            setTried(true);
            const [first] = missingFields(starter, values);
            if (first) document.getElementById('starter-' + first)?.focus();
            else void open(starterContent(starter, values));
          }}
        >
          {starter.sentences ? (
            <>
              <FillIn starter={starter} values={values} missing={missing} onChange={setValues} />
              {!!missing.length && (
                <p role="alert" className="text-[14px] leading-[1.6]">
                  {missing.length === 1 ? 'One gap still needs' : `${missing.length} gaps still need`} your words.{' '}
                  {!!shorter?.fields.length && (
                    <>
                      Or{' '}
                      <button type="button" className={textLink} disabled={busy} onClick={() => open(starterContent(shorter, values))}>
                        leave out the unfinished sentences
                      </button>, then read it through before you schedule.
                    </>
                  )}
                </p>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-[14px] gap-y-[6px] text-[14px] leading-[1.6]">
                {[['Photo', starter.photo], ['When', starter.hint], ['Check', starter.check]].map(([name, advice]) => (
                  <Fragment key={name}>
                    <dt className="font-[600]">{name}</dt>
                    <dd className="text-textItemBlur">{advice}</dd>
                  </Fragment>
                ))}
              </dl>
            </>
          ) : starter.fields.map((field) => (
            <div key={field.key} className="flex flex-col gap-[6px] text-[14px]">
              <label htmlFor={'starter-' + field.key} className="font-[600]">{field.label}</label>
              <input
                id={'starter-' + field.key}
                value={values[field.key] || ''}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                maxLength={300}
                aria-required={true}
                aria-invalid={missing.includes(field.key)}
                aria-describedby={`starter-${field.key}-hint`}
                className={clsx(
                  'h-[44px] rounded-[10px] border-[2px] bg-newBgColorInner px-[12px] text-[15px]', focusRing,
                  missing.includes(field.key) ? 'border-amber-500' : 'border-newBorder'
                )}
              />
              <span id={`starter-${field.key}-hint`} className="text-textItemBlur">
                {missing.includes(field.key) ? 'Fill this in first. ' : ''}For example, “{field.example}”
              </span>
            </div>
          ))}
          {!starter.sentences && (
            <div className="rounded-[12px] border border-newBorder bg-newBgColorInner p-[16px]" data-testid="starter-preview">
              <p className="pb-[8px] text-[13px] text-textItemBlur">Your post so far</p>
              {starterLines(starter, values).map((line, index) => (
                <p key={index} className="text-[15px] leading-[1.6] [overflow-wrap:anywhere]">{line}</p>
              ))}
            </div>
          )}
          <button type="submit" className={clsx(primaryButton, 'self-start')} disabled={busy}>
            {busy ? 'Opening…' : 'Open in the editor'}
          </button>
        </form>
      )}
      {chosen.length > 1 && (
        <p className="text-[14px] leading-[1.6]" data-testid="first-week-goes-to">
          Your post is for these channels: {chosen.map((c) => c.label).join(', ')}. You can leave any of them out in the editor.
        </p>
      )}
      {needs.map((need) => <Notice key={need} testId="first-week-editor-needs">{need}</Notice>)}
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        In the editor, check the words, pick a day and time, then choose{' '}
        <span className="mobile:hidden">Schedule.</span>
        <span className="hidden mobile:inline">Post, then Schedule.</span>{' '}
        <button type="button" className={textLink} disabled={busy} onClick={() => open()}>Start with an empty post</button>
      </p>
    </>
  );
};

// The calendar on the post's own day, not on today.
const calendarOn = (at: string) => {
  const day = newDayjs(at).format('YYYY-MM-DD');
  return `/launches?display=day&startDate=${day}&endDate=${day}`;
};

const PostFailed: FC<{ channel: string; at: string }> = ({ channel, at }) => (
  <Notice tone="attention" testId="first-week-post-failed">
    Your post for {channel} didn’t go out, or we couldn’t confirm that it did.{' '}
    <HelpLink href="/help-post-problem.html">See what to check</HelpLink>, then{' '}
    <Link href={calendarOn(at)} className={textLink}>open it in your calendar</Link> to try again.
  </Notice>
);

const PostStep: FC<{ week: FirstWeek }> = ({ week }) => {
  const { post } = week;
  if (!post) return <p className="text-[15px] leading-[1.6]">There’s no post waiting at the moment. Schedule another one and it shows here.</p>;
  const at = newDayjs(post.at);
  if (post.state === 'failed') return <PostFailed channel={post.channel} at={post.at} />;
  if (!post.channelReady) {
    return (
      <Notice tone="attention" testId="first-week-post-stuck">
        Your post is due on {at.format('DD/MM/YYYY')} at {at.format('HH:mm')}, but {post.channel} can’t take posts at the moment. In{' '}
        <Link href="/launches" className={textLink}>your calendar</Link>, choose the channel to sign in again before then.<OnAPhone />
      </Notice>
    );
  }
  return (
    <p className="text-[15px] leading-[1.6]" data-testid="first-week-post-waiting">
      {at.isBefore(newDayjs())
        ? <>Your post is on its way to {post.channel}. This page updates once it’s out.</>
        : <>Your post goes to {post.channel} on {at.format('DD/MM/YYYY')} at {at.format('HH:mm')}. You don’t need to be here.</>}{' '}
      You can change or remove it in <Link href={calendarOn(post.at)} className={textLink}>your calendar</Link>.
    </p>
  );
};

const Reminders: FC<{ week: FirstWeek }> = ({ week }) => {
  const { setReminders } = useFirstWeekActions();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const choose = async (on: boolean) => {
    setBusy(true);
    const saved = await setReminders(on);
    setBusy(false);
    if (!saved) toaster.show('We couldn’t save that. Please try again.', 'warning');
    // the button that was pressed is gone
    else goTo(on ? 'first-week-reminders' : 'first-week-more');
  };
  if (week.reminders.on) {
    return (
      <p
        id="first-week-reminders" tabIndex={-1} data-testid="first-week-reminders-on"
        className={clsx('rounded-[4px] text-[14px] text-textItemBlur', focusRing)}
      >
        Email reminders are on.{' '}
        <button type="button" className={textLink} disabled={busy} onClick={() => choose(false)}>Turn them off</button>
      </p>
    );
  }
  if (!week.reminders.ask) return null;
  return (
    <Card testId="first-week-reminders">
      <p className="text-[15px] leading-[1.6]">{week.reminders.wording}</p>
      <div className="flex flex-wrap gap-[12px]">
        <button type="button" className={plainButton} disabled={busy} onClick={() => choose(true)}>Yes, remind me</button>
        <button type="button" className={plainButton} disabled={busy} onClick={() => choose(false)}>No thanks</button>
      </div>
    </Card>
  );
};

const Steps: FC<{ week: FirstWeek; problem: boolean; onSaved: (step?: number) => void }> = ({ week, problem, onSaved }) => {
  const { steps, plan } = week;
  const [another, setAnother] = useState(false);
  const [trade, setTrade] = useState('');
  // open again after the first channel too, while one still needs something
  const connecting = steps.trial && (another || problem || week.channels.some((c) => c.state === 'unfinished'));
  const ready = week.channels.filter((c: FirstWeekChannel) => c.state === 'ready');
  const next = !steps.trial ? 1 : !steps.channel ? 2 : !steps.post ? 3 : !steps.published ? 4 : 5;
  const out = week.post?.state === 'published' ? week.post : null;
  return (
    <ol className="flex flex-col gap-[12px]">
      <Step
        number={1} done={steps.trial} open={next === 1}
        title={plan === 'over' ? 'Choose a plan' : plan === 'unpaid' ? 'Update your card' : 'Start your free trial'}
      >
        <p className="text-[15px] leading-[1.6]">
          {plan === 'over'
            ? 'You don’t have a plan at the moment. You need one to schedule posts.'
            : plan === 'unpaid'
            ? 'Your last payment didn’t go through. Update your card to carry on scheduling posts.'
            : 'The free trial lets you connect a channel and schedule posts. Plan and usage shows the price and the dates before you add a card.'}
        </p>
        <Link href="/plan" className={clsx(primaryButton, 'self-start')}>Open Plan and usage</Link>
      </Step>
      <Step
        number={2} title="Connect your first channel" done={steps.channel} open={next === 2 || connecting}
        summary={steps.channel && ready.length ? ready.map((c) => c.label).join(', ') : undefined}
        action={steps.trial && steps.channel && !connecting && (
          <button
            type="button" className={clsx(textLink, '-mb-[8px] min-h-[44px] self-start text-[14px]')}
            onClick={() => {
              setAnother(true);
              goTo('first-week-2');
            }}
          >
            Connect another channel
          </button>
        )}
      >
        <ConnectStep week={week} />
      </Step>
      <Step number={3} title="Write and schedule your first post" done={steps.post} open={next === 3}>
        <WriteStep week={week} onSaved={onSaved} trade={trade} onTrade={setTrade} />
      </Step>
      <Step number={4} title="See it go out" done={steps.published} open={next === 4 || !!out}>
        {out ? (
          <>
            <p className="text-[15px] leading-[1.6]" data-testid="first-week-post-out">
              Your first post is on {out.channel}.{' '}
              {out.url && <a href={out.url} target="_blank" rel="noopener noreferrer" className={textLink}>See it there</a>}
            </p>
            {out.refused && <PostFailed {...out.refused} />}
          </>
        ) : <PostStep week={week} />}
      </Step>
      <Step
        number={5} title="Plan the rest of your week" done={steps.week} open={steps.trial && steps.post}
        summary={steps.trial && steps.post && !steps.week ? `${week.days} of ${week.daysNeeded} days have a post` : undefined}
      >
        {!steps.week && (
          <p className="text-[15px] leading-[1.6]">
            Posts on {week.daysNeeded} different days make a full first week. The editor suggests the next free time, which can be the
            same day, so check the day before you schedule.
          </p>
        )}
        <WriteStep week={week} onSaved={onSaved} trade={trade} onTrade={setTrade} />
      </Step>
    </ol>
  );
};

export const FirstWeekPage: FC = () => {
  const user = useUser();
  const router = useRouter();
  const query = useSearchParams();
  const toaster = useToaster();
  const { data, error, mutate } = useFirstWeek(true);
  const { mutate: reloadChannels } = useIntegrationList();
  const { dismiss } = useFirstWeekActions();
  const { data: free } = useMyThreePosts();
  const [arrived, setArrived] = useState<{ added: string | null; problem: boolean } | null>(null);

  // Back from connecting a channel. The address is cleared, so a reload
  // doesn't repeat it (?continue is upstream's Page chooser, which clears it).
  const added = query.get('added');
  const problem = !!query.get('problem');
  const choosing = !!query.get('continue');
  useEffect(() => {
    rememberConnect(false);
    if (choosing || (!added && !problem)) return;
    setArrived({ added, problem });
    void mutate();
    void reloadChannels();
    router.replace('/first-week');
  }, [added, problem, choosing]);
  // and back from choosing a Page, which changes nothing but the address
  useEffect(() => {
    if (!choosing) void mutate();
  }, [choosing]);

  const off = !!user && (user.role !== 'SUPERADMIN' || data?.on === false);
  useEffect(() => {
    if (off) router.replace('/launches');
  }, [off, router]);

  const week = data?.on ? data : null;
  // Something may have been saved: ask the server, never the editor. Without a
  // step they stay where they are.
  const saved = async (step?: number) => {
    const latest = await mutate();
    if (step) goTo('first-week-' + (latest?.on && !latest.steps.post ? 3 : step));
  };
  const count = week ? Object.values(week.steps).filter(Boolean).length : 0;
  const total = 5;
  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] leading-[1.15] mobile:sr-only" data-testid="first-week-heading">Your first week</h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Five steps from a new account to your first week of posts. Nothing goes out until you schedule it.
        </p>
      </div>
      {error instanceof BusinessSwitchedError ? (
        <Notice tone="attention" testId="first-week-switched">
          Your business has changed.{' '}
          <button type="button" className={textLink} onClick={() => window.location.reload()}>
            Reload to see the current business
          </button>
        </Notice>
      ) : error && !week ? (
        <Notice testId="first-week-error">
          We couldn’t load your first week.{' '}
          <button type="button" className={textLink} onClick={() => mutate()}>Try again</button>
        </Notice>
      ) : !week ? (
        <div className="h-[160px] animate-pulse rounded-[18px] bg-newBgLineColor" aria-busy="true" />
      ) : (
        <>
          {arrived?.problem && !week.channels.some((c) => c.state === 'unfinished') && (
            <Notice tone="attention" testId="first-week-problem">
              Your channel wasn’t connected. Choose it below to see what it needs, then try again.{' '}
              <HelpLink href="/help.html">Help with connecting</HelpLink>
            </Notice>
          )}
          {arrived?.added && !week.steps.post && week.channels.some((c) => c.identifier === arrived.added && c.state === 'ready') && (
            <Notice testId="first-week-connected">Your channel is connected. Next, write your first post.</Notice>
          )}
          {free?.state === 'ready' && !week.steps.post && (
            <Notice testId="first-week-three-posts-waiting">Your free posts are waiting for you in step 3.</Notice>
          )}
          {count === total ? (
            <Notice testId="first-week-done">
              That’s your first week done. Your posts are in <Link href="/launches" className={textLink}>your calendar</Link>, where
              you can add more whenever you like.
            </Notice>
          ) : (
            <div className="flex flex-col gap-[8px]">
              <p className="text-[14px] font-[600]" data-testid="first-week-count">{count} of {total} done</p>
              <div className="flex gap-[6px]" aria-hidden="true">
                {Object.entries(week.steps).map(([key, done]) => (
                  <span key={key} className={clsx('h-[6px] flex-1 rounded-full', done ? 'bg-btnPrimary' : 'bg-newBgLineColor')} />
                ))}
              </div>
            </div>
          )}
          <Steps week={week} problem={!!arrived?.problem} onSaved={saved} />
          <Reminders week={week} />
          <div
            id="first-week-more" tabIndex={-1}
            className={clsx('flex flex-wrap items-center gap-x-[28px] rounded-[4px] text-[14px] text-textItemBlur [&>*]:py-[12px]', focusRing)}
          >
            <HelpLink href="/help.html">Help</HelpLink>
            {week.active && (
              <button
                type="button"
                className={textLink}
                onClick={async () => {
                  if (await dismiss()) router.push('/launches');
                  else toaster.show('We couldn’t save that. Please try again.', 'warning');
                }}
              >
                I don’t need this guide
              </button>
            )}
          </div>
        </>
      )}
    </Shell>
  );
};
