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
