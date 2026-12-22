// @vitest-environment jsdom
// OURS (2026-12-15): a lost reply must not lock the graphics controls.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BrandKitPanel } from './brand.kit.panel';

const { request, mutate, kit } = vi.hoisted(() => ({
  request: vi.fn(),
  mutate: vi.fn(),
  kit: { colour: '#123456', chosen: true, hasLogo: true, updatedAt: null },
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({
  useBrandKit: () => ({ data: kit, mutate }),
  useBrandLogo: () => ({}),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  request.mockReset();
  mutate.mockReset();
});

const open = () => {
  render(createElement(BrandKitPanel));
  fireEvent.click(screen.getByText('Your graphics'));
  fireEvent.change(screen.getByLabelText('Brand colour'), { target: { value: '#345678' } });
};

it.each(['colour', 'upload', 'remove'])('unlocks %s after a lost reply without repeating it', async (action) => {
  open();
  request.mockRejectedValueOnce(new Error('offline'));
  const submit = () => {
    if (action === 'upload') {
      const file = new File(['test'], 'logo.png', { type: 'image/png' });
      fireEvent.change(screen.getByLabelText('Upload logo'), { target: { files: [file] } });
    } else {
      fireEvent.click(screen.getByText(action === 'colour' ? 'Save colour' : 'Remove'));
    }
  };
  submit();
  expect((screen.getByText('Remove') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByLabelText('Brand colour') as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('Your graphics'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/couldn’t confirm/);
  expect(request).toHaveBeenCalledTimes(1);
  expect(mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Your graphics'));
  const updated = { ...kit, updatedAt: '2026-12-15T09:20:00Z' };
  request.mockResolvedValueOnce({ ok: true, json: async () => updated });
  submit();
  await waitFor(() => expect(mutate).toHaveBeenCalledWith(updated, { revalidate: false }));
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('unlocks the form when a local logo cannot be read', async () => {
  open();
  vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementationOnce(() => {
    throw new Error('file unavailable');
  });
  fireEvent.change(screen.getByLabelText('Upload logo'), {
    target: { files: [new File(['test'], 'logo.png', { type: 'image/png' })] },
  });
  await screen.findByRole('alert');
  expect(request).not.toHaveBeenCalled();
  expect((screen.getByText('Save colour') as HTMLButtonElement).disabled).toBe(false);
});

// QA R11-003: each weekly post's version includes the brand kit its graphic
// is drawn with, so the posts reload after a change (and only after one)
it('reloads the weekly posts after the brand kit changes', async () => {
  const onSaved = vi.fn();
  render(createElement(BrandKitPanel, { onSaved }));
  fireEvent.click(screen.getByText('Your graphics'));
  fireEvent.change(screen.getByLabelText('Brand colour'), { target: { value: '#345678' } });
  request.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ message: 'No' }) });
  fireEvent.click(screen.getByText('Save colour'));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(onSaved).not.toHaveBeenCalled();
  const updated = { ...kit, colour: '#345678', updatedAt: '2026-12-22T09:20:00Z' };
  request.mockResolvedValueOnce({ ok: true, json: async () => updated });
  fireEvent.click(screen.getByText('Save colour'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(mutate).toHaveBeenCalledWith(updated, { revalidate: false });
});

// QA R11-003: the posts' versions are stale until they reload, so the panel
// waits for that; a failed reload is not reported as a failed save. Review
// P1 #2: only a reload that keeps the posts on screen rejects, so the panel
// says the posts weren't reloaded.
it('stays busy until the weekly posts have reloaded, and survives a failed reload', async () => {
  let finish: (value?: unknown) => void = () => undefined;
  const onSaved = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockRejectedValueOnce(new Error('week reload failed'));
  render(createElement(BrandKitPanel, { onSaved }));
  fireEvent.click(screen.getByText('Your graphics'));
  fireEvent.change(screen.getByLabelText('Brand colour'), { target: { value: '#345678' } });
  const updated = { ...kit, colour: '#345678', updatedAt: '2026-12-22T09:20:00Z' };
  request.mockResolvedValue({ ok: true, json: async () => updated });
  fireEvent.click(screen.getByText('Save colour'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect((screen.getByLabelText('Brand colour') as HTMLInputElement).disabled).toBe(true);
  finish();
  await waitFor(() => expect((screen.getByLabelText('Brand colour') as HTMLInputElement).disabled).toBe(false));
  fireEvent.click(screen.getByText('Save colour'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  await waitFor(() => expect((screen.getByLabelText('Brand colour') as HTMLInputElement).disabled).toBe(false));
  expect(screen.getByRole('alert').textContent).toBe(
    'We saved your graphics, but couldn’t reload your posts. Reload this page to see them.'
  );
});

// QA R15-004: the brand kit gives every post with a graphic a new version, so
// approvals wait for it, and it waits for approvals
it('says when it is saving, and holds saving while posts are being approved', async () => {
  let finish: (value?: unknown) => void = () => undefined;
  const onSaved = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  const onBusy = vi.fn();
  const view = render(createElement(BrandKitPanel, { onSaved, onBusy }));
  fireEvent.click(screen.getByText('Your graphics'));
  fireEvent.change(screen.getByLabelText('Brand colour'), { target: { value: '#345678' } });
  request.mockResolvedValue({ ok: true, json: async () => ({ ...kit, colour: '#345678' }) });
  fireEvent.click(screen.getByText('Save colour'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(onBusy).toHaveBeenLastCalledWith(true);
  finish();
  await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
  request.mockClear();
  view.rerender(createElement(BrandKitPanel, { onSaved, onBusy, locked: true }));
  fireEvent.change(screen.getByLabelText('Brand colour'), { target: { value: '#456789' } });
  const save = screen.getByText('Save colour').closest('button') as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(save);
  expect(request).not.toHaveBeenCalled();
});
