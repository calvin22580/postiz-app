// OURS (2026-12-27): a new post opened with no channel picked, even for an
// owner with only one, and until one was picked the phone's Post button was
// grey and did nothing. The only channel is now picked for them, and the
// button leads to what is missing.
import type { Integrations } from '@gitroom/frontend/components/launches/calendar.context';
import type { AddEditModalProps } from '@gitroom/frontend/components/new-launch/add.edit.modal';

// The channels a new post can go to, as the channel picker lists them: not
// switched off, waiting to be reconnected or still waiting for its Page.
export const readyChannels = (channels: Integrations[]) =>
  channels.filter((channel) => !channel.inBetweenSteps && !channel.disabled && !channel.refreshNeeded);

// The channel to pick for the owner in a new post. Picking a channel twice
// drops it again, so not when the post brings its own: an existing post, a
// set, or channels chosen on the way in. None of those left is a choice too: a
// post written for one shop must not start on another's.
export const onlyChannel = (
  { dummy, addEditSets, set, selectedChannels }: Pick<AddEditModalProps, 'dummy' | 'addEditSets' | 'set' | 'selectedChannels'>,
  existing: string,
  channels: Integrations[]
) => {
  if (existing || dummy || addEditSets || set || selectedChannels) return undefined;
  const ready = readyChannels(channels);
  return ready.length === 1 ? ready[0] : undefined;
};
