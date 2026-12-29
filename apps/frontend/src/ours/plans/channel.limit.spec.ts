// @vitest-environment jsdom
// OURS: when a retry is refused after expiry, tell the owner and allow
// the calendar to finish refreshing its saved dates.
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
      message, 'View plan', 'This post wasn’t rescheduled', 'Close', false
    );
    expect(await response.json()).toMatchObject({ message });
  });

  it('allows the date to refresh while the dialog is still open', async () => {
    vi.mocked(deleteDialog).mockReturnValueOnce(new Promise<boolean>(() => {}));
    expect(await showChannelLimit(refusal('calendar-retry'))).toBe(false);
    expect(deleteDialog).toHaveBeenCalledOnce();
  });

  it('links to the plan only when the owner asks', async () => {
    const location = { href: '/launches', pathname: '/launches' };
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
    // true of a first channel as well as one too many
    expect(vi.mocked(deleteDialog).mock.calls[0][2]).toBe('Can’t connect this channel');
  });

  // that page has no dialogs, so its Save button turned for ever
  it.each([403, 503])('leaves the page chooser to show a refusal itself (%s)', async (status) => {
    const inform = vi.fn().mockResolvedValue(true);
    const response = Object.defineProperty(
      new Response(JSON.stringify({ message, planLimit: 'channels' }), { status }),
      'url', { value: 'https://example.invalid/api/integrations/provider/x/connect' }
    );
    expect(await showChannelLimit(response, inform)).toBe(false);
    expect(await response.json()).toMatchObject({ message });
    expect(deleteDialog).not.toHaveBeenCalled();
    expect(inform).not.toHaveBeenCalled();
  });

  it('explains a channel outage without suggesting a purchase or hiding unrelated errors', async () => {
    const inform = vi.fn().mockResolvedValue(true);
    const outage = (planLimit?: string) => new Response(JSON.stringify({ planLimit }), { status: 503 });
    expect(await showChannelLimit(outage(), inform)).toBe(false);
    expect(await showChannelLimit(outage('channels'), inform)).toBe(true);
    expect(inform).toHaveBeenCalledOnce();
    expect(inform).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringMatching(/try again later/i), onlyApprove: true,
    }));
    expect(deleteDialog).not.toHaveBeenCalled();
  });

  function unavailable(path: string) {
    const response = new Response(JSON.stringify({ err: true, channelUnavailable: true }), { status: 403 });
    return Object.defineProperty(response, 'url', { value: 'https://example.invalid/api/integrations/' + path });
  }

  it.each(['social/x?refresh=old', 'social/sandbox', 'enable', 'telegram/links'])(
    'stops a stale channel action (%s) without a link or an upgrade prompt', async path => {
      const open = vi.fn().mockResolvedValue(true);
      expect(await showChannelLimit(unavailable(path), open)).toBe(true);
      expect(open).toHaveBeenCalledWith({
        title: 'Channel unavailable', onlyApprove: true, approveLabel: 'OK',
        description: 'This channel is unavailable for this workspace. Choose a different channel.',
      });
      expect(deleteDialog).not.toHaveBeenCalled();
    }
  );

  it.each(['public/connect/link', 'social-connect/x', 'provider/test/connect'])(
    'leaves the connection page to explain a refusal (%s)', async path => {
      const open = vi.fn();
      const response = unavailable(path);
      expect(await showChannelLimit(response, open)).toBe(false);
      expect(await response.json()).toMatchObject({ err: true });
      expect(open).not.toHaveBeenCalled();
    }
  );

  it('leaves a new try from the platform’s reply to that page too', async () => {
    window.history.replaceState({}, '', '/integrations/social/facebook');
    expect(await showChannelLimit(refusal('channels'))).toBe(false);
    window.history.replaceState({}, '', '/launches');
    expect(deleteDialog).not.toHaveBeenCalled();
  });

  it('leaves ordinary editor errors and successful requests alone', async () => {
    expect(await showChannelLimit(new Response(JSON.stringify({ message }), { status: 403 }))).toBe(false);
    expect(await showChannelLimit(new Response('ok'))).toBe(false);
    expect(deleteDialog).not.toHaveBeenCalled();
  });
});
