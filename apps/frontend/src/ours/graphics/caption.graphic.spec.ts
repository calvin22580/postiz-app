// @vitest-environment jsdom
// OURS (2026-12-21): a graphic preview is asked for only once the brand kit
// is known, so it is drawn once.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';
import { CaptionGraphic } from './caption.graphic';

const { useCaptionGraphic } = vi.hoisted(() => ({
  useCaptionGraphic: vi.fn((_id: string, _version: string | null): { data?: string; error?: Error } => ({})),
}));

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => serverFetch }));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({ useCaptionGraphic }));
// photo touch-ups: the photo picker loads the owner's photos itself; not under test here
vi.mock('@gitroom/frontend/ours/photos/caption.photo.picker', () => ({ CaptionPhotoPicker: () => null }));

afterEach(() => {
  cleanup();
  useCaptionGraphic.mockClear();
});

const caption = (over: Partial<Caption> = {}): Caption => ({
  id: 'caption-1',
  version: '2026-12-12T09:00:00.000Z',
  platform: 'facebook',
  scheduledFor: '2026-12-14T08:30:00.000Z',
  theme: 'Weekend bakes',
  text: 'Fresh sourdough every Saturday.',
  facts: [{ field: 'businessName', value: 'Harbour Lane Bakery' }],
  status: 'PENDING_APPROVAL',
  channelId: null,
  postId: null,
  calendar: null,
  approvedAt: null,
  editedAt: null,
  rejectedAt: null,
  rejectReason: null,
  rewritesLeft: 2,
  previousText: null,
  maxLength: 63206,
  notInProfile: [],
  graphic: { choice: 'auto', layout: 'statement', size: null, path: null, profileVersion: 1, brandVersion: null },
  ...over,
});
const versions = () => useCaptionGraphic.mock.calls.map(([, version]) => version);

it('asks for no preview while the brand kit is loading, and shows the loading frame', () => {
  render(createElement(CaptionGraphic, { caption: caption(), brandVersion: null, onChanged: vi.fn() }));
  expect(new Set(versions())).toEqual(new Set([null]));
  expect(screen.queryByTestId('caption-graphic-image')).toBeNull();
  expect(screen.queryByText('We couldn’t draw this graphic.')).toBeNull();
});

it('asks for the preview with the brand kit in its key once the kit is known', () => {
  const view = render(createElement(CaptionGraphic, { caption: caption(), brandVersion: null, onChanged: vi.fn() }));
  useCaptionGraphic.mockClear();
  view.rerender(createElement(CaptionGraphic, { caption: caption(), brandVersion: '#123456-2026-12-01', onChanged: vi.fn() }));
  expect(versions().length).toBeGreaterThan(0);
  for (const version of versions()) {
    expect(version).toContain('#123456-2026-12-01');
  }
});

it('shows an approved post’s attached graphic straight away, without a preview', () => {
  render(
    createElement(CaptionGraphic, {
      caption: caption({ status: 'APPROVED', graphic: { choice: 'auto', layout: 'statement', size: null, path: '/uploads/g.png', profileVersion: 1, brandVersion: null } }),
      brandVersion: null,
      onChanged: vi.fn(),
    })
  );
  expect(screen.getByTestId('caption-graphic-image').getAttribute('src')).toBe('/uploads/g.png');
  expect(new Set(versions())).toEqual(new Set([null]));
});

// QA R11-003: another tab changed the brand kit. The approval answered 409
// and the week reloaded with a new version, while this tab's own copy of the
// kit is unchanged. The old picture must not stay on screen.
it('asks for a new preview when the week reloads with a newer brand kit, even if this tab’s kit hasn’t', () => {
  const props = { brandVersion: '#123456-2026-12-01', onChanged: vi.fn() };
  const before = caption({ graphic: { ...caption().graphic, brandVersion: 1 } });
  const view = render(createElement(CaptionGraphic, { caption: before, ...props }));
  const old = versions().at(-1);
  useCaptionGraphic.mockClear();
  const after = caption({
    version: '2026-12-12T09:00:00.000Z~1~2',
    graphic: { ...caption().graphic, brandVersion: 2 },
  });
  view.rerender(createElement(CaptionGraphic, { caption: after, ...props }));
  expect(versions().at(-1)).not.toBeNull();
  expect(versions().at(-1)).not.toBe(old);
});

// QA R13-001: the week reload after a layout change rejects when it fails
// (the posts stay on screen), so the graphic says so instead of leaving an
// unhandled rejection.
it('says the graphic changed but can’t be shown yet when the posts can’t be reloaded', async () => {
  serverFetch.mockResolvedValueOnce({ ok: true });
  const onChanged = vi.fn(async () => { throw new Error('offline'); });
  render(createElement(CaptionGraphic, { caption: caption(), brandVersion: '#123456-2026-12-01', onChanged }));
  await act(async () => {
    fireEvent.change(screen.getByTestId('caption-graphic-layout'), { target: { value: 'card' } });
  });
  expect(serverFetch).toHaveBeenCalledWith('/ours/captions/caption-1/graphic', expect.objectContaining({ method: 'PUT' }));
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert').textContent).toContain('Reload this page to see it');
});

// QA R15-004: approving during a layout change was refused as stale. The
// layout saves until the posts have reloaded with the post's new version.
it('says it is saving until the posts have reloaded, and holds the layout meanwhile', async () => {
  serverFetch.mockResolvedValueOnce({ ok: true });
  let reloaded: (value?: unknown) => void = () => undefined;
  const onChanged = vi.fn(() => new Promise((resolve) => { reloaded = resolve; }));
  const onSaving = vi.fn();
  render(createElement(CaptionGraphic, { caption: caption(), brandVersion: '#123456-2026-12-01', onChanged, onSaving }));
  const layout = () => screen.getByTestId('caption-graphic-layout') as HTMLSelectElement;
  await act(async () => {
    fireEvent.change(layout(), { target: { value: 'none' } });
  });
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(onSaving.mock.calls).toEqual([[true]]);
  expect(layout().disabled).toBe(true);
  await act(async () => reloaded());
  expect(onSaving.mock.calls).toEqual([[true], [false]]);
  expect(layout().disabled).toBe(false);
});

it('stops saving, and says so, when the change can’t be confirmed', async () => {
  serverFetch.mockRejectedValueOnce(new Error('offline'));
  const onSaving = vi.fn();
  render(createElement(CaptionGraphic, { caption: caption(), brandVersion: '#123456-2026-12-01', onChanged: vi.fn(), onSaving }));
  await act(async () => {
    fireEvent.change(screen.getByTestId('caption-graphic-layout'), { target: { value: 'card' } });
  });
  expect(onSaving.mock.calls).toEqual([[true], [false]]);
  expect((screen.getByTestId('caption-graphic-layout') as HTMLSelectElement).disabled).toBe(false);
  expect(screen.getByRole('alert').textContent).toContain('Reload this page to check the graphic');
});

it('holds the layout while another change to the post is on its way', () => {
  render(createElement(CaptionGraphic, { caption: caption(), brandVersion: '#123456-2026-12-01', onChanged: vi.fn(), disabled: true }));
  expect((screen.getByTestId('caption-graphic-layout') as HTMLSelectElement).disabled).toBe(true);
});
