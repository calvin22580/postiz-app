'use client';
// OURS (2026-12-22): "Your first week": five steps from a new account to a
// full first week of posts (ours/docs/guided-first-week.md). A step is done
// when it has really happened in the account; there is nothing to tick.
import { FC, ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { fromUtc, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { AddProviderComponent } from '@gitroom/frontend/components/launches/add.provider.component';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { connectionLink } from '@gitroom/frontend/ours/onboarding/connection.link';
import { Card, Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import {
  CHANNEL_NEEDS, missingFields, Starter, starterContent, starterLines, STARTERS,
} from '@gitroom/frontend/ours/first-week/first.week.content';
import {
  FirstWeek, FirstWeekChannel, OfferedChannel, useFirstWeek, useFirstWeekActions, useOfferedChannels,
} from '@gitroom/frontend/ours/first-week/first.week.hooks';
import { rememberConnect } from '@gitroom/frontend/ours/first-week/first.week.return';

const focusRing = 'focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 focus-visible:ring-offset-newBgColorInner';
const primaryButton = clsx(
  'inline-flex min-h-[44px] items-center justify-center rounded-full bg-btnPrimary px-[22px] text-[15px] font-[600] text-white disabled:opacity-60', focusRing
);
const plainButton = clsx(
  'inline-flex min-h-[44px] items-center justify-center rounded-full border-[2px] border-newBorder px-[20px] text-[15px] font-[600] hover:bg-newBgLineColor disabled:opacity-60', focusRing
);
const textLink = clsx('rounded-[4px] underline underline-offset-4', focusRing);

// Opens in a new tab, so nobody loses their place.
const HelpLink: FC<{ href: string; children: ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener" className={textLink}>
    {children}
  </a>
);

const Step: FC<{
  number: number; title: string; done: boolean; open: boolean; summary?: string; children?: ReactNode;
}> = ({ number, title, done, open, summary, children }) => (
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
        <span className="flex min-w-0 flex-col">
          <h2 className="text-[17px] font-[600] leading-[1.35]">
            {title}
            {done && <span className="sr-only"> (done)</span>}
          </h2>
          {summary && <span className="text-[14px] leading-[1.5] text-textItemBlur [overflow-wrap:anywhere]">{summary}</span>}
        </span>
      </div>
      {open && children}
    </Card>
  </li>
);

// Starts a connection the way Add Channel does. A platform that needs a form
// or an extension opens Add Channel's own screen for that one platform.
const useConnect = () => {
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const connect = async (channel: OfferedChannel) => {
    rememberConnect(true);
    if (channel.customFields || channel.isExternal || channel.isWeb3 || channel.isChromeExtension) {
      modal.openModal({
        title: 'Add Channel',
        withCloseButton: true,
        children: <AddProviderComponent invite={false} social={[channel]} article={[]} onboarding={true} />,
      });
      return;
    }
    setBusy(true);
    const response = await fetch(`/integrations/social/${channel.identifier}?onboarding=true`).catch(() => null);
    const url = response && response.status !== 402 && (await connectionLink(response));
    if (url) {
      window.location.href = url;
      return;
    }
    setBusy(false);
    rememberConnect(false);
    // a 402 already opened its own message
    if (response?.status !== 402) toaster.show(`We couldn’t reach ${channel.name}. Please try again in a minute.`, 'warning');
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
          it in the channel list.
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
              onClick={() => setPicked(c.identifier)}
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
        <div className="flex flex-col gap-[14px]" data-testid="first-week-needs">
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
            {needs && <HelpLink href={needs.help}>Not sure? Read the short guide</HelpLink>}
          </div>
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            You’ll sign in on their site and come straight back here. Connecting doesn’t post anything.
          </p>
        </div>
      )}
    </>
  );
};

// Starter posts, then the usual editor with the owner's words in it.
const WriteStep: FC<{ week: FirstWeek; onSaved: () => void }> = ({ week, onSaved }) => {
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const user = useUser();
  const { data: integrations } = useIntegrationList();
  const [starter, setStarter] = useState<Starter | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = week.channels.filter((c) => c.state === 'ready');
  const missing = starter && tried ? missingFields(starter, values) : [];

  const pick = (next: Starter) => {
    setStarter(next);
    setTried(false);
    // @ts-ignore the business name typed at sign-up
    const name: string = user?.orgName || '';
    setValues(Object.fromEntries(next.fields.map((field) => [field.key, field.business ? name : ''])));
  };

  const open = async (content?: string) => {
    if (busy) return;
    setBusy(true);
    const slot = await fetch('/posts/find-slot').then((res) => (res.ok ? res.json() : null)).catch(() => null);
    setBusy(false);
    if (!slot?.date || !integrations?.length) {
      toaster.show('We couldn’t open the editor. Please try again.', 'warning');
      return;
    }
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
          selectedChannels={ready.slice(0, 1).map((c) => c.id)}
          {...(content ? { onlyValues: [{ content }] } : {})}
          reopenModal={() => open(content)}
          mutate={onSaved}
          date={fromUtc(slot.date)}
        />
      ),
      size: '80%',
      title: '',
    });
  };

  if (!ready.length) {
    return (
      <Notice tone="attention" testId="first-week-no-channel">
        None of your channels can take a post at the moment. <Link href="/launches" className={textLink}>Open your calendar</Link> to
        sign in to one again, turn one back on or add another.
      </Notice>
    );
  }

  const photo = CHANNEL_NEEDS[ready[0].identifier]?.photo;
  return (
    <>
      <p className="text-[15px] leading-[1.6]">Pick a starter and fill in the gaps, or write your own.</p>
      <div role="group" aria-label="Choose a starter post" className="grid grid-cols-2 gap-[10px] mobile:grid-cols-1">
        {STARTERS.map((s) => (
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
          noValidate
          className="flex flex-col gap-[14px]"
          onSubmit={(event) => {
            event.preventDefault();
            setTried(true);
            const [first] = missingFields(starter, values);
            if (first) document.getElementById('starter-' + first)?.focus();
            else void open(starterContent(starter, values));
          }}
        >
          {starter.fields.map((field) => (
            <label key={field.key} className="flex flex-col gap-[6px] text-[14px] font-[600]">
              {field.label}
              <input
                id={'starter-' + field.key}
                value={values[field.key] || ''}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                maxLength={300}
                aria-invalid={missing.includes(field.key)}
                aria-describedby={`starter-${field.key}-hint`}
                className={clsx(
                  'h-[44px] rounded-[10px] border-[2px] bg-newBgColorInner px-[12px] text-[15px] font-[400]', focusRing,
                  missing.includes(field.key) ? 'border-amber-500' : 'border-newBorder'
                )}
              />
              <span id={`starter-${field.key}-hint`} className="font-[400] text-textItemBlur">
                {missing.includes(field.key) ? 'Fill this in first. ' : ''}For example, “{field.example}”
              </span>
            </label>
          ))}
          <div className="rounded-[12px] border border-newBorder bg-newBgColorInner p-[16px]" data-testid="starter-preview">
            <p className="pb-[8px] text-[13px] text-textItemBlur">Your post so far</p>
            {starterLines(starter, values).map((line, index) => (
              <p key={index} className="text-[15px] leading-[1.6] [overflow-wrap:anywhere]">{line}</p>
            ))}
          </div>
          {photo && <Notice testId="first-week-photo">{photo}</Notice>}
          <button type="submit" className={clsx(primaryButton, 'self-start')} disabled={busy}>
            {busy ? 'Opening…' : 'Open in the editor'}
          </button>
        </form>
      )}
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        In the editor, check the words, pick a day and time, then choose{' '}
        <span className="mobile:hidden">Schedule.</span>
        <span className="hidden mobile:inline">Post and Schedule.</span>{' '}
        <button type="button" className={textLink} disabled={busy} onClick={() => open()}>Start with an empty post</button>
      </p>
    </>
  );
};

const PostStep: FC<{ week: FirstWeek }> = ({ week }) => {
  const { post } = week;
  if (!post) return <p className="text-[15px] leading-[1.6]">There’s no post waiting at the moment. Schedule another one and it shows here.</p>;
  const at = newDayjs(post.at);
  if (post.state === 'failed') {
    return (
      <Notice tone="attention" testId="first-week-post-failed">
        Your post for {post.channel} didn’t go out. <HelpLink href="/help-post-problem.html">See what to check</HelpLink>, then{' '}
        <Link href="/launches" className={textLink}>open it in your calendar</Link> to try again.
      </Notice>
    );
  }
  return (
    <p className="text-[15px] leading-[1.6]" data-testid="first-week-post-waiting">
      {at.isBefore(newDayjs())
        ? <>Your post is on its way to {post.channel}. This page updates once it’s out.</>
        : <>Your post goes to {post.channel} on {at.format('DD/MM/YYYY')} at {at.format('HH:mm')}. You don’t need to be here.</>}{' '}
      You can change or remove it in <Link href="/launches" className={textLink}>your calendar</Link>.
    </p>
  );
};

const Reminders: FC<{ week: FirstWeek }> = ({ week }) => {
  const { setReminders } = useFirstWeekActions();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const choose = async (on: boolean) => {
    setBusy(true);
    if (!(await setReminders(on))) toaster.show('We couldn’t save that. Please try again.', 'warning');
    setBusy(false);
  };
  if (week.reminders.on) {
    return (
      <p className="text-[14px] text-textItemBlur" data-testid="first-week-reminders-on">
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

const Steps: FC<{ week: FirstWeek; onSaved: () => void }> = ({ week, onSaved }) => {
  const { steps } = week;
  const ready = week.channels.find((c: FirstWeekChannel) => c.state === 'ready');
  const next = !steps.trial ? 1 : !steps.channel ? 2 : !steps.post ? 3 : !steps.published ? 4 : 5;
  const out = week.post?.state === 'published' ? week.post : null;
  return (
    <ol className="flex flex-col gap-[12px]">
      <Step number={1} title={week.trial.over ? 'Choose a plan' : 'Start your free trial'} done={steps.trial} open={next === 1}>
        <p className="text-[15px] leading-[1.6]">
          {week.trial.over
            ? 'You don’t have a plan at the moment. You need one to schedule posts.'
            : 'You need a plan before you can connect a channel or schedule a post.'}
        </p>
        <Link href="/plan" className={clsx(primaryButton, 'self-start')}>Open Plan and usage</Link>
      </Step>
      <Step
        number={2} title="Connect your first channel" done={steps.channel} open={next === 2}
        summary={steps.channel && ready ? ready.name : undefined}
      >
        <ConnectStep week={week} />
      </Step>
      <Step number={3} title="Write and schedule your first post" done={steps.post} open={next === 3}>
        <WriteStep week={week} onSaved={onSaved} />
      </Step>
      <Step number={4} title="See it go out" done={steps.published} open={next === 4 || !!out}>
        {out ? (
          <p className="text-[15px] leading-[1.6]" data-testid="first-week-post-out">
            Your first post is on {out.channel}.{' '}
            {out.url && <a href={out.url} target="_blank" rel="noopener noreferrer" className={textLink}>See it there</a>}
          </p>
        ) : <PostStep week={week} />}
      </Step>
      <Step
        number={5} title="Plan the rest of your week" done={steps.week} open={steps.trial && steps.post && !steps.week}
        summary={steps.trial && steps.post && !steps.week ? `${week.days} of ${week.daysNeeded} days have a post` : undefined}
      >
        <p className="text-[15px] leading-[1.6]">
          Posts on {week.daysNeeded} different days make a full first week. Write them in one sitting and they go out on their own.
        </p>
        <WriteStep week={week} onSaved={onSaved} />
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
  const count = week ? Object.values(week.steps).filter(Boolean).length : 0;
  const total = 5;
  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] leading-[1.15]" data-testid="first-week-heading">Your first week</h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Five steps from a new account to a full week of posts. Nothing goes out until you schedule it.
        </p>
      </div>
      {error && !week ? (
        <Notice testId="first-week-error">
          We couldn’t load your first week.{' '}
          <button type="button" className={textLink} onClick={() => mutate()}>Try again</button>
        </Notice>
      ) : !week ? (
        <div className="h-[160px] animate-pulse rounded-[18px] bg-newBgLineColor" aria-busy="true" />
      ) : (
        <>
          {arrived?.problem && !week.steps.channel && (
            <Notice tone="attention" testId="first-week-problem">
              Your channel wasn’t connected. Choose it below to see what it needs, then try again.{' '}
              <HelpLink href="/help.html">Help with connecting</HelpLink>
            </Notice>
          )}
          {arrived?.added && week.channels.some((c) => c.identifier === arrived.added && c.state === 'ready') && (
            <Notice testId="first-week-connected">Your channel is connected. Next, write your first post.</Notice>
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
          <Steps week={week} onSaved={() => mutate()} />
          <Reminders week={week} />
          <p className="flex flex-wrap gap-x-[20px] gap-y-[8px] text-[14px] text-textItemBlur">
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
          </p>
        </>
      )}
    </Shell>
  );
};
