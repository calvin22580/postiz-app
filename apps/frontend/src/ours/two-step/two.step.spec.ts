// @vitest-environment jsdom
// OURS (2026-12-27): two-step login on the sign-in form and in Settings, in
// upstream's real login form. Only the network is replaced.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), openModal: vi.fn(), closeAll: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, fallback: string) => fallback }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: vi.fn() }) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => mock }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ id: 'u1' }) }));
vi.mock('@gitroom/frontend/components/layout/set.timezone', () => ({
  newDayjs: () => ({ format: () => '30/12/2026 at 12:46' }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@gitroom/frontend/components/auth/providers/wallet.provider', () => ({ default: () => 'Wallet' }));
vi.mock('@gitroom/frontend/components/auth/providers/farcaster.provider', () => ({ FarcasterProvider: () => 'Farcaster' }));

import { Login } from '@gitroom/frontend/components/auth/login';
import { OursTwoStepSettings } from './two.step.settings';

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });
const asked = (offAt: string | null = null) => json(403, { twoStep: true, ticket: 'T', offAt, message: 'Enter the code' });
const sent = (path: string) => mock.fetch.mock.calls.filter(([p]) => p === path).map(([, init]) => JSON.parse(init.body));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

const password = async () => {
  render(h(Login));
  type('Email', 'owner@example.invalid');
  type('Password', 'Fictional-Pass-1');
  press('Sign in');
};

beforeEach(() => mock.fetch.mockReset());
afterEach(cleanup);

describe('signing in', () => {
  it('asks for the code only when the answer has a ticket for it', async () => {
    mock.fetch.mockResolvedValueOnce(json(403, { message: 'Forbidden' }));
    await password();
    expect(await screen.findByText(/Something went wrong on our side/)).toBeTruthy();
    expect(screen.queryByText('Enter your code')).toBeNull();
  });

  it('sends the ticket and the code, and keeps asking after a wrong one', async () => {
    mock.fetch.mockResolvedValueOnce(asked()).mockResolvedValueOnce(json(400, { message: 'That code isn’t right.' }));
    await password();
    await screen.findByText('Enter your code');
    expect(screen.getByLabelText('Code').getAttribute('autocomplete')).toBe('one-time-code');
    type('Code', '123 456');
    press('Sign in');
    expect(await screen.findByText('That code isn’t right.')).toBeTruthy();
    expect(sent('/ours/two-step/sign-in')).toEqual([{ ticket: 'T', code: '123 456' }]);
    mock.fetch.mockResolvedValueOnce(json(200, { login: true }));
    type('Code', '654321');
    press('Sign in');
    await waitFor(() => expect(sent('/ours/two-step/sign-in')).toHaveLength(2));
  });

  it('goes back to the password, still typed, when the ticket is over', async () => {
    mock.fetch.mockResolvedValueOnce(asked()).mockResolvedValueOnce(json(410, { message: 'Please sign in again.' }));
    await password();
    await screen.findByText('Enter your code');
    press('Use a recovery code');
    type('Recovery code', 'ABCDE-FGHJK');
    press('Sign in');
    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('Fictional-Pass-1');
  });

  it('says when it turns off after a lost phone, and asks only once', async () => {
    mock.fetch.mockResolvedValueOnce(asked()).mockResolvedValueOnce(json(200, { offAt: '2026-12-30T12:46:00.000Z' }));
    await password();
    await screen.findByText('Enter your code');
    press('I’ve lost my phone');
    press('Turn it off in 3 days');
    expect((await screen.findByRole('status')).textContent).toContain('turns off on 30/12/2026 at 12:46');
    expect(sent('/ours/two-step/lost')).toEqual([{ ticket: 'T' }]);
    expect(screen.queryByRole('button', { name: 'Turn it off in 3 days' })).toBeNull();
  });
});

describe('Settings', () => {
  const settings = async (status: object) => {
    mock.fetch.mockImplementation(async () => json(200, status));
    const view = render(h(SWRConfig, { value: { provider: () => new Map() } }, h(OursTwoStepSettings)));
    await waitFor(() => expect(mock.fetch).toHaveBeenCalled());
    return view;
  };

  it('shows nothing while it can’t be used', async () => {
    const { container } = await settings({ available: false });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.innerHTML).toBe('');
  });

  it('offers to keep it on when someone asked to turn it off', async () => {
    await settings({ available: true, on: true, codesLeft: 1, offAt: '2026-12-30T12:46:00.000Z' });
    expect((await screen.findByRole('alert')).textContent).toContain('30/12/2026 at 12:46');
    expect(screen.getByText(/You have 1 recovery code left/)).toBeTruthy();
    press('Keep it on');
    await waitFor(() => expect(sent('/ours/two-step/keep')).toEqual([{}]));
  });
});
