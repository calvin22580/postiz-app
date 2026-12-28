// OURS (2026-12-17): DELETE can lose to dispatch or lose its reply after commit.
import { platformName } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { holdCards, holdUntilReloaded } from './calendar.hold';
import { channelLabel, NamedChannel } from '@gitroom/helpers/ours/channel.label';
import { isSandboxChannel } from '@gitroom/frontend/ours/sandbox/sandbox.markers';
type Target = { group?: string; id?: string };
type Request = (path: string, options: RequestInit) => Promise<Response>;
type Translate = (key: string, fallback: string, options?: Record<string, unknown>) => string;
type Outcome = 'deleted' | 'changed' | 'sending' | 'unknown';

async function remove(fetch: Request, { group, id }: Target): Promise<Outcome> {
  if (!group || !id) return 'unknown';
  try {
    const response = await fetch('/posts/' + encodeURIComponent(group), { method: 'DELETE' });
    // OURS (2026-12-22): it is going out at this moment (post.send.ts)
    if (response.status === 400 && (await response.json())?.postSending === true) return 'sending';
    if (response.status !== 200 || response.redirected) return 'unknown';
    const result = await response.json();
    if (result?.id === id && !result.error) return 'deleted';
    // OURS (2026-12-22): every editor save gives the post a new group, so the
    // group this copy showed no longer holds it. Nothing was deleted.
    const changed = result?.id === undefined ? result?.error === true : typeof result.id === 'string' && result.id !== id && !result.error;
    return changed ? 'changed' : 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function deleteCalendarPosts(
  fetch: Request, targets: Target[], warn: (message: string) => void, refresh: () => void,
  t: Translate = (_key, fallback) => fallback
) {
  // The dashboard can consume a response without settling the fetch promise.
  // Stop waiting, never retry a possibly committed request.
  // OURS (2026-12-22): the cards are held until then, and then until the
  // calendar has reloaded, so a card the server has just deleted can't be
  // moved, opened or deleted again meanwhile (QA R14-003).
  const ids = targets.map(target => target.id);
  let timer: ReturnType<typeof setTimeout>;
  const outcomes = await holdCards(ids, 'deleting', () => Promise.race([
    Promise.all(targets.map(target => remove(fetch, target))),
    new Promise<Outcome[]>(resolve => { timer = setTimeout(() => resolve(['unknown']), 15000); }),
  ]).finally(() => {
    clearTimeout(timer);
    holdUntilReloaded(ids, 'deleting');
  }));
  const confirmed = outcomes.length > 0 && outcomes.every(outcome => outcome === 'deleted');
  // OURS (2026-12-22): say what happened, in the owner's words (QA R12-006).
  if (!confirmed) {
    warn(outcomes.includes('unknown')
      ? t('ours_delete_unconfirmed', 'We couldn’t confirm the deletion, so the post may still go out. Check it in Calendar before deleting it again.')
      : outcomes.includes('sending') && outcomes.includes('deleted')
        ? t('ours_delete_partly_sending', 'Some channels were deleted, but at least one is being sent right now, so it wasn’t deleted. Check it in Calendar in a few minutes.')
      : outcomes.includes('sending')
        ? t('ours_delete_sending', 'This post is being sent right now, so it wasn’t deleted. Check it in Calendar in a few minutes.')
      : outcomes.includes('deleted')
        ? t('ours_delete_partly_changed', 'Some channels were deleted, but at least one changed after you opened it, so it wasn’t deleted and may still be scheduled. Check it in Calendar before deleting it again.')
        : t('ours_delete_changed', 'This post changed after you opened it, so it wasn’t deleted and may still be scheduled. Check it in Calendar before deleting it again.'));
  }
  refresh();
  return confirmed;
}

// OURS (2026-12-22): a repeating post is one stored post with an interval, and
// the calendar shows its occurrences. Delete Post on any occurrence deletes
// that post, so the whole series goes (QA R11-002). Upstream's question only
// asked about "this post"; for a repeating one it now says plainly that the
// whole repeating post goes. Empty for a post that doesn't repeat.
export function repeatingDeleteWarning(t: Translate, intervalInDays?: number | boolean | null) {
  if (!intervalInDays) return '';
  return ' ' + t(
    'ours_delete_repeating_post_note',
    'This is a repeating post. Deleting it deletes the whole repeating post, with every occurrence, past and future, not just this one.'
  );
}

// OURS (2026-12-27): the calendar's Delete Post asked about "this post" without
// saying which, and cards sit close together on a phone. Names the platform (a
// business's channels often share a name) and the channel, says a published
// post stays live, and keeps the repeating post's warning.
export function deletePostNote(
  t: Translate,
  post: { state?: string; intervalInDays?: number | null; integration?: { id: string; providerIdentifier?: string } | null },
  integrations: readonly NamedChannel[]
) {
  const channel = integrations.find(({ id }) => id === post.integration?.id);
  return (
    (channel
      ? ' ' +
        t('ours_delete_post_channel', 'It’s the {{platform}} one, for {{name}}.', {
          platform: platformName(channel.identifier),
          name: channelLabel(integrations, channel),
          // shown as typed, not HTML-escaped: React escapes it itself
          interpolation: { escapeValue: false },
        })
      : '') +
    repeatingDeleteWarning(t, post.intervalInDays) +
    // a Sandbox post was never live, also once its channel has gone
    (post.state !== 'PUBLISHED' || isSandboxChannel(post.integration?.providerIdentifier ?? channel?.identifier)
      ? ''
      : ' ' +
        (post.intervalInDays
          ? t('ours_delete_repeating_published_note', 'Anything already published stays live.')
          : t('delete_this_published_post_note', 'It is removed from Postiz only and stays live where it was published.')))
  );
}
