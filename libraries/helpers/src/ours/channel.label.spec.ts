// OURS (2026-12-21): channels that share a name are told apart (QA R08-003).
import { describe, expect, it } from 'vitest';
import { channelLabel, channelLabels, channelSuffixes, labelText, nameApart, NamedChannel } from './channel.label';

describe('channelLabels', () => {
  it('leaves a name no other channel shares as it is', () => {
    const labels = channelLabels([
      { id: 'a', name: 'Spindle', identifier: 'sandbox', display: 'sandbox' },
      { id: 'b', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' },
    ]);
    expect([...labels.values()]).toEqual(['Spindle', 'Fog Blue']);
  });

  it('numbers channels of the same name and platform by id, whatever the list order', () => {
    const one = { id: 'b-2', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' };
    const two = { id: 'a-1', name: 'fog blue ', identifier: 'sandbox', display: 'sandbox' };
    const three = { id: 'c-3', name: 'Fog Blue ', identifier: 'sandbox', display: null };
    const labels = channelLabels([one, two, three]);
    expect(labels.get('a-1')).toBe('fog blue ');
    expect(labels.get('b-2')).toBe('Fog Blue (2)');
    // a trailing space doesn't end up before the suffix
    expect(labels.get('c-3')).toBe('Fog Blue (3)');
    expect(channelLabel([three, two, one], one)).toBe('Fog Blue (2)');
  });

  it('counts every channel it is given, so a disabled one keeps the others numbered as elsewhere', () => {
    // a disabled channel of the same name with an earlier id comes first
    const disabled = { id: 'a', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' };
    const b = { id: 'b', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' };
    const c = { id: 'c', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' };
    const all = channelSuffixes([disabled, b, c]);
    expect([all.get('b'), all.get('c')]).toEqual(['2', '3']);
  });

  it("doesn't count channels on different platforms as a clash", () => {
    // a business's Facebook Page, Instagram and LinkedIn usually share its
    // name, often with the same handle or none
    const labels = channelLabels([
      { id: '1', name: 'Harbour Lane', identifier: 'facebook', display: '' },
      { id: '2', name: 'Harbour Lane', identifier: 'instagram-standalone', display: 'harbourlane' },
      { id: '3', name: 'Harbour Lane', identifier: 'linkedin-page', display: 'harbourlane' },
      { id: '4', name: 'Harbour Lane', identifier: 'sandbox', display: 'sandbox' },
    ]);
    expect([...labels.values()]).toEqual(['Harbour Lane', 'Harbour Lane', 'Harbour Lane', 'Harbour Lane']);
  });

  it('uses the account handles when every channel of that name has a different one', () => {
    const labels = channelLabels([
      { id: '1', name: 'Harbour Lane', identifier: 'x', display: 'harbourlane' },
      { id: '2', name: 'Harbour Lane', identifier: 'x', display: 'HarbourLaneCafe' },
    ]);
    expect(labels.get('1')).toBe('Harbour Lane (harbourlane)');
    expect(labels.get('2')).toBe('Harbour Lane (HarbourLaneCafe)');
    // handles that match, ignoring case, fall back to numbers
    expect(
      [...channelLabels([
        { id: '1', name: 'Harbour Lane', identifier: 'x', display: 'harbour' },
        { id: '2', name: 'Harbour Lane', identifier: 'x', display: 'Harbour' },
      ]).values()]
    ).toEqual(['Harbour Lane', 'Harbour Lane (2)']);
  });

  it('ignores a handle that is not text', () => {
    expect(
      [...channelLabels([
        { id: '1', name: 'Kiln', identifier: 'x', display: 42 as never },
        { id: '2', name: 'Kiln', identifier: 'x', display: 'kiln' },
      ]).values()]
    ).toEqual(['Kiln', 'Kiln (2)']);
  });

  it('counts variants of one platform as the same platform', () => {
    expect(
      [...channelLabels([
        { id: '1', name: 'Kiln', identifier: 'linkedin' },
        { id: '2', name: 'Kiln', identifier: 'linkedin-page' },
        { id: '3', name: 'Kiln', identifier: 'instagram' },
        { id: '4', name: 'Kiln', identifier: 'instagram-standalone' },
        { id: '5', name: 'Kiln', identifier: 'facebook' },
      ]).values()]
    ).toEqual(['Kiln', 'Kiln (2)', 'Kiln', 'Kiln (2)', 'Kiln']);
  });

  it("never makes a label that is another channel's name on the same platform (R09-004)", () => {
    // a third Sandbox channel the owner named "Fog Blue (2)" keeps that name;
    // the second Fog Blue skips to 3, whatever order the list comes in
    const one = { id: 'a', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' };
    const two = { id: 'b', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' };
    const third = { id: 'c', name: 'Fog Blue (2)', identifier: 'sandbox', display: 'sandbox' };
    for (const list of [[one, two, third], [third, two, one]]) {
      const labels = channelLabels(list);
      expect([labels.get('a'), labels.get('b'), labels.get('c')]).toEqual(['Fog Blue', 'Fog Blue (3)', 'Fog Blue (2)']);
      expect(new Set(labels.values()).size).toBe(3);
    }
    // ignoring case and spaces, as the clash itself does
    expect(channelLabels([one, two, { ...third, name: ' fog blue (2)' }]).get('b')).toBe('Fog Blue (3)');
    // a channel of that name on another platform is told apart by its icon
    expect(channelLabels([one, two, { ...third, identifier: 'x' }]).get('b')).toBe('Fog Blue (2)');
  });

  it('skips every taken number, and two names that both need numbers never meet (R09-004)', () => {
    const labels = channelLabels([
      { id: '1', name: 'Kiln', identifier: 'sandbox' },
      { id: '2', name: 'Kiln', identifier: 'sandbox' },
      { id: '3', name: 'Kiln', identifier: 'sandbox' },
      { id: '4', name: 'Kiln (2)', identifier: 'sandbox' },
      { id: '5', name: 'Kiln (3)', identifier: 'sandbox' },
      { id: '6', name: 'Kiln (2)', identifier: 'sandbox' },
    ]);
    expect([...labels.values()]).toEqual(['Kiln', 'Kiln (4)', 'Kiln (5)', 'Kiln (2)', 'Kiln (3)', 'Kiln (2) (2)']);
    expect(new Set(labels.values()).size).toBe(6);
  });

  it("falls back to numbers when a handle would make another channel's name (R09-004)", () => {
    const labels = channelLabels([
      { id: '1', name: 'Harbour Lane', identifier: 'x', display: 'harbourlane' },
      { id: '2', name: 'Harbour Lane', identifier: 'x', display: 'cafe' },
      { id: '3', name: 'Harbour Lane (cafe)', identifier: 'x', display: 'other' },
    ]);
    expect([...labels.values()]).toEqual(['Harbour Lane', 'Harbour Lane (2)', 'Harbour Lane (cafe)']);
  });

  it('falls back to the name for a channel outside the list or with no list', () => {
    expect(channelLabel(undefined, { id: 'x', name: 'Kiln' })).toBe('Kiln');
    expect(channelLabel([{ id: 'y', name: 'Kiln' }], { id: 'x', name: 'Kiln' })).toBe('Kiln');
  });
});

describe('labelText', () => {
  it('puts the suffix and a note in one pair of brackets', () => {
    expect(labelText('Fog Blue', null)).toBe('Fog Blue');
    expect(labelText('Fog Blue', '2')).toBe('Fog Blue (2)');
    expect(labelText('Fog Blue ', null, 'test only')).toBe('Fog Blue (test only)');
    expect(labelText('Fog Blue', '2', 'test only')).toBe('Fog Blue (2, test only)');
  });
});

describe('nameApart', () => {
  const named = (...channels: [string, string][]) => {
    const list: NamedChannel[] = channels.map(([name, identifier], i) => ({ id: `${i}`, name, identifier }));
    const shown = list.map((channel) => ({ ...channel, name: channelLabel(list, channel) }));
    return shown.map((channel) => nameApart(shown, channel));
  };

  it('says the platform of channels called the same, whatever the capitals or a stray space', () => {
    expect(named(['Fog Blue', 'facebook'], ['fog blue ', 'instagram'], ['Spindle', 'x'])).toEqual([
      'Fog Blue (Facebook)', 'fog blue (Instagram)', 'Spindle',
    ]);
  });

  it('says it beside the number of a second Page, only when another platform has the name', () => {
    expect(named(['Fog Blue', 'facebook'], ['Fog Blue', 'facebook'], ['Fog Blue', 'instagram'])).toEqual([
      'Fog Blue (Facebook)', 'Fog Blue (2, Facebook)', 'Fog Blue (Instagram)',
    ]);
    expect(named(['Fog Blue', 'facebook'], ['Fog Blue', 'facebook'])).toEqual(['Fog Blue', 'Fog Blue (2)']);
  });
});
