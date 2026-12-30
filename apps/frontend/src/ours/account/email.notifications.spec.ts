// @vitest-environment jsdom
// OURS (2026-12-22): QA R12-002. Global Settings was open in two tabs; a
// switch changed in one tab saved every switch as that tab last saw them, so
// it turned back on an email the other tab had just turned off. Each switch
// now sends only its own field, and the server changes only the fields sent.
// The two tabs below talk to upstream's real DTO validation and repository
// write; only Prisma is a fake (it leaves out a field given as undefined, as
// Prisma does).
import 'reflect-metadata';
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { ValidationPipe } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailNotificationsDto } from '@gitroom/nestjs-libraries/dtos/users/email-notifications.dto';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';

type Choices = Record<'sendSuccessEmails' | 'sendFailureEmails' | 'sendStreakEmails' | 'sendInfoEmails', boolean>;
const server = vi.hoisted(() => ({
  user: {} as Record<string, boolean>,
  handle: null as null | ((path: string, init?: RequestInit) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>),
  // the next save waits for this, or fails with this status
  held: [] as Promise<void>[],
  fail: 0,
  // the next reload reads the choices, then waits for this before answering
  heldReloads: [] as Promise<void>[],
  reloads: 0,
  failReload: false,
  offline: false,
  toast: (() => undefined) as (text: string, type?: string) => void,
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => (path: string, init?: RequestInit) => server.handle!(path, init),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: (text: string, type?: string) => server.toast(text, type) }) }));

import EmailNotificationsComponent from '@gitroom/frontend/components/settings/email-notifications.component';

// the user row as Prisma would keep it
const prisma = {
  model: {
    user: {
      findUnique: async () => ({ ...server.user }),
      update: vi.fn(async ({ data }: { data: Record<string, boolean | undefined> }) => {
        for (const [key, value] of Object.entries(data)) if (value !== undefined) server.user[key] = value;
      }),
    },
  },
};
const repository = new UsersRepository(prisma as never, null as never);
const pipe = new ValidationPipe({ transform: true }); // as in main.ts

server.handle = async (path, init) => {
  expect(path).toBe('/user/email-notifications');
  if (!init?.method || init.method === 'GET') {
    server.reloads++;
    const choices = await repository.getEmailNotifications('owner');
    await server.heldReloads.shift();
    if (server.offline) throw new TypeError('Failed to fetch');
    if (server.failReload) return { status: 500, ok: false, json: async () => ({ statusCode: 500, message: 'Internal server error' }) };
    return { status: 200, ok: true, json: async () => choices };
  }
  await server.held.shift();
  if (server.offline) throw new TypeError('Failed to fetch');
  if (server.fail) return { status: server.fail, ok: false, json: async () => ({}) };
  try {
    const body = await pipe.transform(JSON.parse(String(init.body)), { type: 'body', metatype: EmailNotificationsDto });
    await repository.updateEmailNotifications('owner', body);
    return { status: 201, ok: true, json: async () => ({}) };
  } catch (error) {
    return { status: 400, ok: false, json: async () => (error as { getResponse: () => unknown }).getResponse() };
  }
};

// each tab has its own copy of what it loaded
const tab = (name: string) =>
  render(h('section', { 'aria-label': name }, h(SWRConfig, { value: { provider: () => new Map() } }, h(EmailNotificationsComponent))));
const toggle = async (name: string, label: string) => {
  const area = within(screen.getByRole('region', { name }));
  await act(async () => { fireEvent.keyDown(area.getByRole('switch', { name: label }), { key: ' ' }); });
};
const shown = (name: string, label: string) =>
  within(screen.getByRole('region', { name })).getByRole('switch', { name: label }).getAttribute('aria-checked');
const loaded = (name: string) =>
  waitFor(() => expect(within(screen.getByRole('region', { name })).getAllByRole('switch')).toHaveLength(3));

afterEach(() => {
  cleanup();
  prisma.model.user.update.mockClear();
  server.held = [];
  server.fail = 0;
  server.heldReloads = [];
  server.reloads = 0;
  server.failReload = false;
  server.offline = false;
  server.toast = () => undefined;
});

describe('email switches in two tabs (R12-002)', () => {
  it('keeps the choice made in one tab when another tab changes a different switch', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true } satisfies Choices;
    tab('A');
    tab('B');
    await loaded('A');
    await loaded('B');

    await toggle('A', 'Success Emails');
    await waitFor(() => expect(server.user.sendSuccessEmails).toBe(false));
    // B loaded before A's change
    await toggle('B', 'Failure Emails');
    await waitFor(() => expect(server.user.sendFailureEmails).toBe(false));
    expect(server.user).toEqual({ sendSuccessEmails: false, sendFailureEmails: false, sendStreakEmails: true, sendInfoEmails: true });
    // and B now shows A's choice as saved
    await waitFor(() => expect(shown('B', 'Success Emails')).toBe('false'));

    // the second run of the finding: on again in B, off again in A
    await toggle('A', 'Success Emails');
    await toggle('B', 'Failure Emails');
    await waitFor(() => expect(server.user).toEqual({ sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true }));
  });

  it('sends only the switch that changed', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: false, sendStreakEmails: true, sendInfoEmails: true };
    tab('A');
    await loaded('A');
    await toggle('A', 'Channel Status Emails');
    await waitFor(() => expect(prisma.model.user.update).toHaveBeenCalledTimes(1));
    const { data } = prisma.model.user.update.mock.calls[0][0];
    expect(Object.entries(data).filter(([, value]) => value !== undefined)).toEqual([['sendInfoEmails', false]]);
  });

  // no streak email is ever sent (email.activity.ts)
  it.each([true, false])('has no streak switch, and keeps a saved streak choice of %s when another changes', async (choice) => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: choice, sendInfoEmails: true };
    tab('A');
    await loaded('A');
    expect(screen.queryByText(/streak/i)).toBeNull();
    await toggle('A', 'Success Emails');
    await waitFor(() => expect(server.user.sendSuccessEmails).toBe(false));
    expect(server.user.sendStreakEmails).toBe(choice);
  });

  it('still takes the whole set from older clients, and refuses a value that isn’t on or off', async () => {
    const all = { sendSuccessEmails: false, sendFailureEmails: false, sendStreakEmails: false, sendInfoEmails: false };
    const post = (body: unknown) => server.handle!('/user/email-notifications', { method: 'POST', body: JSON.stringify(body) });
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true };
    expect((await post(all)).status).toBe(201);
    expect(server.user).toEqual(all);
    for (const wrong of [{ sendStreakEmails: 'no' }, { sendSuccessEmails: null }, { sendInfoEmails: 1 }]) {
      expect((await post(wrong)).status).toBe(400);
    }
    expect(server.user).toEqual(all);
  });

  it('says when a change wasn’t saved and shows the switch as it is saved', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true };
    const toasts: [string, string | undefined][] = [];
    server.toast = (text, type) => toasts.push([text, type]);
    tab('A');
    await loaded('A');
    server.fail = 500;
    await toggle('A', 'Failure Emails');
    await waitFor(() => expect(toasts).toEqual([['That change wasn’t saved. Please try again.', 'warning']]));
    // back on, as saved (the reload is the same as before, so SWR keeps its data)
    await waitFor(() => expect(shown('A', 'Failure Emails')).toBe('true'));
    expect(server.user.sendFailureEmails).toBe(true);
  });

  it('leaves a switch still saving alone when a later one finishes first', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true };
    tab('A');
    await loaded('A');
    let release = () => undefined as void;
    server.held = [new Promise<void>((resolve) => { release = resolve; })];
    await toggle('A', 'Success Emails');
    await toggle('A', 'Failure Emails');
    await waitFor(() => expect(server.user.sendFailureEmails).toBe(false));
    // the first is still saving: it stays off, not flipped back by a reload
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(shown('A', 'Success Emails')).toBe('false');
    expect(shown('A', 'Failure Emails')).toBe('false');
    await act(async () => release());
    await waitFor(() => expect(server.user.sendSuccessEmails).toBe(false));
    await waitFor(() => expect(shown('A', 'Success Emails')).toBe('false'));
    expect(shown('A', 'Failure Emails')).toBe('false');
  });
  // PR 217 review: the reload after one switch answered after a later switch
  // had saved and reloaded, and flipped that later switch back
  it('never shows an older reload over a newer change', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true };
    tab('A');
    await loaded('A');
    const before = server.reloads;
    let release = () => undefined as void;
    server.heldReloads = [new Promise<void>((resolve) => { release = resolve; })];
    await toggle('A', 'Success Emails');
    // its reload has read Failure as on, and is slow to answer
    await waitFor(() => expect(server.reloads).toBe(before + 1));
    await toggle('A', 'Failure Emails');
    await waitFor(() => expect(server.reloads).toBe(before + 2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await act(async () => release());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.user).toMatchObject({ sendSuccessEmails: false, sendFailureEmails: false });
    expect(shown('A', 'Success Emails')).toBe('false');
    expect(shown('A', 'Failure Emails')).toBe('false');
  });

  it('saves one switch’s changes in the order they were made', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true };
    tab('A');
    await loaded('A');
    let release = () => undefined as void;
    server.held = [new Promise<void>((resolve) => { release = resolve; })];
    await toggle('A', 'Success Emails'); // off, slow to save
    await toggle('A', 'Success Emails'); // on again
    await new Promise((resolve) => setTimeout(resolve, 20));
    await act(async () => release());
    await waitFor(() => expect(prisma.model.user.update).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.user.sendSuccessEmails).toBe(true);
    expect(shown('A', 'Success Emails')).toBe('true');
  });

  it('keeps the saved choices when the save and the reload both fail with a server error', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: false, sendStreakEmails: true, sendInfoEmails: true };
    const toasts: [string, string | undefined][] = [];
    server.toast = (text, type) => toasts.push([text, type]);
    tab('A');
    await loaded('A');
    server.fail = 500;
    server.failReload = true;
    await toggle('A', 'Failure Emails');
    await waitFor(() => expect(toasts).toEqual([['That change wasn’t saved. Please try again.', 'warning']]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    // the error isn't read as every email turned off
    expect(['Success Emails', 'Failure Emails', 'Channel Status Emails'].map((label) => shown('A', label)))
      .toEqual(['true', 'false', 'true']);
  });

  it('keeps the saved choices, and says so, when the network is down', async () => {
    server.user = { sendSuccessEmails: true, sendFailureEmails: true, sendStreakEmails: true, sendInfoEmails: true };
    const toasts: [string, string | undefined][] = [];
    server.toast = (text, type) => toasts.push([text, type]);
    tab('A');
    await loaded('A');
    server.offline = true;
    await toggle('A', 'Channel Status Emails');
    await waitFor(() => expect(toasts).toEqual([['That change wasn’t saved. Please try again.', 'warning']]));
    await waitFor(() => expect(shown('A', 'Channel Status Emails')).toBe('true'));
    expect(server.user.sendInfoEmails).toBe(true);
  });
});
