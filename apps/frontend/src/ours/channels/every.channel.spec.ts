// @vitest-environment jsdom
// OURS (2026-12-28): the editor opened from a Day view slot gets every channel
// of the post, not only those posting at that minute.
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const list = vi.hoisted(() => ({ data: undefined as undefined | { id: string }[] }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({ useIntegrationList: () => list }));

import { useEveryChannel } from './channel.label';

it('adds the channels the slot left out, after its own', () => {
  const [york, hull, leeds] = ['york', 'hull', 'leeds'].map((id) => ({ id }));
  list.data = [hull, york, leeds];
  expect(renderHook(() => useEveryChannel([york])).result.current).toEqual([york, hull, leeds]);
  // the calendar's own list stays as it is, also before the list has loaded
  const all = [leeds, york, hull];
  expect(renderHook(() => useEveryChannel(all)).result.current).toBe(all);
  list.data = undefined;
  expect(renderHook(() => useEveryChannel(all)).result.current).toBe(all);
});
