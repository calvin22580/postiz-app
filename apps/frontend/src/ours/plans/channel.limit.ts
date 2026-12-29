'use client';
// OURS: PlanService.assertCanAddChannel tags a plan refusal (403) or
// temporary verification failure (503) with planLimit: 'channels'.
// Upstream's connect buttons only expect a connection link or a 402, so
// without this they followed an empty link to /undefined. Called with one
// line from upstream's afterRequest (layout.context.tsx), like its own 402.
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';

type Inform = (options: {
  title: string; description: string; onlyApprove: true; approveLabel: string;
}) => Promise<boolean>;

// Stop the connection button before it follows a missing link or shows success.
export const showChannelLimit = async (response: Response, inform?: Inform) => {
  // a connection link's visitor may not be the owner and can't change the
  // plan: that page shows its own failure (connect.link.tsx)
  if (response.status !== 403 && response.status !== 503) return false;
  const path = response.url.split('?')[0];
  if (path.includes('/integrations/public/')) return false;
  // The callback and page chooser show the refusal themselves. Opened from the
  // platform's reply they have no dialogs, so asking there would wait for ever.
  // Its Try again asks for a new sign-in from there, and shows a refusal too.
  if (/\/integrations\/(social-connect|provider)\//.test(path) || window.location.pathname.startsWith('/integrations/social/')) return false;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (response.status === 503) {
    if (body?.planLimit !== 'channels' || !inform) return false;
    void inform({
      title: 'Can’t connect this channel yet',
      description: 'We couldn’t check your scheduling access. Please try again later. You don’t need to pay again.',
      onlyApprove: true, approveLabel: 'OK',
    });
    return true;
  }
  if (body?.channelUnavailable === true) {
    void inform?.({
      title: 'Channel unavailable',
      description: 'This channel is unavailable for this workspace. Choose a different channel.',
      onlyApprove: true, approveLabel: 'OK',
    });
    return true;
  }
  const { message, planLimit } = body ?? {};
  if (planLimit === 'calendar-retry' && typeof message === 'string' && message) {
    // Let the calendar refresh even if the owner dismisses the dialog
    // without choosing a button.
    void deleteDialog(message, 'View plan', 'This post wasn’t rescheduled', 'Close', false)
      .then((goToPlan) => {
        if (goToPlan) window.location.href = '/plan';
      });
    return false;
  }
  if (planLimit !== 'channels' || !message) {
    return false;
  }
  // the same title with no channels yet and at the plan's limit
  if (await deleteDialog(message, 'Go to Plan and usage', 'Can’t connect this channel', 'Not now')) {
    window.location.href = '/plan';
  }
  return true;
};
