// OURS (2026-12-21): channels that share a name are told apart (QA R08-003).
// The rule lives in @gitroom/helpers/ours/channel.label, shared with the
// server's weekly approval so every screen labels a channel the same way.
import { useCallback, useMemo } from 'react';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import {
  channelLabel,
  NamedChannel,
} from '@gitroom/helpers/ours/channel.label';

export {
  channelLabel,
  channelLabels,
  labelText,
  nameApart,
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

// A Day view slot hands its cards only the channels posting at that minute. The
// editor they open needs every channel of the post, so the rest are added.
export const useEveryChannel = <T extends { id: string }>(channels: T[]): T[] => {
  const { data } = useIntegrationList();
  return useMemo(() => {
    const rest = Array.isArray(data) ? data.filter(({ id }: T) => !channels.some((channel) => channel.id === id)) : [];
    return rest.length ? [...channels, ...rest] : channels;
  }, [channels, data]);
};

// A channel with its label as its name, for a screen that shows and announces
// channel.name (a Calendar card and its actions: QA R09-001). Only the name
// changes; the id and everything else stay as they are.
export const withChannelLabel = <T extends NamedChannel>(
  channels: readonly NamedChannel[] | undefined,
  channel: T | undefined
): T | undefined =>
  channel && { ...channel, name: channelLabel(channels, channel) };

// The channel a Calendar card shows, labelled over the whole channel list:
// a Day view slot hands its cards only the channels posting in that slot, so
// labelling over those alone would drop a "(2)" or reuse another channel's
// label (review of QA R09-001 and R09-004).
export const useLabelledChannel = <T extends NamedChannel>(
  channels: readonly T[],
  id: string | undefined
): T | undefined => {
  const label = useChannelLabel(channels);
  const channel = channels.find((c) => c.id === id);
  return channel && { ...channel, name: label(channel) };
};
