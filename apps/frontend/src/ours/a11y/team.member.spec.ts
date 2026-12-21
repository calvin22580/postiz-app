// @vitest-environment jsdom
// OURS (2026-12-21): Teams names the member in each role select and in the
// role change and remove confirmations (QA R07-005), on the real component.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const dialog = vi.hoisted(() => ({ answer: false, calls: [] as string[][] }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: async (...args: string[]) => {
    dialog.calls.push(args);
    return dialog.answer;
  },
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'owner', role: 'SUPERADMIN' }),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: vi.fn() }) }));
const requests = vi.hoisted(() => [] as Array<[string, any]>);
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init?: any) => {
    requests.push([path, init]);
    return {
      ok: true,
      json: async () =>
        path === '/settings/team'
          ? {
              users: [
                { id: 'm0', role: 'SUPERADMIN', user: { id: 'owner', email: 'fern713601@example.test' } },
                { id: 'm1', role: 'USER', user: { id: 'u1', email: 'paper835b6@example.test' } },
                { id: 'm2', role: 'ADMIN', user: { id: 'u2', email: 'kite.smith@example.test' } },
              ],
            }
          : { emailFailed: false },
    };
  },
}));

import { TeamsComponent } from '@gitroom/frontend/components/settings/teams.component';
import { teamMemberName } from './team.member';

afterEach(() => {
  cleanup();
  dialog.calls = [];
  dialog.answer = false;
  requests.length = 0;
});

describe('Teams (R07-005)', () => {
  it("names each member's role select after the member, as the row shows them", async () => {
    render(h(TeamsComponent));
    expect(await screen.findByRole('combobox', { name: 'Role of Paper835b6' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Role of Kite' })).toBeTruthy();
    expect(screen.getByText('Paper835b6')).toBeTruthy();
    expect(teamMemberName('kite.smith@example.test')).toBe('Kite');
  });

  it('asks about the named member and the new role, and changes nothing on No', async () => {
    render(h(TeamsComponent));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Role of Paper835b6' }), { target: { value: 'ADMIN' } });
    await waitFor(() => expect(dialog.calls).toHaveLength(1));
    expect(dialog.calls[0][0]).toBe('Are you sure you want to change the role of Paper835b6 to Admin?');
    expect(dialog.calls[0][1]).toBe('Yes, change it!');
    expect(requests.some(([path]) => path.startsWith('/settings/team/'))).toBe(false);
  });

  it('names the member and the role when putting Admin back to User', async () => {
    dialog.answer = true;
    render(h(TeamsComponent));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Role of Kite' }), { target: { value: 'USER' } });
    await waitFor(() => expect(requests.some(([path]) => path === '/settings/team/u2')).toBe(true));
    expect(dialog.calls[0][0]).toBe('Are you sure you want to change the role of Kite to User?');
    expect(requests.find(([path]) => path === '/settings/team/u2')![1]).toEqual({ method: 'PUT', body: JSON.stringify({ role: 'USER' }) });
  });

  it('names the member in the remove confirmation', async () => {
    render(h(TeamsComponent));
    await screen.findByRole('combobox', { name: 'Role of Paper835b6' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    await waitFor(() => expect(dialog.calls).toHaveLength(1));
    expect(dialog.calls[0][0]).toBe('Are you sure you want to remove Paper835b6 from the team?');
    expect(requests.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });
});
