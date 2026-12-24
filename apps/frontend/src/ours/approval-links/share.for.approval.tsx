'use client';
// OURS (2026-12-24): on the weekly posts screen, let someone without an
// account approve the waiting posts by a private link, and see what they said.
import { FC, useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { listOf } from '@gitroom/frontend/ours/results/results.hooks';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type { Caption, CaptionWeek } from '@gitroom/frontend/ours/captions/captions.hooks';
import {
  Destination, PLATFORMS, PrimarySmallButton, SecondaryButton,
} from '@gitroom/frontend/ours/captions/caption.card';
import { type ApprovalLink, useApprovalLinks } from '@gitroom/frontend/ours/approval-links/approval.links.hooks';

const NAME_MAX = 60;
const ENDED = { stopped: 'Switched off', locked: 'Stopped after too many wrong codes', ended: 'Finished' };

// Shown this once: the server keeps neither.
export interface MadeLink {
  weekId: string;
  name: string;
  url: string;
  code: string;
}

const CopyLine: FC<{ label: string; value: string; testId: string }> = ({ label, value, testId }) => {
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('Copied');
    } catch {
      // no clipboard, or permission refused
      field.current?.select();
      setStatus('Copy it from the box.');
    }
  };
  return (
    <div className="flex flex-col gap-[6px]">
      <span className="text-[14px] font-[600]">{label}</span>
      <div className="flex flex-wrap items-center gap-[10px]">
        <input
          ref={field}
          readOnly
          aria-label={label}
          data-testid={testId}
          value={value}
          onFocus={(event) => event.currentTarget.select()}
          className="min-h-[38px] min-w-0 flex-1 basis-[200px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[10px] text-[14px] outline-none focus:border-btnPrimary"
        />
        <SecondaryButton onClick={copy}>Copy</SecondaryButton>
        <span role="status" className="text-[13px] text-textItemBlur">{status}</span>
      </div>
    </div>
  );
};

const LinkRow: FC<{
  link: ApprovalLink;
  captions: Map<string, Caption>;
  stopping: boolean;
  onStop: () => void;
}> = ({ link, captions, stopping, onStop }) => {
  const count = (kind: 'APPROVED' | 'CHANGE') => link.posts.filter((p) => p.answer?.kind === kind).length;
  const approved = count('APPROVED');
  const answers = [
    approved && `${approved} approved`,
    count('CHANGE') && `${count('CHANGE')} to change`,
  ].filter(Boolean).join(', ');
  return (
    <li className="flex flex-col gap-[10px] border-t border-newBorder pt-[14px]" data-testid="approval-link" data-state={link.state}>
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <div className="flex min-w-0 flex-col gap-[2px]">
          <span className="text-[15px] font-[600] [overflow-wrap:anywhere]">{link.name}</span>
          <span className="text-[13px] text-textItemBlur">
            {link.state === 'working'
              ? `Works until ${newDayjs(link.expiresAt).format('dddd DD/MM/YYYY [at] HH:mm')}`
              : ENDED[link.state]}
            {' · '}
            {answers || (link.openedAt ? 'Opened, no answer yet' : 'Not opened yet')}
          </span>
        </div>
        {link.state === 'working' && (
          <SecondaryButton testId="approval-link-stop" onClick={onStop} disabled={stopping}>
            {stopping ? 'Switching off…' : 'Switch off'}
          </SecondaryButton>
        )}
      </div>
      {link.posts.some((p) => p.answer?.kind === 'CHANGE') && (
        <ul className="flex flex-col gap-[8px]">
          {link.posts.map(({ id, answer }) => {
            const caption = captions.get(id);
            if (!caption || answer?.kind !== 'CHANGE') return null;
            return (
              <li
                key={id}
                data-testid="approval-change"
                className="rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[8px] text-[14px] leading-[1.5]"
              >
                <span className="font-[600]">
                  {newDayjs(caption.scheduledFor).format('dddd')}, {PLATFORMS[caption.platform].label}
                </span>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{answer.by}: “{answer.note}”</p>
                {answer.changedSince && (
                  <p className="text-[13px] text-textItemBlur">You’ve changed this post since.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
};

export const ShareForApproval: FC<{
  week: CaptionWeek;
  destinationFor: (caption: Caption) => Destination | null;
  // words are being typed or saved, or an approval is on its way
  disabled: boolean;
  onChanged: () => Promise<unknown>;
  made: MadeLink | null;
  setMade: (made: MadeLink | null) => void;
}> = ({ week, destinationFor, disabled, onChanged, made, setMade }) => {
  const fetch = useFetch();
  const { data, error, mutate } = useApprovalLinks();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const captions = new Map(week.captions.map((caption) => [caption.id, caption]));
  // approved by link since this page loaded: show the posts as they are now
  const behind = (data?.links ?? [])
    .flatMap((link) => link.posts)
    .filter((post) => post.answer?.kind === 'APPROVED' && captions.get(post.id)?.status === 'PENDING_APPROVAL')
    .map((post) => post.id)
    .join();
  useEffect(() => {
    if (behind) onChanged().catch(() => setProblem('Some posts have been approved. Reload this page to see them.'));
  }, [behind]);

  if (error && !data && !made) {
    return (
      <p className="text-[14px]">
        We couldn’t check your approval links.{' '}
        <button type="button" className="underline" onClick={() => void mutate()}>
          Try again
        </button>
      </p>
    );
  }
  if (!data?.on && !made) return null;
  const links = data?.links ?? [];

  const ready = week.captions.flatMap((caption) => {
    const to = destinationFor(caption);
    return caption.status === 'PENDING_APPROVAL' &&
      new Date(caption.scheduledFor).getTime() > Date.now() + week.minLeadMs &&
      to && (!to.chooseLabel || to.choice)
      ? [{ caption, to }]
      : [];
  });
  const real = ready.some(({ to }) => to.real);
  const channels = Array.from(
    new Set(ready.map(({ to }) => [to.channelName, to.choiceName].filter(Boolean).join(', ')))
  );
  if (!ready.length && !links.length && !made) return null;

  const send = async (doing: string, path: string, body: object, failed: string) => {
    if (busy) return null;
    setBusy(doing);
    setProblem(null);
    try {
      const res = await fetch(path, {
        method: 'POST',
        body: JSON.stringify({ organizationId: data?.organizationId, ...body }),
      });
      if (!res.ok) {
        const changed = res.status === 409;
        setProblem((await readError(res)) || failed);
        if (changed) await onChanged();
        return null;
      }
      const answer = await res.json();
      await mutate({ organizationId: answer.organizationId, on: answer.on, links: answer.links }, { revalidate: false });
      return answer;
    } catch {
      setProblem(`${failed} Reload this page to check.`);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const make = async () => {
    const answer = await send(
      'make',
      '/ours/approval-links',
      {
        name: name.trim(),
        posts: ready.map(({ caption, to }) => ({
          id: caption.id,
          version: caption.version,
          photoVersion: caption.graphic.photo?.version ?? null,
          integrationId: to.channelId,
          choice: to.choice,
          choiceName: to.choiceName,
        })),
      },
      'We couldn’t make the link.'
    );
    if (!answer) return;
    setMade({ weekId: week.id, name: name.trim(), url: answer.url, code: answer.code });
    setName('');
    setOpen(false);
  };

  return (
    <section
      className="flex flex-col gap-[14px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px]"
      data-testid="share-for-approval"
    >
      <div className="flex flex-wrap items-start justify-between gap-[12px]">
        <div className="flex max-w-[560px] flex-col gap-[4px]">
          <h2 className="text-[17px] font-[600]">Ask someone else to approve</h2>
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            Send a client or partner a private link to your waiting posts. They can approve each one or ask for a
            change, without an account.
          </p>
        </div>
        {!open && !made && ready.length > 0 && (
          <SecondaryButton testId="share-open" disabled={disabled} onClick={() => setOpen(true)}>
            Make a link
          </SecondaryButton>
        )}
      </div>

      {open && (
        <form
          className="flex flex-col gap-[12px]"
          onSubmit={(event) => {
            event.preventDefault();
            void make();
          }}
        >
          <label className="flex flex-col gap-[6px]">
            <span className="text-[14px] font-[600]">Who is it for?</span>
            <input
              autoFocus
              required
              value={name}
              maxLength={NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              data-testid="share-name"
              className="min-h-[42px] max-w-[320px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[10px] text-[15px] outline-none focus:border-btnPrimary"
            />
          </label>
          <p className="text-[14px] leading-[1.6]" data-testid="share-summary">
            They’ll see {ready.length === 1 ? 'the post' : `the ${ready.length} posts`} waiting for {listOf(channels)}.
            Each one they approve is scheduled straight away
            {real ? ', and published on your own account at its planned time.' : '.'}
          </p>
          <div className="flex flex-wrap gap-[10px]">
            <button
              type="submit"
              data-testid="share-make"
              disabled={disabled || !!busy || !name.trim() || !ready.length}
              className="min-h-[38px] rounded-full bg-btnPrimary px-[18px] py-[6px] text-[14px] font-[600] text-white disabled:opacity-60"
            >
              {busy === 'make' ? 'Making the link…' : 'Make the link'}
            </button>
            <SecondaryButton onClick={() => setOpen(false)} disabled={!!busy}>Cancel</SecondaryButton>
          </div>
        </form>
      )}

      {made && (
        <div className="flex flex-col gap-[12px] rounded-[10px] border border-newBorder p-[14px]" data-testid="share-made">
          <p className="text-[14px] leading-[1.6]">
            The link for {made.name} is ready. Send the code separately, by text for example, so a forwarded link
            isn’t enough on its own. We only show these once.
          </p>
          <CopyLine label="Link" value={made.url} testId="share-url" />
          <CopyLine label="Code" value={made.code} testId="share-code" />
          <div>
            <PrimarySmallButton testId="share-done" onClick={() => setMade(null)}>I’ve sent both</PrimarySmallButton>
          </div>
        </div>
      )}

      {problem && <p role="alert" className="text-[14px]">{problem}</p>}

      {links.length > 0 && (
        <ul className="flex flex-col gap-[14px]">
          {links.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              captions={captions}
              stopping={busy === link.id}
              onStop={() => void send(link.id, `/ours/approval-links/${link.id}/stop`, {}, 'We couldn’t switch the link off.')}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
