// OURS (2026-12-21): the confirmation for deleting a channel (channel menu,
// components/launches/menu/menu.tsx). DELETE /integrations soft-deletes every
// post of the channel that isn't already deleted, whatever its state, before
// the channel itself, and reconnecting the channel doesn't restore them.
// Nothing is removed from the platform.
//
// OURS (2026-12-27): says the page, account, site or server itself isn't touched: owners
// feared that Delete would delete their Facebook Page.
//
// OURS (2026-12-22): the Delete and Disable confirmations name the channel by
// its label (the one its three dots and the channel picker show), so two
// channels called the same are told apart while the page behind is blurred
// (QA R10-001). A channel that can't be found keeps the unnamed wording.
type Translate = (
  key: string,
  fallback: string,
  options?: Record<string, unknown>
) => string;

// names are shown as typed, not HTML-escaped: React escapes them itself
const plain = { interpolation: { escapeValue: false } };

export const deleteChannelWarning = (t: Translate, name?: string) =>
  name
    ? t(
        'ours_delete_named_channel_warning',
        'Deleting {{name}} also removes all of its posts from your calendar: scheduled posts, drafts and the record of posts already published. Scheduled posts and drafts won’t be published. Your page, account, site or server itself isn’t touched, and posts already published stay there. Reconnecting the channel won’t bring any of them back.',
        { name, ...plain }
      )
    : t(
        'ours_delete_channel_warning',
        'Deleting this channel also removes all of its posts from your calendar: scheduled posts, drafts and the record of posts already published. Scheduled posts and drafts won’t be published. Your page, account, site or server itself isn’t touched, and posts already published stay there. Reconnecting the channel won’t bring any of them back.'
      );

export const disableChannelQuestion = (t: Translate, name?: string) =>
  name
    ? t(
        'are_you_sure_disable_named_channel',
        'Are you sure you want to disable {{name}}?',
        { name, ...plain }
      )
    : t(
        'are_you_sure_disable_channel',
        'Are you sure you want to disable this channel?'
      );
