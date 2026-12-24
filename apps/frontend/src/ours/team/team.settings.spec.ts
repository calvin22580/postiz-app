// @vitest-environment jsdom
// OURS (2026-12-23): Settings, Teams while invitations are off and on, on the
// real settings and team screens.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';

vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: async () => true }));
const modals = vi.hoisted(() => ({ openModal: vi.fn(), closeAll: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => modals }));
const address = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(address.search),
}));
// the other sections aren't under test, and their editors don't load in jsdom
vi.mock('@gitroom/frontend/components/media/media.component', () => ({ showMediaBox: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
vi.mock('@gitroom/frontend/components/autopost/autopost', () => ({ Autopost: () => null }));
vi.mock('@gitroom/frontend/components/settings/global.settings', () => ({ GlobalSettings: () => 'Global section' }));
vi.mock('@gitroom/frontend/components/sets/sets', () => ({ Sets: () => null }));
vi.mock('@gitroom/frontend/components/settings/signatures.component', () => ({ SignaturesComponent: () => 'Signatures section' }));

const none = vi.hoisted(() => ({ organizationId: 'o1', included: false, waiting: [] as any[], paused: [] as string[] }));
const server = vi.hoisted(() => ({
  users: [] as any[], refuse: 0, asked: [] as string[], invites: none, sent: [] as any[], refusal: '',
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init?: any) => {
    server.asked.push(`${init?.method || 'GET'} ${path}`);
    if (server.refuse && path === '/settings/team') return new Response(null, { status: server.refuse });
    if (path.startsWith('/ours/team-invites')) {
      if (init?.method === 'POST') {
        if (server.refusal) return Response.json({ message: server.refusal }, { status: 429 });
        server.sent.push(JSON.parse(init.body));
        return Response.json({ sent: true });
      }
      if (init?.method === 'DELETE') {
        server.invites = { ...server.invites, waiting: [] };
        return Response.json({ withdrawn: true });
      }
      return Response.json(server.invites);
    }
    if (init?.method === 'DELETE') {
      server.users = server.users.filter((p) => path !== `/settings/team/${p.user.id}`);
    }
    return Response.json(path === '/settings/team' ? { users: server.users } : {});
  },
}));

import { SettingsPopup } from '@gitroom/frontend/components/layout/settings.component';
import { OursIfManagesChannels } from '@gitroom/frontend/ours/team/team.invites';
import { OursInviteMember } from '@gitroom/frontend/ours/team/team.invite.form';
import { UserContext } from '@gitroom/frontend/components/layout/user.context';

const owner = { role: 'SUPERADMIN', user: { id: 'owner', email: 'owner@example.test' } };
const colleague = { role: 'USER', user: { id: 'u1', email: 'colleague@example.test' } };

const settings = async (teamInvites: boolean, user: any = {}) => {
  render(
    h(SWRConfig, { value: { provider: () => new Map(), errorRetryInterval: 5 } },
      h(VariableContextComponent, { isGeneral: true, teamInvites } as any,
        h(UserContext.Provider, {
          value: { orgId: 'o1', role: 'SUPERADMIN', tier: { current: 'PRO', team_members: true }, ...user },
          children: h(SettingsPopup),
        })))
  );
  // every request made on opening has been answered
  await waitFor(() => expect(server.asked).toContain('GET /user/personal'));
  await new Promise((resolve) => setTimeout(resolve, 100));
};
const teams = () => screen.queryByRole('button', { name: 'Teams' });
const askedAboutTeam = () => server.asked.filter((r) => r === 'GET /settings/team').length;

beforeEach(() => {
  server.users = [owner];
  server.refuse = 0;
  address.search = '';
  server.asked = [];
  Object.assign(server, { invites: none, sent: [], refusal: '' });
  modals.closeAll.mockClear();
});
afterEach(cleanup);

it('lets an owner remove the people already in the business while invitations are off', async () => {
  server.users = [owner, colleague];
  await settings(false);
  fireEvent.click(teams()!);
  expect(screen.getByText('Colleague')).toBeTruthy();
  expect(screen.queryByText(/invite/i)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add another member' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(screen.queryByText('Colleague')).toBeNull());
  expect(server.asked).toContain('DELETE /settings/team/u1');
  // nobody else is left, so the section goes too
  await waitFor(() => expect(teams()).toBeNull());
  expect(screen.queryByText('Team Members')).toBeNull();
  expect(screen.getByText('Global section')).toBeTruthy();
});

it('has no Teams for a business with nobody else in it', async () => {
  await settings(false);
  expect(askedAboutTeam()).toBe(1);
  expect(teams()).toBeNull();
});

it('shows Teams as soon as the server can answer again, and takes a refusal as final', async () => {
  server.users = [owner, colleague];
  server.refuse = 503;
  await settings(false);
  expect(teams()).toBeNull();
  server.refuse = 0;
  await waitFor(() => expect(teams()).toBeTruthy());
  cleanup();
  server.asked = [];
  server.refuse = 402;
  await settings(false);
  expect(teams()).toBeNull();
  expect(askedAboutTeam()).toBe(1);
});

it('opens Teams from its own address once the team is known, unless another section was picked meanwhile', async () => {
  server.users = [owner, colleague];
  address.search = 'tab=teams';
  server.refuse = 503;
  await settings(false);
  expect(screen.getByText('Global section')).toBeTruthy();
  server.refuse = 0;
  expect(await screen.findByText('Team Members')).toBeTruthy();
  cleanup();
  server.refuse = 503;
  await settings(false);
  fireEvent.click(screen.getByRole('button', { name: 'Signatures' }));
  server.refuse = 0;
  await waitFor(() => expect(teams()).toBeTruthy());
  expect(screen.getByText('Signatures section')).toBeTruthy();
});

it('asks about the team only for someone who may manage it', async () => {
  server.users = [owner, colleague];
  await settings(false, { role: 'USER' });
  expect(teams()).toBeNull();
  cleanup();
  await settings(false, { tier: { current: 'STANDARD', team_members: false } });
  expect(teams()).toBeNull();
  expect(askedAboutTeam()).toBe(0);
});

it('shows no Teams tab for a plan without a team, even with invitations on', async () => {
  await settings(true);
  expect(teams()).toBeNull();
  expect(screen.queryByText(/invite/i)).toBeNull();
});

it('offers inviting, and lists who has not answered, for a plan with a team', async () => {
  server.invites = {
    ...none, included: true,
    waiting: [
      { id: 'i1', email: 'new@example.test', role: 'USER', sentAt: '2026-12-24T10:00:00Z', expiresAt: '2026-12-31T10:00:00Z', canManage: true },
      { id: 'i2', email: 'boss@example.test', role: 'ADMIN', sentAt: '2026-12-24T10:00:00Z', expiresAt: '2026-12-31T10:00:00Z', canManage: false },
    ],
  };
  await settings(true, { role: 'ADMIN' });
  fireEvent.click(teams()!);
  expect(await screen.findByRole('button', { name: 'Add another member' })).toBeTruthy();
  expect(screen.getAllByTestId('waiting-invite').map((row) => row.textContent)).toEqual([
    expect.stringContaining('new@example.testUser, sent 24/12/2026, runs out 31/12/2026'),
    expect.stringContaining('boss@example.testAdmin'),
  ]);
  // the owner's invitation is not an admin's to change
  expect(screen.queryByRole('button', { name: /boss@example.test/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Send again to new@example.test' }));
  await waitFor(() => expect(server.sent).toEqual([{ email: 'new@example.test', role: 'USER', organizationId: 'o1' }]));
  await waitFor(() => expect((screen.getByRole('button', { name: /^Withdraw/ }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw the invitation to new@example.test' }));
  await waitFor(() => expect(screen.queryByTestId('waiting-invite')).toBeNull());
  expect(server.asked).toContain('DELETE /ours/team-invites/i1');
});

it('offers nothing when the answer is for another business', async () => {
  server.invites = { ...none, organizationId: 'o2', included: true };
  await settings(true);
  expect(teams()).toBeNull();
});

it('says who is paused by a plan without a team', async () => {
  server.users = [owner, colleague];
  server.invites = { ...none, paused: ['u1'] };
  await settings(true);
  fireEvent.click(teams()!);
  expect((await screen.findByTestId('team-paused')).textContent).toContain('colleague@example.test can’t open this business');
  expect(screen.queryByRole('button', { name: 'Add another member' })).toBeNull();
});

const form = (role: string) =>
  render(
    h(SWRConfig, { value: { provider: () => new Map() } },
      h(VariableContextComponent, { isGeneral: true, teamInvites: true } as any,
        h(UserContext.Provider, { value: { role, orgId: 'o1' } as any, children: h(OursInviteMember) })))
  );

it('invites by email only, and lets only the owner choose Admin', async () => {
  form('ADMIN');
  expect(screen.queryByRole('option', { name: 'Admin' })).toBeNull();
  cleanup();
  form('SUPERADMIN');
  expect(screen.getByText(/Can’t delete a channel/)).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ADMIN' } });
  expect(await screen.findByText(/invite or remove users/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
  // the browser asks for an address first
  expect(screen.getByRole<HTMLInputElement>('textbox').validity.valueMissing).toBe(true);
  expect(server.sent).toEqual([]);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' New@Example.test ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
  await waitFor(() => expect(server.sent).toEqual([{ email: 'new@example.test', role: 'ADMIN', organizationId: 'o1' }]));
  await waitFor(() => expect(modals.closeAll).toHaveBeenCalledTimes(1));
  // a refusal keeps the form open
  server.refusal = 'That’s a lot of invitations in a short time. Please try again tomorrow.';
  fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
  await waitFor(() => expect(server.asked.filter((r) => r === 'POST /ours/team-invites')).toHaveLength(2));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(modals.closeAll).toHaveBeenCalledTimes(1);
});

it.each([
  ['USER', true, false], ['ADMIN', true, true], ['SUPERADMIN', true, true], ['USER', false, true],
])('offers turning off and deleting a channel to %s with the setting %s: %s', (role, teamInvites, offered) => {
  render(h(VariableContextComponent, { isGeneral: true, teamInvites } as any,
    h(UserContext.Provider, { value: { role, orgId: 'o1' } as any, children: h(OursIfManagesChannels, null, 'Delete') })));
  expect(!!screen.queryByText('Delete')).toBe(offered);
});
