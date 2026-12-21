// OURS (2026-12-21): channels that share a name are told apart (QA R08-003).
import { describe, expect, it } from 'vitest';
import { channelLabel, channelLabels } from './channel.label';

describe('channelLabels', () => {
  it('leaves a name no other channel shares as it is', () => {
    const labels = channelLabels([
      { id: 'a', name: 'Spindle', display: 'sandbox' },
      { id: 'b', name: 'Fog Blue', display: 'sandbox' },
    ]);
    expect([...labels.values()]).toEqual(['Spindle', 'Fog Blue']);
  });

  it('numbers channels of the same name by id, whatever the list order', () => {
    const one = { id: 'b-2', name: 'Fog Blue', display: 'sandbox' };
    const two = { id: 'a-1', name: 'fog blue ', display: 'sandbox' };
    const three = { id: 'c-3', name: 'Fog Blue', display: null };
    const labels = channelLabels([one, two, three]);
    expect(labels.get('a-1')).toBe('fog blue ');
    expect(labels.get('b-2')).toBe('Fog Blue (2)');
    expect(labels.get('c-3')).toBe('Fog Blue (3)');
    expect(channelLabels([three, one]).get('b-2')).toBe('Fog Blue');
    expect(channelLabel([three, two, one], one)).toBe('Fog Blue (2)');
  });

  it('uses the account handles when every channel of that name has a different one', () => {
    const labels = channelLabels([
      { id: '1', name: 'Harbour Lane', display: 'harbourlane' },
      { id: '2', name: 'Harbour Lane', display: 'HarbourLaneCafe' },
    ]);
    expect(labels.get('1')).toBe('Harbour Lane (harbourlane)');
    expect(labels.get('2')).toBe('Harbour Lane (HarbourLaneCafe)');
    // handles that match, ignoring case, fall back to numbers
    expect(
      [...channelLabels([
        { id: '1', name: 'Harbour Lane', display: 'harbour' },
        { id: '2', name: 'Harbour Lane', display: 'Harbour' },
      ]).values()]
    ).toEqual(['Harbour Lane', 'Harbour Lane (2)']);
  });

  it('falls back to the name for a channel outside the list or with no list', () => {
    expect(channelLabel(undefined, { id: 'x', name: 'Kiln' })).toBe('Kiln');
    expect(channelLabel([{ id: 'y', name: 'Kiln' }], { id: 'x', name: 'Kiln' })).toBe('Kiln');
  });
});
