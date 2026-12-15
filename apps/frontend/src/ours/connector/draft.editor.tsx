'use client';
// OURS (2026-12-15): loaded only after the owner chooses the linked draft.
// Pass existing data and its original group to the calendar's edit path.
// No creation values, slot lookup, URL handoff or automatic reopen.
import { ExistingDataContextProvider } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import type { Integrations } from '@gitroom/frontend/components/launches/calendar.context';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import type { useModals } from '@gitroom/frontend/components/layout/new-modal';
import type { WaitingPost } from './connector.hooks';

type EditorPost = {
  id: string; organizationId: string; group: string; integrationId: string;
  state: string; creationMethod: string; parentPostId: string | null;
  deletedAt: string | null; updatedAt: string; publishDate: string;
  content: string; image: unknown[];
};
type EditorRead = {
  data: { group: string; integration: string; posts: EditorPost[]; siblings: unknown[]; settings: object };
  channel: Integrations;
};

export function openDraft(
  openModal: ReturnType<typeof useModals>['openModal'], id: string, orgId: string,
  draft: WaitingPost, result: EditorRead, refresh: () => void
) {
  const { data, channel } = result;
  const root = data?.posts?.[0];
  const store = useLaunchStore.getState();
  // The shared launch store can still hold a previous edit or repeat rule.
  if (store.selectedIntegrations.length || store.global.length || store.internal.length || store.repeater ||
      !Array.isArray(data?.posts) ||
      !root || !data.settings || !Array.isArray(data.siblings) || data.siblings.length ||
      data.group !== draft.group || data.integration !== draft.channel.id ||
      channel?.id !== data.integration || channel.identifier !== draft.channel.identifier ||
      channel.originalName !== draft.channel.name || channel.disabled !== false ||
      channel.refreshNeeded !== false || channel.inBetweenSteps !== false ||
      root.id !== draft.id || root.updatedAt !== draft.updatedAt || root.publishDate !== draft.publishDate ||
      root.creationMethod !== 'MCP' || root.parentPostId !== null ||
      data.posts.some((p, i) => p.organizationId !== orgId || p.group !== data.group ||
        p.integrationId !== channel.id || p.state !== 'DRAFT' || p.deletedAt !== null ||
        !p.id || typeof p.content !== 'string' || !Array.isArray(p.image) ||
        (i > 0 && p.parentPostId !== data.posts[i - 1].id))) return false;

  openModal({
    id, closeOnClickOutside: false, removeLayout: true, closeOnEscape: false,
    withCloseButton: false, askClose: true, fullScreen: true, size: '80%',
    children: (
      <ExistingDataContextProvider value={data}>
        <div role="dialog" aria-label="Calendar editor" tabIndex={-1}
          ref={node => node?.focus()} className="w-full h-full mobile:h-auto mobile:min-h-[100dvh] mobile:flex mobile:flex-col">
          <AddEditModal
            date={fromUtc(root.publishDate)}
            integrations={[channel]} allIntegrations={[channel]}
            mutate={refresh} reopenModal={refresh}
          />
        </div>
      </ExistingDataContextProvider>
    ),
  });
  return true;
}
