// OURS (2026-12-27): a new post opens with the only channel picked.
import { describe, expect, it } from 'vitest';
import { onlyChannel } from './only.channel';

describe('the channel a new post opens with', () => {
  it('is the only one there is', () => {
    expect(onlyChannel([{ id: 'a' }])).toEqual({ selectedChannels: ['a'] });
  });
  it('is left to the owner when there is a choice, even if one of two needs attention', () => {
    expect(onlyChannel([{ id: 'a' }, { id: 'b' }])).toEqual({});
    expect(onlyChannel([{ id: 'a' }, { id: 'b', refreshNeeded: true }])).toEqual({});
  });
  it('is never one that can’t post, and never beside a set, which picks its own', () => {
    expect(onlyChannel([])).toEqual({});
    for (const state of ['disabled', 'refreshNeeded', 'inBetweenSteps']) expect(onlyChannel([{ id: 'a', [state]: true }])).toEqual({});
    expect(onlyChannel([{ id: 'a' }], { content: '{}' })).toEqual({});
  });
});
