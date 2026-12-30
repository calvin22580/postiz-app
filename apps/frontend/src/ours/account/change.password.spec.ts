// @vitest-environment jsdom
// Changing the password from Settings: asks for the same emailed link as
// "Forgot password", and says what happened. The network is a stand-in.
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const request = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_: string, text: string) => text }));

import { OursChangePassword } from './change.password';

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const press = () => fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

it('emails the link once, and says where to look', async () => {
  request.mockResolvedValue({ ok: true, json: async () => ({ forgot: true }) });
  render(createElement(OursChangePassword, { email: 'owner@example.co.uk' }));
  press();
  press();
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Check your email'));
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('/auth/forgot', { method: 'POST', body: JSON.stringify({ email: 'owner@example.co.uk', provider: 'LOCAL' }) });
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
});

it('says to wait once it has sent a few', async () => {
  request.mockResolvedValue({ ok: false, status: 429 });
  render(createElement(OursChangePassword, { email: 'owner@example.co.uk' }));
  press();
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('try again tomorrow'));
});

it('says so when it couldn’t, and can be tried again', async () => {
  for (const outcome of [() => Promise.resolve({ ok: false }), () => Promise.resolve({ ok: true, json: async () => ({ forgot: false }) }), () => Promise.reject(new Error('offline'))]) {
    request.mockImplementation(outcome);
    render(createElement(OursChangePassword, { email: 'owner@example.co.uk' }));
    press();
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('couldn’t send the link'));
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false);
    cleanup();
  }
});
