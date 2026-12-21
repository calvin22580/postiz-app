// OURS (2026-12-21): two connected channels can share a name (one renamed
// like the other, or two accounts called the same), and then the Calendar's
// channel actions, the composer's channel picker and the weekly approval
// showed and announced them identically (QA R08-003). Where names clash, each
// channel gets a short suffix: its account handle when every channel with that
// name has a different one, otherwise a number. Numbers follow the channels'
// ids, not the order of a list, so a channel keeps its number wherever it is
// listed. A name no other channel shares is shown as it is. Only the label
// changes: choices and routing stay by id.

export interface NamedChannel {
  id: string;
  name: string;
  // the account's handle on its platform (the channel list's `display`)
  display?: string | null;
}

const sameName = (name: string) => (name || '').trim().toLocaleLowerCase();

export const channelLabels = (channels: readonly NamedChannel[] = []) => {
  const byName = new Map<string, NamedChannel[]>();
  const seen = new Set<string>();
  for (const channel of channels) {
    if (!channel?.id || seen.has(channel.id)) continue;
    seen.add(channel.id);
    const key = sameName(channel.name);
    byName.set(key, [...(byName.get(key) || []), channel]);
  }

  const labels = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length === 1) {
      labels.set(group[0].id, group[0].name);
      continue;
    }
    const handles = group.map((channel) => (channel.display || '').trim());
    const distinct =
      handles.every(Boolean) &&
      new Set(handles.map((handle) => handle.toLocaleLowerCase())).size ===
        group.length;
    if (distinct) {
      group.forEach((channel, i) =>
        labels.set(channel.id, `${channel.name} (${handles[i]})`)
      );
      continue;
    }
    [...group]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .forEach((channel, i) =>
        labels.set(channel.id, i ? `${channel.name} (${i + 1})` : channel.name)
      );
  }
  return labels;
};

// one channel's label among the channels it is listed with
export const channelLabel = (
  channels: readonly NamedChannel[] | undefined,
  channel: NamedChannel
) => channelLabels(channels).get(channel.id) ?? channel.name;
