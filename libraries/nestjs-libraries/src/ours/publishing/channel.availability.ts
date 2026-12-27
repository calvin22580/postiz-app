// OURS (2026-12-22): a post is never scheduled on a channel that was disabled
// or removed after an editor, the public API or an assistant chose it (QA
// R12-003). Upstream's channel pickers leave such channels out, and its
// workflow fails a queued post on a disabled channel when it is due, so a
// schedule accepted here would only fail later. Only what would really be
// sent is refused, channel by channel: a new schedule, or Post now. Drafts and
// updates (which keep each post's state) are still saved, and so is an edit
// of a post already queued on that channel, so the owner can still change it,
// or save its enabled sibling channels, before turning the channel back on.
// Called first thing in upstream's PostsService.createPost (one marked line),
// which every way of creating a post goes through.
import { BadRequestException } from '@nestjs/common';

type Channel =
  | { name?: string | null; customName?: string | null; disabled?: boolean | null; deletedAt?: Date | null }
  | null
  | undefined;
// a stored post, as upstream's getPostById returns it
type Root = { state?: string; integrationId?: string | null; parentPostId?: string | null; deletedAt?: Date | null } | null | undefined;
type Request = { type?: string; posts?: { integration?: { id?: string }; value?: { id?: string }[] }[] };

// as the app names a channel everywhere: a rename wins
export const channelLabel = (channel: Channel) => channel?.customName?.trim() || channel?.name;

export const channelDisabledMessage = (name?: string | null) =>
  `${name ? `“${name}”` : 'This channel'} is disabled, so this post wasn’t saved. ` +
  'Enable the channel in Calendar, or remove it from this post, then try again.';

// Weekly posts: the channel chosen for approval was disabled since (QA R13-002)
export const approvalChannelDisabledMessage = (name?: string | null) =>
  `${name ? `“${name}”` : 'This channel'} is disabled, so this post wasn’t scheduled. ` +
  'Enable it again from the channel’s menu in Calendar (Enable Channel), then try again.';

export const CHANNEL_REMOVED_MESSAGE =
  'One of the channels on this post has been removed, so the post wasn’t saved. Remove it from this post, then try again.';

// A new schedule for a time that has passed (calendar.service.ts, paused.save.ts).
export const PAST_SCHEDULE_MESSAGE =
  'That time has already passed. Choose a later time, or use Post now to publish straight away.';

// Refused before anything is written, so the calendar editor keeps the
// owner's text and may offer the save again at once (calendar.save.ts).
export const refusal = (message: string) => new BadRequestException({ statusCode: 400, message, calendarRefused: true });

// Also thrown by upstream's validatePosts and mapTypeToPost, which run first
// for the calendar, the public API and the assistant tools.
export const channelRemovedRefusal = () => refusal(CHANNEL_REMOVED_MESSAGE);

// One post that would be sent on this channel: a drag to a new date of a
// failed or published post, or a draft put in the queue.
export function assertChannelAvailable(channel: Channel) {
  if (!channel || channel.deletedAt) throw channelRemovedRefusal();
  if (channel.disabled) throw refusal(channelDisabledMessage(channelLabel(channel)));
}

export async function assertChannelsAvailable(
  body: Request,
  find: (id: string) => Promise<Channel>,
  findPost: (id: string) => Promise<Root>
) {
  const type = body.type || 'schedule';
  const channels = new Map<string, Channel>();
  for (const post of body.posts || []) {
    const id = post.integration?.id || '';
    // the lookup is scoped to the organisation: another's channel is not found
    if (!channels.has(id)) channels.set(id, id ? await find(id) : null);
    const channel = channels.get(id);
    if (!channel || channel.deletedAt) throw channelRemovedRefusal();
    if (!channel.disabled || (type !== 'schedule' && type !== 'now')) continue;
    // Saving a post already queued on this channel changes nothing about
    // whether it goes out. Its root (scoped to the organisation) must be the
    // same channel's: a draft, a failed post or a new one would be sent.
    const rootId = post.value?.[0]?.id;
    const root = type === 'schedule' && rootId ? await findPost(rootId) : null;
    const queued = !!root && root.state === 'QUEUE' && !root.deletedAt && !root.parentPostId && root.integrationId === id;
    if (!queued) throw refusal(channelDisabledMessage(channelLabel(channel)));
  }
}
