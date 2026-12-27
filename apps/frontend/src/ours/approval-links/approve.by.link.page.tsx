'use client';
// OURS (2026-12-24): what someone with an approval link sees. Their code and
// name first, then the posts. A post is approved only by pressing Approve and
// then saying yes to the channel and time it goes out on.
import { FC, FormEvent, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { LogoTextComponent } from '@gitroom/frontend/ours/brand/logo-text';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { describeDetails, PrimarySmallButton, SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import {
  type Entry, type SharedPost, type SharedPosts, useApproveByLink, useSharedPicture, useSharedPosts,
} from '@gitroom/frontend/ours/approval-links/approval.links.hooks';

const NOTE_MAX = 500;
const NAME_MAX = 60;
// as the server takes it (approval.link.dto.ts)
const NAME = String.raw`\s*[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’\-]*`;
const NOT_NOW = 'We couldn’t schedule this post, so it isn’t approved. Please tell the person who sent you the link.';
// the answer may have arrived, so this never says it didn't
const UNSURE = 'We couldn’t check whether that went through. Check your internet connection, then open the link again to see.';
const CHANGED = 'This post changed after you opened it, so your answer wasn’t sent.';
const TOO_LATE = 'Your request wasn’t sent, because this post has been approved already. Please tell the person who sent you the link.';
const field =
  'min-h-[44px] w-full rounded-[8px] border border-newBorder bg-newBgColorInner px-[12px] text-[16px] outline-none focus:border-btnPrimary';

// big enough for a thumb
const buttons = 'flex flex-wrap gap-[10px] [&_button]:min-h-[44px]';

const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-screen flex-col bg-newBgColorInner text-newTextColor [&_:focus-visible]:![outline:3px_solid_var(--new-btn-text)] [&_:focus-visible]:outline-offset-2">
    <main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-[20px] px-[16px] py-[28px]">
      <LogoTextComponent />
      {children}
    </main>
    <footer className="flex justify-center p-[16px] text-[12px] text-textItemBlur">
      <a href={brand.sourceCodeUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
        Source code
      </a>
    </footer>
  </div>
);

const Picture: FC<{ entry: Entry; post: SharedPost }> = ({ entry, post }) => {
  const { data, error, mutate } = useSharedPicture(entry, post);
  const src = typeof post.picture === 'string' ? post.picture : data;
  if (!post.picture) return null;
  if (error && !src) {
    return (
      <p role="alert" className="text-[14px]">
        We couldn’t load this post’s picture.{' '}
        <button type="button" className="underline" onClick={() => void mutate()}>Try again</button>
      </p>
    );
  }
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="The picture on this post" className="w-full rounded-[10px] border border-newBorder" />
  ) : (
    <div className="flex aspect-square w-full items-center justify-center rounded-[10px] border border-newBorder text-[14px] text-textItemBlur" role="status">
      Loading the picture…
    </div>
  );
};

const PostCard: FC<{
  entry: Entry;
  post: SharedPost;
  name: string;
  writtenByAi: boolean;
  onAnswered: (next?: SharedPosts) => Promise<SharedPosts | undefined>;
  // the post has left the link, and this card with it
  onGone: (problem: string) => void;
}> = ({ entry, post, name, writtenByAi, onAnswered, onGone }) => {
  const send = useApproveByLink(entry);
  const [mode, setMode] = useState<'view' | 'confirm' | 'change'>('view');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; to: 'approve' | 'change' } | null>(null);
  const picture = useSharedPicture(entry, post);
  // never approve a post whose picture they haven't seen
  const unseen = post.picture === true && !picture.data;

  // the buttons change places: take the keyboard, and a screen reader, along
  const card = useRef<HTMLElement>(null);
  const confirming = useRef<HTMLDivElement>(null);
  const shownMode = useRef(mode);
  useEffect(() => {
    if (shownMode.current === mode) return;
    shownMode.current = mode;
    if (mode === 'confirm') confirming.current?.focus();
    if (mode === 'view') card.current?.focus({ preventScroll: true });
  }, [mode]);

  // a yes is to the version it was asked about
  useEffect(() => {
    setMode((current) => (current === 'confirm' ? 'view' : current));
  }, [post.version, post.photoVersion]);

  // the posts as they are now, and the message with them
  const reload = async (text: string) => {
    const now = await onAnswered().catch((): undefined => undefined);
    if (now && !now.posts.some((shared) => shared.id === post.id)) onGone(text);
  };

  const answer = async (path: 'approve' | 'change', body: object) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await send(path, {
        id: post.id, name, version: post.version, photoVersion: post.photoVersion ?? undefined, ...body,
      });
      if (res.ok) {
        await onAnswered(await res.json());
        setMode('view');
        setNote('');
        return;
      }
      const text =
        res.status === 409
          ? CHANGED
          : res.status === 408 || res.status >= 500
          ? UNSURE
          : res.status === 402
          ? NOT_NOW
          : (await readError(res)) || NOT_NOW;
      setProblem({ text, to: path });
      // keep a typed note through a change
      setMode((current) => (current === 'confirm' ? 'view' : current));
      await reload(text);
    } catch {
      // the answer may have arrived: show the posts as they are now
      setProblem({ text: UNSURE, to: path });
      setMode((current) => (current === 'confirm' ? 'view' : current));
      await reload(UNSURE);
    } finally {
      setBusy(false);
    }
  };

  // Once the post is approved: a request that came too late still says so,
  // and a yes we couldn't check on does until it's saved as theirs.
  const shownProblem =
    post.state !== 'approved' || problem?.text === UNSURE
      ? post.answer?.kind === 'APPROVED' && problem?.to === 'approve' ? null : problem?.text
      : problem?.to === 'change' ? TOO_LATE : null;
  const changeAsked = post.answer?.kind === 'CHANGE' ? post.answer : null;
  return (
    <article
      ref={card}
      tabIndex={-1}
      aria-labelledby={`post-${post.id}`}
      className="flex flex-col gap-[14px] rounded-[18px] border border-newBorder bg-newBgColor p-[18px]"
      data-testid="shared-post"
      data-state={post.state}
    >
      <div className="flex flex-wrap items-start justify-between gap-[8px]">
        <div id={`post-${post.id}`} className="flex flex-col gap-[2px]">
          <h2 className="text-[16px] font-[600]">{post.platform}</h2>
          <span className="text-[14px] text-textItemBlur [overflow-wrap:anywhere]">
            {post.when}{post.channel && `, on ${post.channel}`}
          </span>
          {writtenByAi && post.text !== null && (
            <span className="text-[13px] text-textItemBlur" data-testid="shared-written-by-ai">Written by AI</span>
          )}
        </div>
        <span className={clsx('k-sticker', post.state === 'approved' ? 'k-sticker-ok' : post.state === 'closed' ? 'k-sticker-off' : 'k-sticker-wait')}>
          {post.state === 'approved' ? 'Approved' : post.state === 'closed' ? 'Not going out' : post.state === 'changed' ? 'Being changed' : 'Waiting for you'}
        </span>
      </div>
      <Picture entry={entry} post={post} />
      {post.text !== null && (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[16px] leading-[1.6]" data-testid="shared-text">
          {post.text}
        </p>
      )}
      {post.state === 'waiting' && post.checkFirst.length > 0 && (
        <p className="rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-[12px] py-[8px] text-[14px] leading-[1.5]">
          Check before approving: {describeDetails(post.checkFirst)}{' '}
          {post.checkFirst.length === 1 ? 'isn’t' : 'aren’t'} in the business’s details. That’s fine if it’s true.
        </p>
      )}
      {changeAsked && (post.state === 'waiting' || post.state === 'changed') && (
        <div className="rounded-[8px] border border-newBorder px-[12px] py-[8px] text-[14px] leading-[1.5]" data-testid="shared-change">
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {changeAsked.by} asked for a change: “{changeAsked.note}”
          </p>
          <p className="text-textItemBlur">
            {changeAsked.changedSince ? 'The post has been changed since.' : 'It hasn’t been changed yet.'}
          </p>
        </div>
      )}
      <div role="status" className="empty:hidden">
        {post.state === 'changed' && (
          <p className="text-[14px] leading-[1.5]" data-testid="shared-being-changed">
            This post has been changed since it was shared with you. You can approve it once the person who sent the
            link has shared the new version. Open the link again later to see it.
          </p>
        )}
        {post.state === 'approved' && (
          <p className="text-[14px]" data-testid="shared-approved">
            {post.answer?.kind === 'APPROVED' && post.answer.by ? `Approved by ${post.answer.by}. ` : 'Approved. '}
            {post.test
              ? 'This is a test channel, so nothing is published.'
              : post.sent
              ? 'It has gone out.'
              : 'It goes out by itself at the time above.'}
            {post.edited && ' The business has changed the words since it was approved.'}
          </p>
        )}
      </div>
      {shownProblem && <p role="alert" className="text-[14px]">{shownProblem}</p>}

      {post.state === 'waiting' && mode === 'view' && (
        <div className={buttons}>
          <PrimarySmallButton testId="shared-approve" disabled={busy || unseen} onClick={() => { setProblem(null); setMode('confirm'); }}>
            Approve
          </PrimarySmallButton>
          <SecondaryButton testId="shared-ask" disabled={busy} onClick={() => { setProblem(null); setMode('change'); }}>
            Ask for a change
          </SecondaryButton>
        </div>
      )}
      {post.state === 'waiting' && mode === 'confirm' && (
        <div ref={confirming} tabIndex={-1} className="flex flex-col gap-[12px] outline-none" role="group"
          aria-labelledby={`confirm-${post.id}`} data-testid="shared-confirm">
          <p id={`confirm-${post.id}`} className="text-[15px] leading-[1.6]">
            {post.test
              ? `Approve this for ${post.channel}? It’s a test channel, so nothing is published.`
              : `Publish this on ${post.channel} on ${post.when}?`}
          </p>
          <div className={buttons}>
            <PrimarySmallButton testId="shared-yes" disabled={busy || unseen} onClick={() => void answer('approve', {})}>
              {busy ? 'Approving…' : 'Yes, approve it'}
            </PrimarySmallButton>
            <SecondaryButton disabled={busy} onClick={() => setMode('view')}>Not yet</SecondaryButton>
          </div>
        </div>
      )}
      {post.state === 'waiting' && mode === 'change' && (
        <form
          className="flex flex-col gap-[12px]"
          onSubmit={(event) => {
            event.preventDefault();
            void answer('change', { note: note.trim() });
          }}
        >
          <label className="flex flex-col gap-[6px]">
            <span className="text-[14px] font-[600]">What should change?</span>
            <textarea
              autoFocus
              required
              rows={3}
              maxLength={NOTE_MAX}
              value={note}
              readOnly={busy}
              onChange={(event) => setNote(event.target.value)}
              data-testid="shared-note"
              className={clsx(field, 'py-[10px]')}
            />
          </label>
          <div className={buttons}>
            <button
              type="submit"
              data-testid="shared-send"
              disabled={busy || !note.trim()}
              className="min-h-[38px] rounded-full bg-btnPrimary px-[18px] py-[6px] text-[14px] font-[600] text-white disabled:opacity-60"
            >
              {busy ? 'Sending…' : 'Send'}
            </button>
            <SecondaryButton disabled={busy} onClick={() => setMode('view')}>Cancel</SecondaryButton>
          </div>
        </form>
      )}
    </article>
  );
};

export const ApproveByLinkPage: FC = () => {
  // null until the browser has read it: the server never has the token
  const [token, setToken] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [entry, setEntry] = useState<Entry | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const { data, error, isLoading, mutate } = useSharedPosts(entry);

  useEffect(() => {
    const read = () => {
      setToken(window.location.hash.slice(1));
      setEntry(null);
      setGone(null);
    };
    read();
    // another link opened in the same tab changes only the part after the "#"
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  if (token === null) return <Shell>{null}</Shell>;
  if (!token) {
    return (
      <Shell>
        <h1 className="k-display text-[26px] leading-[1.15]">This link isn’t complete</h1>
        <p className="text-[16px] leading-[1.6]">Open it again from the message you were sent, or copy all of it.</p>
      </Shell>
    );
  }

  if (!data || !entry) {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      if (isLoading) return;
      const next = { token, code: code.trim() };
      // the same code again, after a lost connection
      if (entry && entry.code === next.code) void mutate();
      else setEntry(next);
    };
    return (
      <Shell>
        <div className="flex flex-col gap-[8px]">
          <h1 className="k-display text-[26px] leading-[1.15]">Posts to approve</h1>
          <p className="text-[16px] leading-[1.6] text-textItemBlur">
            Someone has asked you to check their social media posts. Nothing goes out until it’s approved.
          </p>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-[16px] rounded-[18px] border border-newBorder bg-newBgColor p-[18px]">
          <label className="flex flex-col gap-[6px]">
            <span className="text-[14px] font-[600]">Your name</span>
            <input required autoComplete="name" value={name} maxLength={NAME_MAX} onChange={(event) => setName(event.target.value)}
              pattern={NAME} title="Use letters and numbers" data-testid="entry-name" className={field} />
          </label>
          <label className="flex flex-col gap-[6px]">
            <span className="text-[14px] font-[600]">The code you were given</span>
            <input required autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} maxLength={20}
              onChange={(event) => setCode(event.target.value)} data-testid="entry-code" className={clsx(field, 'uppercase')} />
          </label>
          {error && !isLoading && <p role="alert" className="text-[14px]" data-testid="entry-error">{error.message}</p>}
          <button type="submit" data-testid="entry-open" disabled={isLoading || !name.trim() || !code.trim()}
            className="min-h-[44px] self-start rounded-full bg-btnPrimary px-[22px] text-[15px] font-[600] text-white disabled:opacity-60">
            {isLoading ? 'Opening…' : 'See the posts'}
          </button>
        </form>
      </Shell>
    );
  }

  const left = data.posts.filter((post) => post.state === 'waiting').length;
  return (
    <Shell>
      <div className="flex flex-col gap-[8px]">
        <h1 className="k-display text-[26px] leading-[1.15] [overflow-wrap:anywhere]">Posts for {data.businessName}</h1>
        <p className="text-[16px] leading-[1.6] text-textItemBlur" data-testid="shared-summary">
          {!data.posts.length
            ? 'There’s nothing here to approve any more. Ask the person who sent you the link for a new one.'
            : left
            ? `${left} ${left === 1 ? 'post is' : 'posts are'} waiting for you. Nothing goes out until it’s approved.`
            : 'Nothing is waiting for you. Thank you.'}
        </p>
        {data.timezone && data.posts.length > 0 && (
          <p className="text-[13px] text-textItemBlur">Times are in the {data.timezone.replace(/_/g, ' ')} time zone.</p>
        )}
      </div>
      {gone && <p role="alert" className="text-[14px]" data-testid="shared-gone">{gone}</p>}
      {data.posts.map((post) => (
        <PostCard key={post.id} entry={entry} post={post} name={name.trim()} writtenByAi={data.writtenByAi}
          // asked again after an answer: two sent together can come back in either order
          onAnswered={(next) => (next ? mutate(next) : mutate())} onGone={setGone} />
      ))}
    </Shell>
  );
};
