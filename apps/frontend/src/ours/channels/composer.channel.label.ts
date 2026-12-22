// OURS (2026-12-21): the post editor's channel labels (its channel versions,
// preview and save warnings: QA R09-001), over the whole channel list as the
// Calendar's are, falling back to the channels the editor was given. Kept
// apart from channel.label.ts, which the Calendar uses without the editor.
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';

export const useComposerChannelLabel = () =>
  useChannelLabel(useLaunchStore((state) => state.integrations));
