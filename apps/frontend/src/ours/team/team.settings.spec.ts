// @vitest-environment jsdom
// OURS (2026-12-23): Settings, Teams while invitations are off and on, on the
// real settings and team screens.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';

vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: async () => true }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn() }),
}));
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

const server = vi.hoisted(() => ({ users: [] as any[], refuse: 0, asked: [] as string[] }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init?: any) => {
    server.asked.push(`${init?.method || 'GET'} ${path}`);
    if (server.refuse && path === '/settings/team') return new Response(null, { status: server.refuse });
    if (init?.method === 'DELETE') {
      server.users = server.users.filter((p) => path !== `/settings/team/${p.user.id}`);
    }
    return Response.json(path === '/settings/team' ? { users: server.users } : {});
  },
}));

import { SettingsPopup } from '@gitroom/frontend/components/layout/settings.component';
import { UserContext } from '@gitroom/frontend/components/layout/user.context';

const owner = { role: 'SUPERADMIN', user: { id: 'owner', email: 'owner@example.test' } };
const colleague = { role: 'USER', user: { id: 'u1', email: 'colleague@example.test' } };

const settings = async (teamInvites: boolean, user: any = {}) => {
  render(
    h(SWRConfig, { value: { provider: () => new Map(), errorRetryInterval: 5 } },
      h(VariableContextComponent, { isGeneral: true, teamInvites } as any,
        h(UserContext.Provider, {
          value: { role: 'SUPERADMIN', tier: { current: 'PRO', team_members: true }, ...user },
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

it('shows Teams with its invitation controls once invitations are on', async () => {
  await settings(true);
  expect(askedAboutTeam()).toBe(0);
  fireEvent.click(teams()!);
  expect(await screen.findByRole('button', { name: 'Add another member' })).toBeTruthy();
  expect(screen.getByText(/invite/i)).toBeTruthy();
});
