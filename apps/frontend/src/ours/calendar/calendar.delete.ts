// OURS (2026-12-17): DELETE can lose to dispatch or lose its reply after commit.
type Target = { group?: string; id?: string };
type Request = (path: string, options: RequestInit) => Promise<Response>;

async function remove(fetch: Request, { group, id }: Target) {
  if (!group || !id) return false;
  try {
    const response = await fetch('/posts/' + encodeURIComponent(group), { method: 'DELETE' });
    if (response.status !== 200 || response.redirected) return false;
    const result = await response.json();
    return result?.id === id && !result.error;
  } catch {
    return false;
  }
}

export async function deleteCalendarPosts(
  fetch: Request, targets: Target[], warn: (message: string) => void, refresh: () => void
) {
  // The dashboard can consume a response without settling the fetch promise.
  // Stop waiting, never retry a possibly committed request.
  let timer: ReturnType<typeof setTimeout>;
  const confirmed = await Promise.race([
    Promise.all(targets.map(target => remove(fetch, target)))
      .then(results => results.length > 0 && results.every(Boolean)),
    new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 15000); }),
  ]).finally(() => clearTimeout(timer));
  if (!confirmed) warn('Cancellation was not confirmed. Check the Page before posting again.');
  refresh();
  return confirmed;
}

// OURS (2026-12-22): a repeating post is one stored post with an interval, and
// the calendar shows its occurrences. Delete Post on any occurrence deletes
// that post, so the whole series goes (QA R11-002). Upstream's question only
// asked about "this post"; for a repeating one it now says so, and how to keep
// the post but stop it repeating. Empty for a post that doesn't repeat.
type Translate = (key: string, fallback: string) => string;
export function repeatingDeleteWarning(t: Translate, intervalInDays?: number | boolean | null) {
  if (!intervalInDays) return '';
  return ' ' + t(
    'ours_delete_repeating_post_note',
    'This is a repeating post. Deleting it deletes the repeating post and every occurrence, past and future, not just this one. To keep the post but stop it repeating, open it and set Repeat Post to Do Not Repeat instead.'
  );
}
