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
import { type ApprovalLink, type LinkPost, useApprovalLinks } from '@gitroom/frontend/ours/approval-links/approval.links.hooks';

const NAME_MAX = 60;
const ENDED = {
  stopped: 'Switched off',
  locked: 'Stopped after too many wrong codes',
  ended: 'Finished',
  left: 'Stopped working: the person who made it isn’t an owner or admin any more',
};

// A post that could be approved now, and where it would go
interface Ready {
  caption: Caption;
  to: Destination;
}
const placeOf = (to: Destination) => [to.channelName, to.choiceName].filter(Boolean).join(', ');
const asSeen = (caption: Caption) => ({
  id: caption.id,
  version: caption.version,
  photoVersion: caption.graphic.photo?.version ?? null,
});
// a tick is for the post as it is on the screen, going where it says there: a
// change to either takes it off
const versionTick = (caption: Caption) => Object.values(asSeen(caption)).join(' ');
const readyTick = ({ caption, to }: Ready) => [versionTick(caption), to.channelId, to.choice].join(' ');
const toggled = (ticks: string[], tick: string) =>
  ticks.includes(tick) ? ticks.filter((t) => t !== tick) : [...ticks, tick];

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

const headingOf = (caption: Caption, place: string | null) =>
  `${newDayjs(caption.scheduledFor).format('dddd DD/MM [at] HH:mm')}, ${PLATFORMS[caption.platform].label}, ${
    place ? `to ${place}` : 'on a channel that isn’t connected any more'
  }`;

// A post to tick: its day, platform, where it goes, and all of its words
const PostTick: FC<{ caption: Caption; place: string | null; note?: string; checked: boolean; onChange: () => void; testId: string }> = ({
  caption, place, note, checked, onChange, testId,
}) => (
  <label className="flex cursor-pointer items-start gap-[10px] text-[14px] leading-[1.5]" data-testid={testId}>
    <input type="checkbox" checked={checked} onChange={onChange} className="mt-[3px] h-[18px] w-[18px] shrink-0" />
    <span className="flex min-w-0 flex-col">
      <span className="font-[600]">{headingOf(caption, place)}</span>
      <span className="whitespace-pre-wrap text-textItemBlur [overflow-wrap:anywhere]">{caption.text}</span>
      {note && <span>{note}</span>}
    </span>
  </label>
);

// What the owner agrees to by sharing these posts: the same words whether a
// link is new or a changed post is shared again.
const WhatAYesDoes: FC<{ posts: { place: string | null; real: boolean }[] }> = ({ posts }) => {
  const real = Array.from(new Set(posts.flatMap((post) => (post.real && post.place ? [post.place] : []))));
  const tests = posts.some((post) => !post.real);
  return (
    <div className="flex flex-col gap-[6px] rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[8px] text-[14px] leading-[1.6]" data-testid="share-summary">
      <p>
        {real.length
          ? `When they approve a post, it’s published on ${listOf(real)} at its planned time, without asking you again.${
              tests ? ' Posts to a test channel are never published.' : ''
            }`
          : 'When they approve a post, it’s scheduled without asking you again. These go to a test channel, so nothing is published.'}
      </p>
      <p>
        If a post changes before they approve it, they can’t approve it until you share the new version. Once it’s
        approved, your team can still change it in Calendar, and it goes out as changed.
      </p>
    </div>
  );
};

const pictureNote = ({ graphic }: Caption, pictureOnly: boolean) =>
  pictureOnly
    ? 'The words are the same. Its picture has changed: look at it below first.'
    : graphic.path || graphic.photo || graphic.layout
    ? 'Its picture may have changed too: look at it below first.'
    : undefined;

const statusOf = ({ answer, changed, closed }: LinkPost, caption: Caption) =>
  caption.status === 'APPROVED'
    ? answer?.kind === 'APPROVED' && answer.by ? `Approved by ${answer.by}` : 'Approved'
    : caption.status === 'REJECTED'
    ? 'Rejected'
    : closed
    ? 'Not going out'
    : changed
    ? 'Changed since you shared it'
    : answer?.kind === 'CHANGE' && !answer.changedSince
    ? 'Asked for a change'
    : 'Waiting';

const LinkRow: FC<{
  link: ApprovalLink;
  captions: Map<string, Caption>;
  // something else is being sent
  busy: boolean;
  stopping: boolean;
  onStop: () => void;
  sharing: boolean;
  disabled: boolean;
  onShareAgain: (posts: Caption[]) => void;
}> = ({ link, captions, busy, stopping, onStop, sharing, disabled, onShareAgain }) => {
  const [ticks, setTicks] = useState<string[]>([]);
  const posts = link.posts.flatMap((post) => {
    const caption = captions.get(post.id);
    return caption ? [{ ...post, caption }] : [];
  });
  const changed = link.state === 'working' ? posts.filter((post) => post.changed) : [];
  const chosen = changed.filter(({ caption }) => ticks.includes(versionTick(caption)));
  const approved = link.posts.filter((p) => p.answer?.kind === 'APPROVED').length;
  // still to do: not changed or approved since
  const toChange = posts.filter(
    ({ answer, caption }) => answer?.kind === 'CHANGE' && !answer.changedSince && caption.status === 'PENDING_APPROVAL'
  ).length;
  const answers = [
    approved && `${approved} approved`,
    toChange && `${toChange} to change`,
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
            {answers || (link.openedAt ? 'Opened' : 'Not opened yet')}
          </span>
        </div>
        {(link.state === 'working' || link.state === 'left') && (
          <SecondaryButton testId="approval-link-stop" onClick={onStop} disabled={busy}>
            {stopping ? 'Switching off…' : 'Switch off'}
          </SecondaryButton>
        )}
      </div>
      {posts.length > 0 && (
        <details className="text-[14px] leading-[1.5]" data-testid="approval-link-posts">
          <summary className="cursor-pointer">{posts.length === 1 ? 'The post on this link' : `The ${posts.length} posts on this link`}</summary>
          <ul className="flex flex-col gap-[6px] pt-[8px]">
            {posts.map((post) => (
              <li key={post.id}>
                {headingOf(post.caption, post.place)}. <span className="text-textItemBlur">{statusOf(post, post.caption)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {changed.length > 0 && (
        <div className="flex flex-col items-start gap-[10px] rounded-[8px] border border-newBorder p-[12px] text-[14px] leading-[1.5]" data-testid="approval-changed">
          <p>
            {changed.length === 1 ? 'This post has' : 'These posts have'} changed since you shared{' '}
            {changed.length === 1 ? 'it' : 'them'}, so {link.name} can’t approve {changed.length === 1 ? 'it' : 'them'} until{' '}
            {link.mine ? 'you share' : 'the person who made this link shares'} the new{' '}
            {changed.length === 1 ? 'version' : 'versions'}.
          </p>
          {link.mine && (
            <>
              {changed.map(({ caption, place, pictureOnly }) => (
                <PostTick
                  key={caption.id}
                  caption={caption}
                  place={place}
                  note={pictureNote(caption, pictureOnly)}
                  checked={ticks.includes(versionTick(caption))}
                  onChange={() => setTicks((all) => toggled(all, versionTick(caption)))}
                  testId="share-again-post"
                />
              ))}
              {chosen.length > 0 && <WhatAYesDoes posts={chosen} />}
              <SecondaryButton
                testId="approval-share-again"
                onClick={() => onShareAgain(chosen.map(({ caption }) => caption))}
                disabled={disabled || sharing || !chosen.length}
              >
                {sharing
                  ? 'Sharing…'
                  : chosen.length
                  ? `Let them approve the new ${chosen.length === 1 ? 'version' : 'versions'}`
                  : 'Choose at least one post'}
              </SecondaryButton>
            </>
          )}
        </div>
      )}
      {link.posts.some((p) => p.answer?.note) && (
        <ul className="flex flex-col gap-[8px]">
          {link.posts.map(({ id, answer }) => {
            const caption = captions.get(id);
            if (!caption || !answer?.note) return null;
            return (
              <li
                key={id}
                data-testid="approval-change"
                className="rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[8px] text-[14px] leading-[1.5]"
              >
                <span className="font-[600]">
                  {newDayjs(caption.scheduledFor).format('dddd')}, {PLATFORMS[caption.platform].label}
                </span>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {answer.kind === 'APPROVED' ? 'Asked for before it was approved' : answer.by}: “{answer.note}”
                </p>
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
  const [ticks, setTicks] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // the form and the new link take turns: take the keyboard along
  const opener = useRef<HTMLButtonElement>(null);
  const madePanel = useRef<HTMLDivElement>(null);
  const showing = made ? 'made' : open ? 'form' : 'closed';
  const shown = useRef(showing);
  useEffect(() => {
    if (shown.current === showing) return;
    shown.current = showing;
    if (showing === 'made') madePanel.current?.focus();
    if (showing === 'closed') opener.current?.focus();
  }, [showing]);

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

  // an edit on this screen can leave a shared post behind its new version
  const versions = week.captions.map(versionTick).join();
  const shownVersions = useRef(versions);
  useEffect(() => {
    if (shownVersions.current === versions) return;
    shownVersions.current = versions;
    void mutate();
  }, [versions, mutate]);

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

  const waiting = week.captions.filter(
    (caption) =>
      caption.status === 'PENDING_APPROVAL' && new Date(caption.scheduledFor).getTime() > Date.now() + week.minLeadMs
  );
  const ready = waiting.flatMap((caption): Ready[] => {
    const to = destinationFor(caption);
    return to && (!to.chooseLabel || to.choice) ? [{ caption, to }] : [];
  });
  const leftOut = waiting.length - ready.length;
  const chosen = ready.filter((post) => ticks.includes(readyTick(post)));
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
        posts: chosen.map(({ caption, to }) => ({
          ...asSeen(caption), integrationId: to.channelId, choice: to.choice, choiceName: to.choiceName,
        })),
      },
      'We couldn’t make the link.'
    );
    if (!answer) return;
    setMade({ weekId: week.id, name: name.trim(), url: answer.url, code: answer.code });
    setName('');
    setTicks([]);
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
            Choose waiting posts and send a client or partner a private link to them. They can approve each one or ask
            for a change, without an account.
          </p>
        </div>
        {!open && !made && ready.length > 0 && (
          <SecondaryButton ref={opener} testId="share-open" disabled={disabled} onClick={() => setOpen(true)}>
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
          <fieldset className="flex flex-col gap-[10px]">
            <legend className="text-[14px] font-[600]">Which posts can they approve?</legend>
            {ready.length > 1 && (
              <button type="button" className="self-start text-[14px] underline" data-testid="share-all"
                onClick={() => setTicks(chosen.length === ready.length ? [] : ready.map(readyTick))}>
                {chosen.length === ready.length ? 'Clear all' : `Choose all ${ready.length}`}
              </button>
            )}
            {leftOut > 0 && (
              <p className="text-[14px] leading-[1.5] text-textItemBlur" data-testid="share-left-out">
                {leftOut} waiting {leftOut === 1 ? 'post isn’t' : 'posts aren’t'} listed, because{' '}
                {leftOut === 1 ? 'it has' : 'they have'} nowhere to go yet. Choose a channel under “Where posts go” first.
              </p>
            )}
            {ready.map((post) => {
              const tick = readyTick(post);
              return (
                <PostTick
                  key={post.caption.id}
                  caption={post.caption}
                  place={placeOf(post.to)}
                  checked={ticks.includes(tick)}
                  onChange={() => setTicks((all) => toggled(all, tick))}
                  testId="share-post"
                />
              );
            })}
          </fieldset>
          {chosen.length > 0 && <WhatAYesDoes posts={chosen.map(({ to }) => ({ place: placeOf(to), real: to.real }))} />}
          <div className="flex flex-wrap gap-[10px]">
            <button
              type="submit"
              data-testid="share-make"
              disabled={disabled || !!busy || !name.trim() || !chosen.length}
              className="min-h-[38px] rounded-full bg-btnPrimary px-[18px] py-[6px] text-[14px] font-[600] text-white disabled:opacity-60"
            >
              {busy === 'make'
                ? 'Making the link…'
                : chosen.length
                ? `Let them approve ${chosen.length === 1 ? 'this post' : `these ${chosen.length} posts`}`
                : 'Choose at least one post'}
            </button>
            <SecondaryButton onClick={() => setOpen(false)} disabled={!!busy}>Cancel</SecondaryButton>
          </div>
        </form>
      )}

      {made && (
        <div ref={madePanel} tabIndex={-1} data-testid="share-made"
          className="flex flex-col gap-[12px] rounded-[10px] border border-newBorder p-[14px] outline-none">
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
              busy={!!busy}
              stopping={busy === link.id}
              sharing={busy === `share ${link.id}`}
              disabled={disabled || !!busy}
              onShareAgain={(posts) =>
                void send(`share ${link.id}`, `/ours/approval-links/${link.id}/share`, { posts: posts.map(asSeen) }, 'We couldn’t share the new version.')
              }
              onStop={() => void send(link.id, `/ours/approval-links/${link.id}/stop`, {}, 'We couldn’t switch the link off.')}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
