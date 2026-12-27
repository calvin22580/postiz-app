// @vitest-environment jsdom
// OURS (2026-12-27): a failed payment and a stopped channel, at the top of the calendar.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ role: 'SUPERADMIN', plan: undefined as undefined | { paymentFailed?: boolean } }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org', role: mock.role }) }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({ usePlanFeatures: () => ({ data: mock.plan }) }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({ useIntegrationList: () => ({}) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({}) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string, values: Record<string, unknown> = {}) =>
    text.replace(/{{(\w+)}}/g, (_match, name) => String(values[name])),
}));

import { CalendarNotices } from './calendar.notices';

const channel = (name: string, over = {}) => ({ id: name, name, identifier: 'facebook', internalId: name, refreshNeeded: true, ...over });
const opened = vi.fn();
const show = (channels: ReturnType<typeof channel>[] = []) =>
  render(h(CalendarNotices, { channels, reconnect: (one: { id: string }) => async () => opened(one.id), finish: (one: { id: string }) => async () => opened(`finish ${one.id}`) }));

beforeEach(() => {
  mock.role = 'SUPERADMIN';
  mock.plan = {};
  opened.mockReset();
});
afterEach(cleanup);

it('says nothing while all is well, or before the plan is known', () => {
  show([channel('York', { refreshNeeded: false }), channel('Hull', { disabled: true })]);
  expect(document.body.textContent).toBe('');
  cleanup();
  mock.plan = undefined;
  show();
  expect(document.body.textContent).toBe('');
});

it('says a payment failed and leads to the card', () => {
  mock.plan = { paymentFailed: true };
  show();
  expect(screen.getByRole('status').textContent).toContain('Your last payment didn’t go through');
  expect(screen.getByRole('link', { name: 'Update your card' }).getAttribute('href')).toBe('/plan');
});

it('tells a team member who can’t change the card who can', () => {
  mock.plan = { paymentFailed: true };
  mock.role = 'USER';
  show();
  expect(screen.getByRole('status').textContent).toContain('Only an admin of your team can update the card.');
  expect(screen.queryByRole('link')).toBeNull();
});

it('names a stopped channel and connects it again', () => {
  show([channel('York'), channel('Hull', { refreshNeeded: false })]);
  expect(screen.getByRole('status').textContent).toBe(
    'York needs connecting againPosts to this Facebook channel won’t go out until you do.Connect again'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Connect again' }));
  expect(opened).toHaveBeenCalledWith('York');
});

it('finishes one that was left half connected', () => {
  show([channel('York', { refreshNeeded: false, inBetweenSteps: true })]);
  expect(screen.getByRole('status').textContent).toContain('York isn’t fully connected');
  fireEvent.click(screen.getByRole('button', { name: 'Finish connecting' }));
  expect(opened).toHaveBeenCalledWith('finish York');
});

it('gives each of several its own button', () => {
  show([channel('York'), channel('Hull')]);
  expect(screen.getByRole('status').textContent).toContain('2 channels need connecting');
  fireEvent.click(screen.getByRole('button', { name: 'Connect Hull' }));
  expect(opened).toHaveBeenCalledWith('Hull');
});
