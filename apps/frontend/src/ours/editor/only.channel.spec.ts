// OURS (2026-12-27): a new post starts with the owner's only channel picked.
import { expect, it } from 'vitest';
import { onlyChannel, readyChannels } from './only.channel';

const channel = (id: string, over: object = {}) =>
  ({ id, inBetweenSteps: false, disabled: false, refreshNeeded: false, ...over } as any);
const shop = channel('shop');

it('counts only channels a post can go to', () => {
  const channels = [
    shop,
    channel('off', { disabled: true }),
    channel('expired', { refreshNeeded: true }),
    channel('unfinished', { inBetweenSteps: true }),
  ];
  expect(readyChannels(channels)).toEqual([shop]);
  expect(onlyChannel({}, '', channels)).toBe(shop);
});

it('leaves the choice to an owner with several channels, or none', () => {
  expect(onlyChannel({}, '', [shop, channel('other')])).toBeUndefined();
  expect(onlyChannel({}, '', [channel('off', { disabled: true })])).toBeUndefined();
  expect(onlyChannel({}, '', [])).toBeUndefined();
});

it.each([
  ['an existing post', {}, 'shop'],
  ['a set', { set: { id: 'set' } }, ''],
  ['a set being written', { addEditSets: () => {} }, ''],
  ['a channel chosen on the way in', { selectedChannels: ['shop'] }, ''],
  ['the API example', { dummy: true }, ''],
])('leaves the channels of %s alone', (_name, props, existing) => {
  expect(onlyChannel(props as any, existing, [shop])).toBeUndefined();
});

it('picks none for a post whose own channels can’t be used any more', () => {
  expect(onlyChannel({ selectedChannels: [] }, '', [shop])).toBeUndefined();
});
