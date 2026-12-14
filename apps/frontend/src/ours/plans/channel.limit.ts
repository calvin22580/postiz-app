'use client';
// OURS: when connecting a channel isn't allowed (over the channel limit, or the
// plan has ended), the backend answers 403 with planLimit: 'channels'
// (PlanService.assertCanAddChannel).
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
  if (response.status !== 403) return false;
  const path = response.url.split('?')[0];
  if (path.includes('/integrations/public/')) return false;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (body?.channelUnavailable === true) {
    // The callback and page chooser show their own error and need the response.
    if (/\/integrations\/(social-connect|provider)\//.test(path)) return false;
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
  if (await deleteDialog(message, 'Go to Plan and usage', 'Can’t connect another channel', 'Not now')) {
    window.location.href = '/plan';
  }
  return true;
};
