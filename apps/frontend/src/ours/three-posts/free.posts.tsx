'use client';
// OURS (2026-12-27): the free posts an owner signed up from, waiting in the
// writing step of their first week (ours/docs/three-posts.md).
import { FC, useRef, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { ThreePost, ThreePosts } from '@gitroom/helpers/ours/three.posts';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { editorContent } from '@gitroom/frontend/ours/first-week/first.week.content';
import { useMyThreePosts } from './three.posts.hooks';
import { useKeptPhotos } from './three.posts.photos';

export interface FreePostImage {
  id: string;
  path: string;
}

export const FreePosts: FC<{
  free: Extract<ThreePosts, { state: 'ready' }>;
  busy: boolean;
  button: string;
  onOpen: (content: string, image: FreePostImage[], day: string, onSaved: () => void) => void;
}> = ({ free, busy, button, onOpen }) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const { mutate } = useMyThreePosts();
  const photos = useKeptPhotos(free.about ? free.id : undefined);
  const [sending, setSending] = useState(false);
  // each photo goes to the media library once while this page is open, however
  // often a post is opened
  const sent = useRef(new Map<number, FreePostImage>());

  const send = async (photo: number) => {
    const before = sent.current.get(photo);
    const kept = photos?.[photo - 1];
    if (before || !kept) return before;
    const body = new FormData();
    body.append('file', kept.blob, 'photo.jpg');
    const res = await fetch('/media/upload-simple', { method: 'POST', body }).catch((): null => null);
    const media = res?.ok ? await res.json().catch((): null => null) : null;
    if (!media?.id || !media?.path) return undefined;
    sent.current.set(photo, { id: media.id, path: media.path });
    return sent.current.get(photo);
  };

  // remembered with the posts, so it isn't scheduled twice by mistake
  const saved = async (post: number) => {
    await fetch('/ours/my-three-posts/saved', { method: 'POST', body: JSON.stringify({ post }) }).catch((): null => null);
    await mutate();
  };

  const open = async (post: ThreePost, index: number) => {
    if (busy || sending) return;
    setSending(true);
    const image = (await Promise.all((post.photos || []).map(send))).filter((i): i is FreePostImage => !!i);
    setSending(false);
    if (image.length < (post.photos || []).length) {
      toaster.show('We couldn’t add every photo. Please add them in the editor.', 'warning');
    }
    onOpen(editorContent(post.text.split('\n')), image, post.date, () => saved(index));
  };

  return (
    <div className="flex flex-col gap-[10px]" data-testid="first-week-three-posts">
      <p className="text-[15px] leading-[1.6]">
        {free.website
          ? `The posts AI wrote from ${new URL(free.website).hostname}. Read each one before you schedule it, in case a page was out of date or the day it was written for has passed.`
          : 'The posts AI wrote from your photos. Read each one before you schedule it.'}
      </p>
      {!!free.about && photos && !photos.length && (
        <p className="text-[15px] leading-[1.6]" data-testid="first-week-no-photos">
          Your photos aren’t in this browser. Add them in the editor, or open {'“'}Your first week{'”'} in the browser you started in.
        </p>
      )}
      <ul className="flex flex-col gap-[10px]">
        {free.posts.map((post, index) => (
          <li key={index} className="flex flex-col gap-[10px] rounded-[12px] border border-newBorder bg-newBgColorInner p-[16px]">
            <p className="text-[13px] text-textItemBlur">Written for {newDayjs(post.date).format('dddd DD/MM/YYYY')}</p>
            {!!photos?.length && !!post.photos?.length && (
              <div className="flex flex-wrap gap-[8px]">
                {post.photos.map((photo) => photos[photo - 1] && (
                  <img key={photo} src={photos[photo - 1].url} alt={`Your photo ${photo}`} className="h-[96px] w-[96px] rounded-[8px] object-cover" />
                ))}
              </div>
            )}
            {post.ask && <p className="text-[14px] font-[600] leading-[1.5]">{post.ask}</p>}
            <p className="whitespace-pre-line text-[15px] leading-[1.6] [overflow-wrap:anywhere]">{post.text}</p>
            {post.saved && <p className="text-[14px] font-[600] leading-[1.5]">You’ve already saved this one to your calendar.</p>}
            <button type="button" className={clsx(button, 'self-start')} disabled={busy || (!!free.about && !photos)} onClick={() => open(post, index)}>
              {sending ? 'Opening…' : post.saved ? 'Use it again' : 'Open in the editor'}<span className="sr-only"> (post {index + 1})</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
