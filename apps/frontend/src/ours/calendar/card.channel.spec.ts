// @vitest-environment jsdom
// OURS (2026-12-27): when a calendar row names its channel.
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const list = vi.hoisted(() => ({ data: [] as { id: string }[] }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({ useIntegrationList: () => list }));

import { useCardChannel } from './card.channel';

afterEach(cleanup);
const shown = (display: string, channels: number) => {
  list.data = Array.from({ length: channels }, (_, i) => ({ id: 'c' + i }));
  return renderHook(() => useCardChannel(display, 'Helens York')).result.current;
};

it('names the channel in List and Day when there is more than one', () => {
  expect(shown('day', 2)).toBe('Helens York');
});

it('leaves the only channel, and the narrow Week and Month cards, as they were', () => {
  expect(shown('day', 1)).toBeUndefined();
  expect(shown('week', 2)).toBeUndefined();
  expect(shown('month', 2)).toBeUndefined();
});
