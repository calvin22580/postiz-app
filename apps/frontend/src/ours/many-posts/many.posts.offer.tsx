'use client';
// OURS: in the post editor, under the text: "This looks like 7 posts", when a
// whole list was pasted into one post. Called from upstream's editor.tsx by
// one marked line. It only offers: the text goes to "Add many posts" when the
// owner presses it, and the post waits there for them to come back to.
import { FC, useEffect, useState } from 'react';
import clsx from 'clsx';
import { usePathname, useRouter } from 'next/navigation';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { useManyPosts } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { takeFromEditor, useManyPostsStore } from '@gitroom/frontend/ours/many-posts/many.posts.store';

const PAGE = '/many-posts';
// three short posts have at least this many letters
const LEAST = 120;

const plain = (content?: string) => stripHtmlValidation('normal', content || '', false, true).trim();

// The editor draws this again when the channels change, so what belongs to one
// editor is kept here, by its post's id. `text` is what was pasted into the
// empty post, tabs, tables and all, which the editor's own copy loses; it
// counts only while the post is still as the paste left it.
let pasted = { id: '', text: '', content: '' };
let dismissed = '';

// A new post with one text for every channel and no pictures: anything more
// would be lost on the way.
const onlyText = ({ dummy, isCreateSet, internal, global }: ReturnType<typeof useLaunchStore.getState>) =>
  !dummy && !isCreateSet && !internal.length && global.length === 1 && !global[0].media?.length ? global[0] : null;

const textNow = () => {
  const post = onlyText(useLaunchStore.getState());
  if (!post) return '';
  return pasted.id === post.id && pasted.content === post.content ? pasted.text : plain(post.content);
};

// On phones it sits on the toolbar, which is just above the keyboard.
const useKeyboard = () => {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setHeight(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return height;
};

const Offer: FC<{ posts: number; onDismiss: () => void }> = ({ posts, onDismiss }) => {
  const t = useT();
  const path = usePathname();
  const router = useRouter();
  const modal = useModals();
  const keyboard = useKeyboard();
  const { data } = useManyPosts();
  const saving = useManyPostsStore((s) => s.busy || s.step === 'saving');
  const [going, setGoing] = useState(false);
  // The editor closes once the page is there: closed sooner, its own step back
  // in the browser's history (editor/leave.guard.ts) would undo the way there.
  useEffect(() => {
    if (going && path === PAGE) modal.closeAll();
  }, [going, path]);

  if (!data?.on || saving || !data.channels.some((c) => !c.why)) return null;
  const go = () => {
    const { global, selectedIntegrations, date, tags, repeater } = useLaunchStore.getState();
    takeFromEditor(data.organizationId, textNow(), {
      content: global[0].content,
      channels: selectedIntegrations.map(({ integration, settings, ref }) => ({
        id: integration.id,
        settings: ref?.current?.getValues?.().settings ?? settings,
      })),
      date,
      tags,
      repeater,
    });
    setGoing(true);
    if (path !== PAGE) router.push(PAGE);
  };
  return (
    <div
      role="status"
      data-testid="many-posts-offer"
      style={{ '--keyboard': `${keyboard}px` } as object}
      className="sticky bottom-0 z-[100] flex items-center gap-[12px] rounded-b-[12px] border-t border-newBorder bg-newBgColorInner px-[16px] py-[8px] text-[14px] leading-[1.45] mobile:fixed mobile:inset-x-0 mobile:bottom-[calc(64px+var(--keyboard))] mobile:z-[439] mobile:rounded-none"
    >
      <p className="flex-1">
        This looks like {posts} posts.{' '}
        <button type="button" className={clsx('rounded-[4px] py-[6px] font-[600] underline underline-offset-4', focusRing)} disabled={going} onClick={go}>
          Add them all at once
        </button>
      </p>
      <button
        type="button"
        aria-label={t('close', 'Close')}
        className={clsx('flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[8px] mobile:h-[44px] mobile:w-[44px]', focusRing)}
        onClick={onDismiss}
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none">
          <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
};

export const ManyPostsOffer: FC = () => {
  const id = useLaunchStore((state) => onlyText(state)?.id || '');
  const content = useLaunchStore((state) => onlyText(state)?.content || '');
  const [posts, setPosts] = useState(0);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const post = onlyText(useLaunchStore.getState());
      const text = event.clipboardData?.getData('text/plain');
      if (!post || !text || plain(post.content) || !(event.target as Element)?.closest?.('.ProseMirror')) return;
      // once the editor has taken it in
      setTimeout(() => {
        pasted = { id: post.id, text, content: onlyText(useLaunchStore.getState())?.content || '' };
      });
    };
    document.addEventListener('paste', onPaste, true);
    return () => document.removeEventListener('paste', onPaste, true);
  }, []);

  useEffect(() => {
    // the browser extension draws the editor in a window of its own
    if (content.length < LEAST || dismissed === id || window.location.pathname.startsWith('/modal/')) {
      setPosts(0);
      return;
    }
    let gone = false;
    const timer = setTimeout(async () => {
      // most posts are written without ever needing the reader
      const reader = await import('@gitroom/frontend/ours/many-posts/many.posts.several').catch((): null => null);
      if (!gone) setPosts(reader ? reader.severalIn(textNow()) : 0);
    }, 400);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [id, content]);

  if (!posts) return null;
  return (
    <Offer
      posts={posts}
      onDismiss={() => {
        dismissed = id;
        setPosts(0);
      }}
    />
  );
};
