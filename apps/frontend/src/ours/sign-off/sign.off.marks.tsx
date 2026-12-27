'use client';
// OURS (2026-12-27): what upstream's calendar and editor say about a post that
// waits for the owner's yes. Each is called there by one marked line, and shows
// nothing while the sign-off is off.
import { FC } from 'react';
import Link from 'next/link';
import { useExistingData } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { useSignOff, useSignOffPosts, useSignOffRefresh } from '@gitroom/frontend/ours/sign-off/sign.off.hooks';

// A calendar card, above the start of its text.
export const SignOffMarker: FC<{ postId: string }> = ({ postId }) => {
  const { data } = useSignOff();
  const mark = data?.on && data.marks.find((row) => row.postId === postId);
  if (!mark) return null;
  const words = mark.status === 'CHANGES' ? 'Change asked for' : data.owner ? 'Needs your yes' : 'Needs a yes';
  return (
    <div className="text-start text-[12px] font-[600] truncate" title={words} data-testid="sign-off-marker">
      {words}
    </div>
  );
};

// What the editor's buttons do for someone whose posts wait: there is one way
// to put a post forward, and it says so. `label` keeps upstream's for everyone else.
export const useSignOffEditor = () => {
  const { data } = useSignOff();
  const refresh = useSignOffRefresh();
  const waits = !!data?.on && data.waits;
  return {
    waits,
    label: (label: string) => (waits ? 'Send for approval' : label),
    // the message once the post is saved, and the lists it is on now
    saved: (type: string, message: string) => {
      if (data?.on) void refresh();
      return waits && type !== 'draft' ? 'Sent to the owner. It goes out once they say yes.' : message;
    },
  };
};

const Notice: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    role="status"
    data-testid="sign-off-notice"
    className="max-h-[25vh] overflow-y-auto px-[20px] py-[12px] mobile:px-[16px] text-[14px] leading-[1.6] text-textColor border-b border-newBorder break-words"
  >
    {children}
  </div>
);

// Inside the editor: where this post stands, and what the notes on it say.
export const SignOffNotice: FC = () => {
  const { posts } = useExistingData();
  const { data } = useSignOff();
  const root = posts?.[0];
  const mark = data?.on ? data.marks.find((row) => row.postId === root?.id) : undefined;
  const { data: list } = useSignOffPosts(!!mark && (data!.owner || data!.waits));
  const post = list?.posts.find((row) => row.id === root?.id);
  if (!data?.on) return null;
  if (mark) {
    const words = data.owner
      ? `${post?.askedBy || 'Someone in your team'} sent you this post. Scheduling it here approves it, with any changes you make.`
      : !data.waits
      ? 'This post is waiting for the owner’s yes. Only the owner can schedule it.'
      : mark.status === 'CHANGES'
      ? 'The owner asked for a change. Send it for approval again when it’s ready.'
      : 'This post is waiting for the owner’s yes. Saving it as a draft takes it back.';
    return (
      <Notice>
        {words}
        {post?.notes.map((note) => (
          <div key={note.id} className="mt-[4px] whitespace-pre-line [overflow-wrap:anywhere]">
            <span className="font-[600]">{note.mine ? 'You' : note.by}:</span> {note.text}
          </div>
        ))}
        {!!post && (
          <Link href="/approvals" target="_blank" className="mt-[4px] block w-fit underline underline-offset-2">
            Reply in Approvals
          </Link>
        )}
      </Notice>
    );
  }
  if (!data.waits) return null;
  if (root?.state === 'QUEUE') {
    return <Notice>This post is scheduled. If you change it, it comes off the schedule until the owner says yes again.</Notice>;
  }
  if (root?.state === 'PUBLISHED') {
    return <Notice>This post has already gone out. Ask the owner if it needs changing.</Notice>;
  }
  return <Notice>The owner checks your posts before they go out. Send this one for approval when it’s ready.</Notice>;
};
