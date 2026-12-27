// OURS (2026-12-27): a business with one channel ready to post has nothing to
// choose, so a new post opens with that channel picked. With more than one the
// owner chooses, and a set brings its own channels.
type Channel = { id: string; disabled?: boolean; refreshNeeded?: boolean; inBetweenSteps?: boolean };

export const onlyChannel = (channels: Channel[], set?: unknown): { selectedChannels?: string[] } => {
  const ready = channels.filter((c) => !c.disabled && !c.refreshNeeded && !c.inBetweenSteps);
  return !set && channels.length === 1 && ready.length === 1 ? { selectedChannels: [ready[0].id] } : {};
};
