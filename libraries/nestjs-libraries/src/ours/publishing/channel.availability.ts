// OURS (2026-12-22): a post is never scheduled on a channel that was disabled
// or removed after an editor, the public API or an assistant chose it (QA
// R12-003). Upstream's channel pickers leave such channels out, and its
// workflow fails a queued post on a disabled channel when it is due, so a
// schedule accepted here would only fail later. Drafts on a disabled channel
// are still saved, and so are updates, which keep each post's state: neither
// sends anything on its own, and the owner can still edit them before turning
// the channel back on. Called first thing in upstream's PostsService.createPost
// (one marked line), which every way of creating a post goes through.
import { BadRequestException } from '@nestjs/common';

type Channel = { name?: string | null; disabled?: boolean | null; deletedAt?: Date | null } | null | undefined;
type Request = { type?: string; posts?: { integration?: { id?: string } }[] };

// the save types that queue a post to go out
const SENDING = ['schedule', 'now'];

export const channelDisabledMessage = (name?: string | null) =>
  `${name ? `“${name}”` : 'This channel'} is disabled, so this post wasn’t saved. ` +
  'Enable the channel in Calendar, or remove it from this post, then try again.';

export const CHANNEL_REMOVED_MESSAGE =
  'One of the channels on this post has been removed, so the post wasn’t saved. Remove it from this post, then try again.';

// Refused before anything is written, so the calendar editor keeps the
// owner's text and may offer the save again at once (calendar.save.ts).
const refusal = (message: string) => new BadRequestException({ statusCode: 400, message, calendarRefused: true });

export async function assertChannelsAvailable(body: Request, find: (id: string) => Promise<Channel>) {
  const ids = [...new Set((body.posts || []).map((post) => post.integration?.id || ''))];
  for (const id of ids) {
    // the lookup is scoped to the organisation: another's channel is not found
    const channel = id ? await find(id) : null;
    if (!channel || channel.deletedAt) throw refusal(CHANNEL_REMOVED_MESSAGE);
    if (channel.disabled && SENDING.includes(body.type || 'schedule')) throw refusal(channelDisabledMessage(channel.name));
  }
}
