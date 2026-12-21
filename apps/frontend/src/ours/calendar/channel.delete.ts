// OURS (2026-12-21): the confirmation for deleting a channel (channel menu,
// components/launches/menu/menu.tsx). DELETE /integrations soft-deletes every
// post of the channel that isn't already deleted, whatever its state, before
// the channel itself, and reconnecting the channel doesn't restore them.
// Nothing is removed from the platform.
type Translate = (key: string, fallback: string) => string;

export const deleteChannelWarning = (t: Translate) =>
  t(
    'ours_delete_channel_warning',
    'Deleting this channel also removes all of its posts from your calendar: scheduled posts, drafts and the record of posts already published. Scheduled posts and drafts won’t be published. Posts already published stay on the platform. Reconnecting the channel won’t bring any of them back.'
  );
