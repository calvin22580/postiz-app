// OURS (2026-12-15): the ordinary editor may split one save by channel
// status. Carry the original check only on that channel's final request.
// OURS (2026-12-22): every opened channel also sends the version it loaded,
// so the server refuses a save over a newer one (calendar.version.ts).
type LoadedChannel = { integration: string; posts: { id: string; updatedAt?: Date | string }[]; calendarCheck?: string };
type ChannelEdit = { integration: { id: string }; value: { id?: string }[] };

// The newest change to any post the editor loaded for the channel.
export function loadedVersion(channel: LoadedChannel) {
  const times = channel.posts.map(post => post.updatedAt ? new Date(post.updatedAt).getTime() : NaN);
  if (!times.length || times.some(Number.isNaN)) return undefined;
  return new Date(Math.max(...times)).toISOString();
}

export function calendarEdit<T extends ChannelEdit>(posts: T[], loaded: LoadedChannel[]) {
  return posts.map(post => {
    const group = loaded.find(item => item.integration === post.integration.id);
    const calendarVersion = group && loadedVersion(group);
    const versioned = calendarVersion ? { ...post, calendarVersion } : post;
    if (!group?.calendarCheck) return versioned;

    // Replacing the editor text can regenerate its local IDs. Still edit
    // the opened root, never create a replacement and sweep the original.
    const [root, ...replies] = post.value;
    return {
      ...versioned,
      calendarCheck: group.calendarCheck,
      value: [{ ...root, id: group.posts[0].id }, ...replies],
    };
  });
}
