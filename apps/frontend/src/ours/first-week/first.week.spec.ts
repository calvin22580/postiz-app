// @vitest-environment jsdom
// OURS (2026-12-22): the guided first week's screens: the starter posts, the
// way back after connecting a channel, the footer line and the questions.
import { createElement } from 'react';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missingFields, starterContent, starterLines, STARTERS } from './first.week.content';
import { FirstWeekPrompt } from './first.week.prompt';
import { rememberConnect, useFirstWeekArrival } from './first.week.return';
import { StopReminders } from './stop.reminders';
import { checkoutLogin, isCheckoutReturn } from '../sign-in/checkout.return';

const router = { push: vi.fn(), replace: vi.fn() };
const request = vi.fn();
const toast = vi.fn();
const state = { role: 'SUPERADMIN', path: '/launches' };
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => state.path }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ orgId: 'org-1', role: state.role }),
}));

const overview = (over = {}) => ({
  on: true, organizationId: 'org-1', active: true, dismissed: false, plan: 'on',
  steps: { trial: true, channel: true, post: false, published: false, week: false },
  channels: [], post: null, days: 0, daysNeeded: 3, reminders: { on: false, ask: false, wording: '' }, question: null, ...over,
});
const wrapper = ({ children }: any) => createElement(SWRConfig, { value: { provider: () => new Map() } }, children);

beforeEach(() => {
  vi.stubGlobal('sessionStorage', window.sessionStorage);
  request.mockImplementation(async () => Response.json(overview()));
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  Object.assign(state, { role: 'SUPERADMIN', path: '/launches' });
});

describe('starter posts', () => {
  const [hello] = STARTERS;
  it('shows its gaps, then only the owner’s words', () => {
    expect(starterLines(hello, { name: 'Towpath Cycles' })).toEqual(['Hello from Towpath Cycles.', 'We … in ….', 'Got a question? Just ask.']
      .map((line) => line.replace('….', '…')));
    expect(missingFields(hello, { name: 'Towpath Cycles', what: ' . ' })).toEqual(['what', 'where']);
    expect(starterLines(hello, { name: 'Towpath  Cycles ', what: 'fix bikes.', where: 'Ely!' })[1]).toBe('We fix bikes in Ely!');
  });
  it('never puts an example into the post', () => {
    for (const starter of STARTERS) {
      const text = starterLines(starter, {}).join(' ');
      for (const { example } of starter.fields) expect(text).not.toContain(example);
    }
  });
  it('escapes what the owner typed for the editor', () => {
    expect(starterContent(hello, { name: 'A & B <img src=x onerror=alert(1)>', what: 'x', where: 'y' }))
      .toContain('<p>Hello from A &amp; B &lt;img src=x onerror=alert(1)&gt;.</p>');
  });
});

describe('coming back to the calendar', () => {
  const arrive = (address: string) => {
    const query = new URLSearchParams(address) as any;
    return renderHook(() => useFirstWeekArrival(query), { wrapper });
  };
  it('takes a new owner to their First week, without the pop-up', async () => {
    const { result } = arrive('onboarding=true&added=facebook');
    expect(result.current.get('onboarding')).toBeNull();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/first-week?added=facebook'));
    expect(result.current.get('onboarding')).toBeNull();
  });
  it('notices a connection that came back with nothing', async () => {
    rememberConnect(true);
    arrive('');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/first-week?problem=1'));
  });
  it('leaves an ordinary visit to the calendar alone', async () => {
    arrive('');
    await waitFor(() => expect(request).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(router.replace).not.toHaveBeenCalled();
  });
  it.each([
    ['it is off', async () => Response.json({ on: false })],
    ['they put it away', async () => Response.json(overview({ dismissed: true }))],
    ['it cannot be read', async () => new Response('', { status: 500 })],
  ])('hands the address back when %s', async (_name, answer) => {
    request.mockImplementation(answer);
    const { result } = arrive('onboarding=true');
    await waitFor(() => expect(result.current.get('onboarding')).toBe('true'));
    expect(router.replace).not.toHaveBeenCalled();
  });
  it('asks nothing for a teammate', () => {
    state.role = 'ADMIN';
    expect(arrive('onboarding=true').result.current.get('onboarding')).toBe('true');
    expect(request).not.toHaveBeenCalled();
  });
});

describe('on every other screen', () => {
  const show = () => render(createElement(FirstWeekPrompt), { wrapper });
  it('offers the way back until it is done or put away', async () => {
    show();
    const link = await screen.findByTestId('first-week-prompt');
    expect(link.textContent).toBe('Continue your first week (2 of 5 done)');
    cleanup();
    state.path = '/first-week';
    show();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('first-week-prompt')).toBeNull();
  });
  it('shows nothing about another business', async () => {
    request.mockImplementation(async () => Response.json(overview({ organizationId: 'org-2' })));
    show();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.queryByTestId('first-week-prompt')).toBeNull();
  });
  it('sends an answer once, and lets them skip', async () => {
    const question = { key: 'start', title: 'What nearly stopped you?', noteLabel: 'Anything to add? (optional)', choices: [{ key: 'ideas', label: 'Ideas' }], noteLength: 500 };
    for (const [press, body] of [
      [['Ideas', 'Send'], { question: 'start', choice: 'ideas', note: '', organizationId: 'org-1' }],
      [['Skip'], { question: 'start', organizationId: 'org-1' }],
    ] as const) {
      request.mockReset();
      request.mockImplementation(async (_path: string, init?: RequestInit) => Response.json(overview({ question: init ? null : question })));
      show();
      await screen.findByText('What nearly stopped you?');
      for (const name of press) fireEvent.click(screen.getByRole('button', { name }));
      await waitFor(() => expect(screen.queryByTestId('first-week-question')).toBeNull());
      const sent = request.mock.calls.filter(([, init]) => init);
      expect(sent.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual([['/ours/first-week/answers', body]]);
      cleanup();
    }
  });
  it('does not ask over the plan screen', async () => {
    state.path = '/plan';
    const question = { key: 'stay', title: 'Why did you stay?', noteLabel: 'Anything to add? (optional)', choices: [], noteLength: 500 };
    request.mockImplementation(async () => Response.json(overview({ question })));
    show();
    await screen.findByTestId('first-week-prompt');
    expect(screen.queryByTestId('first-week-question')).toBeNull();
  });
  it('asks how they heard of us on the other screens, not over the guide', async () => {
    const question = { key: 'heard', title: 'How did you hear about us?', noteLabel: 'Which business, website or place? (optional)', choices: [], noteLength: 500 };
    request.mockImplementation(async () => Response.json(overview({ question })));
    for (const [path, shown] of [['/launches', true], ['/first-week', false]] as const) {
      state.path = path;
      show();
      await screen.findByRole('link', { name: /Help/ });
      expect(!!screen.queryByTestId('first-week-question')).toBe(shown);
      cleanup();
    }
  });
  it('keeps the question when an answer cannot be saved', async () => {
    const question = { key: 'stay', title: 'Why did you stay?', noteLabel: 'Anything to add? (optional)', choices: [{ key: 'time', label: 'Time' }], noteLength: 500 };
    request.mockImplementation(async (_path: string, init?: RequestInit) =>
      init ? new Response('', { status: 500 }) : Response.json(overview({ question })));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('try again'), 'warning'));
    expect(screen.getByTestId('first-week-question')).toBeTruthy();
  });
});

describe('links from our emails', () => {
  it('come back to First week after signing in, and nowhere else', () => {
    const login = (path: string) => checkoutLogin(new URL('https://app.example.test' + path) as any)?.toString() ?? null;
    expect(login('/first-week?returnUrl=https://other.example')).toBe('https://app.example.test/auth/login?returnUrl=%2Ffirst-week');
    expect(isCheckoutReturn('/first-week')).toBe(true);
    for (const path of ['/first-week/other', '/first-weekly', '//first-week']) expect(isCheckoutReturn(path)).toBe(false);
  });
  it('stop reminders only when the button is pressed', async () => {
    const stop = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', stop);
    render(createElement(StopReminders, { token: 'a.b', backendUrl: 'https://app.example.test/api', contactEmail: 'help@example.test' }));
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stop reminders' }));
    await screen.findByTestId('reminders-stopped');
    expect(stop).toHaveBeenCalledWith('https://app.example.test/api/ours/stop-reminders?t=a.b', { method: 'POST' });
  });
  it('let you try again unless the link itself is wrong', async () => {
    const stop = vi.fn();
    vi.stubGlobal('fetch', stop);
    render(createElement(StopReminders, { token: 'a.b', backendUrl: '', contactEmail: 'help@example.test' }));
    for (const failure of [() => Promise.reject(new Error('offline')), async () => new Response('', { status: 500 })]) {
      stop.mockImplementation(failure);
      fireEvent.click(screen.getByRole('button', { name: 'Stop reminders' }));
      await screen.findByText(/Please try again/);
      await screen.findByRole('button', { name: 'Stop reminders' });
    }
    stop.mockImplementation(async () => new Response('', { status: 400 }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop reminders' }));
    await screen.findByTestId('reminders-not-stopped');
  });
});
