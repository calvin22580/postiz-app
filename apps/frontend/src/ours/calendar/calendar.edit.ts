// OURS (2026-12-15): the ordinary editor may split one save by channel
// status. Carry the original check only on that channel's final request.
type LoadedChannel = { integration: string; posts: { id: string }[]; calendarCheck?: string };
type ChannelEdit = { integration: { id: string }; value: { id?: string }[] };

export function calendarEdit<T extends ChannelEdit>(posts: T[], loaded: LoadedChannel[]) {
  return posts.map(post => {
    const group = loaded.find(item => item.integration === post.integration.id);
    if (!group?.calendarCheck) return post;

    // Replacing the editor text can regenerate its local IDs. Still edit
    // the opened root, never create a replacement and sweep the original.
    const [root, ...replies] = post.value;
    return {
      ...post,
      calendarCheck: group.calendarCheck,
      value: [{ ...root, id: group.posts[0].id }, ...replies],
    };
  });
}
