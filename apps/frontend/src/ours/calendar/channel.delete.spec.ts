// OURS (2026-12-21): the channel deletion confirmation says what goes with it.
import { describe, expect, it, vi } from 'vitest';
import { deleteChannelWarning } from './channel.delete';

describe('deleteChannelWarning', () => {
  it('names every kind of post the deletion removes, and what stays', () => {
    const t = vi.fn((_key: string, fallback: string) => fallback);
    const message = deleteChannelWarning(t);
    expect(t).toHaveBeenCalledWith('ours_delete_channel_warning', message);
    expect(message).toMatch(/scheduled posts, drafts and the record of posts already published/);
    expect(message).toMatch(/won’t be published/);
    expect(message).toMatch(/stay on the platform/);
    expect(message).toMatch(/Reconnecting the channel won’t bring any of them back/);
  });

  it('uses a translation when there is one', () => {
    expect(deleteChannelWarning(() => 'Traduction')).toBe('Traduction');
  });
});
