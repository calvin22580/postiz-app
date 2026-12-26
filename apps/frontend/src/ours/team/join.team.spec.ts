// @vitest-environment jsdom
// OURS (2026-12-24): the page a team invitation opens, in each state.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';

const TOKEN = 'a'.repeat(43);
const server = vi.hoisted(() => ({ open: {} as any, accept: {} as any, status: 200, asked: [] as any[] }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init: any) => {
    server.asked.push([path, JSON.parse(init.body)]);
    const accepting = path === '/ours/join-team/accept';
    return Response.json(accepting ? server.accept : server.open, { status: accepting ? server.status : 200 });
  },
}));

import { JoinTeam } from './join.team';

const open = {
  state: 'open', business: 'Corner Café', email: 'new@example.test', role: 'USER',
  hasAccount: false, signedInAs: null, signedIn: false,
};
const visit = (hash = '#' + TOKEN) => {
  window.location.hash = hash;
  render(h(SWRConfig, { value: { provider: () => new Map() } }, h(JoinTeam)));
};
const heading = (name: string) => screen.findByRole('heading', { name });
const join = () => fireEvent.submit(screen.getByRole('button', { name: 'Join Corner Café' }).closest('form')!);
const accepted = () => server.asked.filter(([path]) => path === '/ours/join-team/accept').map(([, body]) => body);

beforeEach(() => {
  Object.assign(server, { open, accept: { state: 'joined', signedIn: false, signedInAs: null }, status: 200, asked: [] });
});
afterEach(cleanup);

it('asks someone new for a password, and joins only when they press Join', async () => {
  visit();
  await heading('Join Corner Café');
  expect(server.asked).toEqual([['/ours/join-team', { token: TOKEN }]]);
  fireEvent.change(screen.getByLabelText(/New password/), { target: { value: 'a long enough password' } });
  join();
  await heading('You’ve joined Corner Café');
  expect(accepted()).toEqual([{ token: TOKEN, password: 'a long enough password' }]);
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
});

it('asks an existing account for nothing, and opens the app when they are signed in', async () => {
  server.open = { ...open, hasAccount: true, signedIn: true };
  server.accept = { state: 'joined', signedIn: true, signedInAs: null };
  visit();
  await heading('Join Corner Café');
  expect(screen.queryByLabelText(/password/i)).toBeNull();
  join();
  await heading('You’ve joined Corner Café');
  expect(accepted()).toEqual([{ token: TOKEN }]);
  expect(screen.getByRole('link', { name: /^Open/ }).getAttribute('href')).toBe('/launches');
});

it('says whose invitation it is when someone else is signed in', async () => {
  server.open = { ...open, hasAccount: true, signedInAs: 'other@example.test' };
  server.accept = { state: 'joined', signedIn: false, signedInAs: 'other@example.test' };
  visit();
  expect(await screen.findByText(/other@example.test. That account won’t join/)).toBeTruthy();
  join();
  expect(await screen.findByText(/sign out, then sign in as new@example.test/)).toBeTruthy();
});

it.each([
  ['gone', 'This invitation isn’t open any more'],
  ['used', 'This invitation has been used'],
  ['expired', 'This invitation has run out'],
  ['paused', 'You can’t join just now'],
])('explains an invitation that is %s, on opening and on joining', async (state, title) => {
  server.open = { state };
  visit();
  await heading(title);
  expect(screen.queryByRole('button')).toBeNull();
  cleanup();
  server.open = open;
  server.accept = { state };
  visit();
  await heading('Join Corner Café');
  join();
  await heading(title);
});

it('sends an unconfirmed account to its activation email', async () => {
  server.open = { ...open, state: 'inactive', hasAccount: true };
  visit();
  await heading('Confirm your email address first');
  expect(screen.getByRole('link').getAttribute('href')).toBe('/auth/activate');
});

it('keeps the form and says so when joining fails', async () => {
  visit();
  await heading('Join Corner Café');
  Object.assign(server, { status: 503, accept: { message: 'Not available just now.' } });
  join();
  expect((await screen.findByRole('alert')).textContent).toBe('Not available just now.');
  Object.assign(server, { status: 200, accept: { state: 'again' }, open: { ...open, hasAccount: true } });
  join();
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Something changed'));
  expect(screen.queryByLabelText(/password/i)).toBeNull();
});

it('asks the server nothing for a link that is cut short', async () => {
  visit('#' + 'a'.repeat(20));
  await heading('This link isn’t complete');
  expect(server.asked).toEqual([]);
});
