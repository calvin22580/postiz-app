'use client';
// OURS (2026-12-27): "Approvals". The owner reads each post a team member sent,
// as it will go out, and says yes or asks for a change. The person who sent it
// sees the same posts, the notes on them, and nothing to approve.
import { FC, useCallback, useId, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { VideoOrImage } from '@gitroom/react/helpers/video.or.image';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { getTimezone, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { NOTE_LENGTH } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off.dto';
import { calendarLink } from '@gitroom/frontend/ours/connector/connector.page';
import { repeatText } from '@gitroom/frontend/ours/calendar/repeat.marker';
import { Button, Card, Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { inCards, SignOffPost, useSignOff, useSignOffPosts, useSignOffRefresh } from '@gitroom/frontend/ours/sign-off/sign.off.hooks';

const when = (date: string) => newDayjs(date).format('ddd DD/MM/YYYY [at] HH:mm');
const link = 'underline underline-offset-2 text-[14px] min-h-[40px] inline-flex items-center';

const Words: FC<{ post: SignOffPost }> = ({ post }) => (
  <div className="flex flex-col gap-[14px]">
    {!!post.title && <p className="text-[15px] font-[600] [overflow-wrap:anywhere]" dir="auto">{post.title}</p>}
    {post.parts.map((part, index) => (
      <div key={part.id} className={index ? 'flex flex-col gap-[8px] border-s-2 border-newBorder ps-[14px]' : 'flex flex-col gap-[10px]'}>
        {!!index && <p className="text-[13px] text-textItemBlur">{index === 1 ? 'Then, underneath' : 'And then'}</p>}
        {!!part.text && <p className="text-[15px] leading-[1.6] whitespace-pre-line [overflow-wrap:anywhere]" dir="auto">{part.text}</p>}
        {!!part.images.length && (
          <ul className="flex flex-wrap gap-[8px]">
            {part.images.map((image, at) => (
              <li key={image.path + at} className="w-[140px] h-[140px] mobile:w-[104px] mobile:h-[104px] overflow-hidden rounded-[10px] border border-newBorder">
                <a href={image.path} target="_blank" rel="noopener noreferrer" aria-label={`Open picture or video ${at + 1} of ${part.images.length}${image.alt ? `: ${image.alt}` : ''}`} className="block h-full">
                  <VideoOrImage src={image.path} autoplay={false} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    ))}
  </div>
);

const Notes: FC<{ post: SignOffPost }> = ({ post }) =>
  post.notes.length ? (
    <ul className="flex flex-col gap-[10px]" aria-label="Notes" data-testid="approval-notes">
      {post.notes.map((note) => (
        <li key={note.id} className="rounded-[10px] bg-newBgColorInner px-[14px] py-[10px]">
          <p className="text-[13px] text-textItemBlur [overflow-wrap:anywhere]">{note.mine ? 'You' : note.by}, {when(note.at)}</p>
          <p className="text-[14px] leading-[1.6] whitespace-pre-line [overflow-wrap:anywhere]" dir="auto">{note.text}</p>
        </li>
      ))}
    </ul>
  ) : null;

const NoteForm: FC<{ label: string; send: string; busy: boolean; onSend: (text: string) => Promise<boolean>; onClose: () => void }> = ({
  label, send, busy, onSend, onClose,
}) => {
  const id = useId();
  const [text, setText] = useState('');
  return (
    <form
      className="flex flex-col gap-[10px]"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!busy && text.trim() && (await onSend(text.trim()))) onClose();
      }}
    >
      <label htmlFor={id} className="text-[14px] font-[600]">{label}</label>
      <textarea
        id={id}
        autoFocus
        rows={3}
        maxLength={NOTE_LENGTH}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="w-full rounded-[10px] border border-newBorder bg-newBgColorInner p-[12px] text-[15px] mobile:text-[16px] leading-[1.6] outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary"
      />
      <div className="flex flex-wrap gap-[10px]">
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="min-h-[40px] px-[16px] py-[8px] rounded-[10px] text-[14px] font-[500] bg-btnPrimary text-white disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2"
        >
          {send}
        </button>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
};

const Status: FC<{ post: SignOffPost; owner: boolean }> = ({ post, owner }) => {
  const words = post.status === 'CHANGES'
    ? owner ? 'You asked for a change' : 'The owner asked for a change'
    : owner ? '' : 'Waiting for the owner’s yes';
  return words ? <p className="text-[14px] font-[600]" data-testid="approval-status">{words}</p> : null;
};

const Post: FC<{ posts: SignOffPost[]; owner: boolean }> = ({ posts, owner }) => {
  const fetch = useFetch();
  const toast = useToaster();
  const refresh = useSignOffRefresh();
  const t = useT() as unknown as Parameters<typeof repeatText>[0];
  const heading = useId();
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [post] = posts;
  const off = posts.filter((row) => row.channel.disabled);
  const names = posts.map((row) => row.channel.name).join(', ');

  // One channel after another. The first that can't be done stops the rest,
  // which stay in the list, and says why.
  const each = useCallback(
    async (path: string, body: (row: SignOffPost) => object, done: string) => {
      setBusy(true);
      let problem = '';
      for (const row of posts) {
        const res = await fetch(`/ours/sign-off/posts/${row.id}/${path}`, { method: 'POST', body: JSON.stringify(body(row)) }).catch(() => null);
        if (res?.ok) continue;
        problem = (res && (await readError(res))) || 'We couldn’t confirm that. Check the calendar before trying again.';
        const stale = res?.status === 409 && (await res.clone().json().catch((): null => null))?.calendarStale;
        if (stale) problem = 'This post has changed since you opened it. Here is the latest version.';
        if (posts.length > 1) problem = `${row.channel.name}: ${problem}`;
        break;
      }
      toast.show(problem || done, problem ? 'warning' : 'success');
      await refresh();
      setBusy(false);
      return !problem;
    },
    [fetch, posts, refresh, toast]
  );

  const goesNow = post.asap || post.past;
  const approve = () => each(
    'approve',
    (row) => ({ version: row.version, ...(goesNow ? { now: true } : {}) }),
    goesNow ? 'Approved. It’s going out now.' : `Approved. It goes out on ${when(post.date)}.`
  );
  const note = (sendBack: boolean) => (text: string) =>
    each('notes', () => ({ text, ...(sendBack ? { sendBack } : {}) }), sendBack ? 'Sent back with your note' : 'Note added');

  return (
    <li>
      <Card testId="approval-post">
        <div className="flex flex-col gap-[8px]">
          <h2 id={heading} className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px] text-[15px] font-[600]">
            {posts.map(({ id, channel }) => (
              <span key={id} className="flex items-center gap-[8px]">
                <img src={channel.picture || '/no-picture.jpg'} alt="" className="w-[24px] h-[24px] rounded-full object-cover" />
                <PlatformIcon identifier={channel.providerIdentifier} size={16} />
                <bdi className="[overflow-wrap:anywhere]">{channel.name}</bdi>
              </span>
            ))}
          </h2>
          <p className="text-[14px]">
            {post.asap ? 'As soon as it’s approved' : when(post.date)}
            {post.repeats ? `. ${repeatText(t, post.repeats)}` : ''}
          </p>
          {!post.mine && (
            <p className="text-[13px] text-textItemBlur [overflow-wrap:anywhere]">Sent by {post.askedBy}, {when(post.askedAt)}</p>
          )}
          <Status post={post} owner={owner} />
        </div>
        <Words post={post} />
        <Notes post={post} />
        {post.more && (
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            This post has more settings than you can see here. Open it in the calendar to check them.
          </p>
        )}
        {!!off.length && (
          <Notice tone="attention">
            {off.map((row) => row.channel.name).join(', ')} {off.length === 1 ? 'is' : 'are'} switched off or needs connecting again, so this can’t go out there yet.
          </Notice>
        )}
        {post.past && (
          <Notice>
            {owner
              ? 'Its time has passed. Post it now, or open it in the calendar to choose a new time.'
              : 'Its time has passed. The owner can still approve it, or you can open it and choose a new time.'}
          </Notice>
        )}
        {writing ? (
          <NoteForm
            label={owner ? 'What should change?' : 'Your note to the owner'}
            send={owner ? 'Send back' : 'Add note'}
            busy={busy}
            onSend={note(owner)}
            onClose={() => setWriting(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]" role="group" aria-labelledby={heading}>
            {owner && (
              <Button primary onClick={approve} disabled={busy} testId="approve-post">
                {goesNow ? 'Approve and post now' : 'Approve'}
              </Button>
            )}
            <Button onClick={() => setWriting(true)} disabled={busy} testId="approval-note">
              {owner ? 'Ask for a change' : 'Add a note'}
            </Button>
            {post.mine && (
              <Button onClick={() => each('take-back', () => ({}), 'Taken back. It’s a draft in your calendar.')} disabled={busy} testId="approval-take-back">
                Take it back
              </Button>
            )}
            <Link href={calendarLink(post.date)} className={link} aria-label={`Open in calendar: ${names}, ${when(post.date)}`}>
              Open in calendar
            </Link>
          </div>
        )}
      </Card>
    </li>
  );
};

export const ApprovalsPage: FC = () => {
  const { data: signOff, error: failed } = useSignOff();
  const { data, error } = useSignOffPosts(!!signOff?.on);
  const problem = failed || error;
  if (problem) {
    return (
      <Shell>
        <Notice tone="attention">
          {problem instanceof BusinessSwitchedError
            ? 'You’ve switched to another business. Refresh this page to see its posts.'
            : 'We couldn’t load the posts waiting for approval. Please refresh the page.'}
        </Notice>
      </Shell>
    );
  }
  if (signOff && !signOff.on) {
    return <Shell><Notice>Approvals aren’t switched on.</Notice></Shell>;
  }
  if (!signOff || !data) {
    return <Shell><p role="status" className="text-[15px]">Loading…</p></Shell>;
  }
  const { owner } = signOff;
  const cards = inCards(data.posts, owner);
  const checked = signOff.people.filter((person) => person.waits);
  return (
    <Shell>
      <div className="flex flex-col gap-[8px]">
        <h1 className="text-[24px] font-[600]">{owner ? 'Waiting for your yes' : 'Sent to the owner'}</h1>
        {!!cards.length && (
          <p className="text-[15px] leading-[1.6] text-textItemBlur">
            {owner
              ? 'Nothing here goes out until you approve it.'
              : 'These go out once the owner says yes. If you change one, send it for approval again.'}{' '}
            Times are {getTimezone()}.
          </p>
        )}
      </div>
      {cards.length ? (
        <ul className="flex flex-col gap-[20px]">
          {cards.map((posts) => <Post key={posts[0].id} posts={posts} owner={owner} />)}
        </ul>
      ) : (
        <Card testId="approvals-empty">
          <p className="text-[15px] leading-[1.6]">
            {!owner && !signOff.waits
              ? 'Nothing is waiting. The owner isn’t checking your posts, so you can schedule them yourself.'
              : !owner
              ? 'Nothing is waiting. Posts you send for approval show here, with any notes from the owner.'
              : checked.length
              ? 'You’re up to date. When someone sends you a post, it shows here.'
              : 'You’re not checking anyone’s posts yet. Choose whose posts you want to see first in Settings, Teams.'}
          </p>
          {owner && (
            <Link href="/settings?tab=teams" className={link}>{checked.length ? 'Choose whose posts you check' : 'Open Teams'}</Link>
          )}
        </Card>
      )}
    </Shell>
  );
};
