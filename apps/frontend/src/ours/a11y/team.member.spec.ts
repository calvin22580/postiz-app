// @vitest-environment jsdom
// OURS (2026-12-21): Teams names the member in each role select and in the
// role change and remove confirmations (QA R07-005), on the real component.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const usualTeam = [
  { id: 'm0', role: 'SUPERADMIN', user: { id: 'owner', email: 'fern713601@example.test' } },
  { id: 'm1', role: 'USER', user: { id: 'u1', email: 'paper835b6@example.test' } },
  { id: 'm2', role: 'ADMIN', user: { id: 'u2', email: 'kite.smith@example.test' } },
];
const team = vi.hoisted(() => ({ users: [] as any[] }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init?: any) => {
    requests.push([path, init]);
    return {
      ok: true,
      json: async () =>
        path === '/settings/team'
          ? { users: team.users }
          : { emailFailed: false },
    };
  },
}));

import { SWRConfig } from 'swr';
import { TeamsComponent } from '@gitroom/frontend/components/settings/teams.component';
import { teamMemberName } from './team.member';

beforeEach(() => {
  team.users = usualTeam;
});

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

describe('Teams members whose names match (R08-002)', () => {
  beforeEach(() => {
    team.users = [
      usualTeam[0],
      { id: 'm3', role: 'USER', user: { id: 'u3', email: 'helper871057@example.test' } },
      { id: 'm4', role: 'USER', user: { id: 'u4', email: 'helper871057@kanosena.test' } },
    ];
  });

  it('shows and names each by address, and leaves a name no one else has as it is', async () => {
    render(h(SWRConfig, { value: { provider: () => new Map() } }, h(TeamsComponent)));
    expect(await screen.findByRole('combobox', { name: 'Role of Helper871057 (helper871057@example.test)' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Role of Helper871057 (helper871057@kanosena.test)' })).toBeTruthy();
    expect(screen.getByText('helper871057@example.test')).toBeTruthy();
    expect(screen.getByText('helper871057@kanosena.test')).toBeTruthy();
    expect(screen.getAllByText('Helper871057')).toHaveLength(2);
    expect(screen.getByText('Fern713601')).toBeTruthy();
    expect(screen.queryByText('fern713601@example.test')).toBeNull();
  });

  it('says which of them a role change or removal is about', async () => {
    render(h(SWRConfig, { value: { provider: () => new Map() } }, h(TeamsComponent)));
    fireEvent.change(
      await screen.findByRole('combobox', { name: 'Role of Helper871057 (helper871057@kanosena.test)' }),
      { target: { value: 'ADMIN' } }
    );
    await waitFor(() => expect(dialog.calls).toHaveLength(1));
    expect(dialog.calls[0][0]).toBe(
      'Are you sure you want to change the role of Helper871057 (helper871057@kanosena.test) to Admin?'
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    await waitFor(() => expect(dialog.calls).toHaveLength(2));
    expect(dialog.calls[1][0]).toBe('Are you sure you want to remove Helper871057 (helper871057@example.test) from the team?');
    expect(requests.some(([path]) => path.startsWith('/settings/team/'))).toBe(false);
  });
});
