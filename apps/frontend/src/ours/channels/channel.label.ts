// OURS (2026-12-21): channels that share a name are told apart (QA R08-003).
// The rule lives in @gitroom/helpers/ours/channel.label, shared with the
// server's weekly approval so every screen labels a channel the same way.
import { useCallback } from 'react';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import {
  channelLabel,
  NamedChannel,
} from '@gitroom/helpers/ours/channel.label';

export {
  channelLabel,
  channelLabels,
  labelText,
} from '@gitroom/helpers/ours/channel.label';
export type { NamedChannel } from '@gitroom/helpers/ours/channel.label';

// For screens handed only some of the channels (the post editor opened from
// a Day view slot gets that slot's channels): labels over the whole channel
// list, as the Calendar's are, falling back to the channels at hand until the
// list has loaded.
export const useChannelLabel = (fallback: readonly NamedChannel[] = []) => {
  const { data } = useIntegrationList();
  const channels: readonly NamedChannel[] =
    Array.isArray(data) && data.length ? data : fallback;
  return useCallback(
    (channel: NamedChannel) => channelLabel(channels, channel),
    [channels]
  );
};
