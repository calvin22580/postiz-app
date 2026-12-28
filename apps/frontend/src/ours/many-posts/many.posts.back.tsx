'use client';
// OURS: the way back to the post whose text went to "Add many posts"
// (many.posts.offer.tsx): the editor opens again as it was left.
import { FC, useState } from 'react';
import clsx from 'clsx';
import { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { fromUtc, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { useAskToLeave } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { FromEditor, setManyPosts, useManyPostsStore } from '@gitroom/frontend/ours/many-posts/many.posts.store';

const Back: FC<{ post: FromEditor }> = ({ post }) => {
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const { mutate } = useSWRConfig();
  const { data: integrations } = useIntegrationList();
  const [busy, setBusy] = useState(false);
  // it is kept only while the app is open
  useAskToLeave(true);

  const open = async () => {
    if (busy) return;
    setBusy(true);
    // fetched only now: the page this shows on doesn't need the editor
    const editor = await import('@gitroom/frontend/components/new-launch/add.edit.modal').catch((): null => null);
    let { date } = post;
    // its time has gone by, and scheduling a new post for then sends it at once
    if (!date.isAfter(newDayjs())) {
      const slot = await fetch('/posts/find-slot').then((res) => (res.ok ? res.json() : null)).catch((): null => null);
      date = slot?.date && fromUtc(slot.date);
    }
    setBusy(false);
    if (!editor || !date || !integrations?.length) {
      toaster.show('We couldn’t open the editor. Please try again.', 'warning');
      return;
    }
    const { AddEditModal } = editor;
    // the editor starts without these; they are put in before it is drawn
    const stop = useLaunchStore.subscribe(({ global }) => {
      if (!global.length) return;
      stop();
      useLaunchStore.setState({ tags: post.tags, repeater: post.repeater });
    });
    const value = [{ content: post.content, media: [] as object[] }];
    // its words are in the editor again, not here too
    setManyPosts((s) => ({ post: null, pasted: s.pasted === post.text ? '' : s.pasted }));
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
          set={{ posts: post.channels.length ? post.channels.map(({ id, settings }) => ({ integration: { id }, settings, value })) : [{ value }] }}
          reopenModal={open}
          // whatever the page underneath shows is read again
          mutate={() => void mutate(() => true)}
          date={date}
        />
      ),
      size: '80%',
      title: '',
    });
  };

  return (
    <button type="button" className={clsx('rounded-[4px] underline underline-offset-4 disabled:opacity-60', focusRing)} disabled={busy} onClick={open} data-testid="many-posts-back-to-post">
      Back to your post
    </button>
  );
};

export const BackToPost: FC = () => {
  const user = useUser();
  const post = useManyPostsStore((s) => (s.orgId === user?.orgId ? s.post : null));
  return post ? <Back post={post} /> : null;
};
