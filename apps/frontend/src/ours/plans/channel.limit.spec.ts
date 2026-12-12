// OURS: when a retry is refused after expiry, tell the owner and allow
// the calendar to refresh the date it changed optimistically.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { showChannelLimit } from './channel.limit';

vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));

const message = 'Your free trial ended on 12/12/2026.';
const refusal = (planLimit: string) => new Response(JSON.stringify({ message, planLimit }), { status: 403 });

describe('Calendar and channel plan messages', () => {
  beforeEach(() => {
    vi.mocked(deleteDialog).mockReset().mockResolvedValue(false);
  });

  it('explains a failed reschedule and passes the response back so the old date returns', async () => {
    const response = refusal('calendar-retry');
    expect(await showChannelLimit(response)).toBe(false);
    expect(deleteDialog).toHaveBeenCalledWith(
      message, 'Go to Plan and usage', 'This post wasn’t rescheduled', 'Back to calendar', false
    );
    expect(await response.json()).toMatchObject({ message });
  });

  it('allows the date to refresh while the dialog is still open', async () => {
    vi.mocked(deleteDialog).mockReturnValueOnce(new Promise<boolean>(() => {}));
    expect(await showChannelLimit(refusal('calendar-retry'))).toBe(false);
    expect(deleteDialog).toHaveBeenCalledOnce();
  });

  it('links to the plan only when the owner asks', async () => {
    const location = { href: '/launches' };
    vi.stubGlobal('window', { location });
    try {
      vi.mocked(deleteDialog).mockResolvedValueOnce(true);
      expect(await showChannelLimit(refusal('calendar-retry'))).toBe(false);
      expect(location.href).toBe('/plan');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('still intercepts a refused channel connection to prevent following a missing link', async () => {
    expect(await showChannelLimit(refusal('channels'))).toBe(true);
    expect(deleteDialog).toHaveBeenCalledOnce();
  });

  it('leaves ordinary editor errors and successful requests alone', async () => {
    expect(await showChannelLimit(new Response(JSON.stringify({ message }), { status: 403 }))).toBe(false);
    expect(await showChannelLimit(new Response('ok'))).toBe(false);
    expect(deleteDialog).not.toHaveBeenCalled();
  });
});
