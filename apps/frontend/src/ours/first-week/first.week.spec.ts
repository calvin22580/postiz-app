// @vitest-environment jsdom
// OURS (2026-12-22): the guided first week's screens: the starter posts, the
// way back after connecting a channel, the footer line and the questions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANNEL_NEEDS, missingFields, starterContent, starterLines, STARTERS } from './first.week.content';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { FirstWeekPage } from './first.week.page';
import { tradeStarter, withoutUnfinished } from './trade.posts';
import trades from './trade.posts.json';
import { PhotosFirst } from './first.week.photos';
import { FirstWeekPrompt } from './first.week.prompt';
import { Help, HELP_PAGES, HelpKey } from './help.pages';
import { rememberConnect, useFirstWeekArrival } from './first.week.return';
import { StopReminders } from './stop.reminders';
import { checkoutLogin, isCheckoutReturn } from '../sign-in/checkout.return';
import { REFUND_DAYS, trialReminders } from '@gitroom/nestjs-libraries/ours/plans/autumn/agreement';
import { STANDARD_TRIAL_DAYS } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';

const router = { push: vi.fn(), replace: vi.fn() };
const request = vi.fn();
const toast = vi.fn();
const state = { role: 'SUPERADMIN', path: '/launches' };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => state.path, useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ orgId: 'org-1', role: state.role }),
}));
// the page's editor, opened by the test itself
const modal = { openModal: vi.fn(), closeAll: vi.fn() };
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => modal }));
vi.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({ AddEditModal: () => null }));
vi.mock('@gitroom/frontend/components/launches/add.provider.component', () => ({ AddProviderComponent: () => null, CustomVariables: () => null }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({ data: [{ id: 'page-1' }], mutate: vi.fn() }),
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

describe('posts for a line of work', () => {
  const trade = { slug: 'pubs', name: 'Pubs', group: 'Food', posts: [] };
  const special = tradeStarter(trade, [
    'Special', 'This week’s special is [dish]. It’s on from [day] to [day]. [How to book]. See you soon!', 'The dish', 'Tuesday', 'Prices',
  ]);
  const values = { 'gap-0': 'pie & mash', 'gap-1': 'Friday', 'gap-2': 'Sunday', 'gap-3': 'Call us!' };
  it('asks for each gap where it stands, a repeated one twice', () => {
    expect(special.fields.map(({ label }) => label)).toEqual(['dish', 'day', 'day', 'How to book']);
    expect(special.sentences).toHaveLength(4);
    expect(missingFields(special, { 'gap-1': 'Friday' })).toEqual(['gap-0', 'gap-2', 'gap-3']);
    expect(starterLines(special, values)).toEqual([
      'This week’s special is pie & mash. It’s on from Friday to Sunday. Call us! See you soon!',
    ]);
  });
  it('can leave out the sentences with a gap left', () => {
    const missing = missingFields(special, { 'gap-0': 'pie', 'gap-1': 'Friday' });
    const shorter = withoutUnfinished(special, missing)!;
    expect(missingFields(shorter, { 'gap-0': 'pie' })).toEqual([]);
    expect(starterContent(shorter, { 'gap-0': 'pie' })).toBe('<p>This week’s special is pie. See you soon!</p>');
    const only = tradeStarter(trade, ['Hours', 'We’re open on [day].', '', '', '']);
    expect(withoutUnfinished(only, ['gap-0'])).toBeNull();
  });
  it('never opens the editor with a bracket or an odd full stop', () => {
    for (const t of trades) for (const post of t.posts) for (const words of ['Ours!', 'Is it?', 'It is.', 'ours']) {
      const starter = tradeStarter(t, post);
      expect(starter.fields.length, post[0]).toBeGreaterThan(0);
      const [text] = starterLines(starter, Object.fromEntries(starter.fields.map(({ key }) => [key, words])));
      expect(text, post[0]).not.toMatch(/[[\]…]|[!?.]\.|\?\?|undefined/);
    }
  });
});

describe('sending photos instead of writing', () => {
  const channel = { id: 'page', name: 'Brook Lane Bakery', identifier: 'facebook', why: null as string | null };
  const shown = async (photos: object) => {
    request.mockImplementation(async () => Response.json(photos));
    render(createElement(PhotosFirst), { wrapper });
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ours/photo-posts'));
    await new Promise((resolve) => setTimeout(resolve));
    return screen.queryByTestId('first-week-photos');
  };
  it('is offered with a channel that can take the posts', async () => {
    const offer = await shown({ on: true, organizationId: 'org-1', channels: [{ ...channel, why: 'Connect it again.' }, channel], batches: [] });
    expect(offer?.textContent).toBe('Send your photos and we write the posts.');
    expect(screen.getByRole('link', { name: 'Send your photos' }).getAttribute('href')).toBe('/photo-posts');
  });
  it('is left out while it is off, or no channel can take them', async () => {
    expect(await shown({ on: false })).toBeNull();
    cleanup();
    request.mockClear();
    expect(await shown({ on: true, organizationId: 'org-1', channels: [{ ...channel, why: 'Connect it again.' }], batches: [] })).toBeNull();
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

describe('after the editor', () => {
  const server = { scheduled: false };
  // the first post's editor, as the page opened it
  const editor = async () => {
    server.scheduled = false;
    state.path = '/first-week';
    request.mockImplementation(async (path: string) => Response.json(path === '/posts/find-slot'
      ? { date: '2026-12-28T09:00:00' }
      : overview({
        steps: { trial: true, channel: true, post: server.scheduled, published: false, week: false },
        channels: [{ id: 'page-1', name: 'Shop', identifier: 'facebook', state: 'ready' }],
      })));
    render(createElement(FirstWeekPage), { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Start with an empty post' }));
    await waitFor(() => expect(modal.openModal).toHaveBeenCalled());
    return modal.openModal.mock.calls[0][0].children.props;
  };
  const done = () => screen.getByTestId('first-week-step-3').dataset.done;

  it('moves on once the post is scheduled', async () => {
    const { mutate, onClose } = await editor();
    server.scheduled = true;
    act(() => { mutate(); onClose(); });
    await waitFor(() => expect(document.activeElement?.id).toBe('first-week-4'));
    expect(done()).toBe('true');
  });
  it('stays on the first post when the save was never confirmed and isn’t there', async () => {
    const { mutate, onClose } = await editor();
    act(() => mutate());
    act(() => onClose());
    await waitFor(() => expect(document.activeElement?.id).toBe('first-week-3'));
    expect(done()).toBe('false');
  });
  it('shows a post whose answer came after the editor closed', async () => {
    const { mutate, onClose } = await editor();
    act(() => mutate());
    act(() => onClose());
    await waitFor(() => expect(document.activeElement?.id).toBe('first-week-3'));
    server.scheduled = true;
    act(() => mutate());
    await waitFor(() => expect(done()).toBe('true'));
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
  it('waits for the free trial to start', async () => {
    const steps = { trial: false, channel: false, post: false, published: false, week: false };
    request.mockImplementation(async () => Response.json(overview({ plan: 'none', steps })));
    show();
    await waitFor(() => expect(request).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('first-week-prompt')).toBeNull();
    cleanup();
    // a trial that ended, or a payment that failed, still has a week to finish
    for (const plan of ['over', 'unpaid']) {
      request.mockImplementation(async () => Response.json(overview({ plan, steps })));
      show();
      expect(await screen.findByTestId('first-week-prompt')).toBeTruthy();
      cleanup();
    }
  });
  it('shows on the next screen after the free trial has started', async () => {
    state.path = '/plan';
    const steps = { trial: false, channel: false, post: false, published: false, week: false };
    request.mockImplementation(async () => Response.json(overview({ plan: 'none', steps })));
    const { rerender } = show();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(request).toHaveBeenCalledTimes(1);
    request.mockImplementation(async () => Response.json(overview({ plan: 'on', steps: { ...steps, trial: true } })));
    state.path = '/media';
    rerender(createElement(FirstWeekPrompt));
    expect((await screen.findByTestId('first-week-prompt')).textContent).toBe('Continue your first week (1 of 5 done)');
    // nothing more to look for once it has
    state.path = '/settings';
    rerender(createElement(FirstWeekPrompt));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('shows nothing about another business', async () => {
    request.mockImplementation(async () => Response.json(overview({ organizationId: 'org-2' })));
    show();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.queryByTestId('first-week-prompt')).toBeNull();
  });
  it('sends an answer once, and lets them skip', async () => {
    const question = { key: 'start', title: 'What nearly stopped you?', choices: [{ key: 'ideas', label: 'Ideas' }], noteLength: 500 };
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
  it.each(['/plan', '/settings'])('does not ask over %s', async (path) => {
    state.path = path;
    const question = { key: 'stay', title: 'Why did you stay?', choices: [], noteLength: 500 };
    request.mockImplementation(async () => Response.json(overview({ question })));
    show();
    await screen.findByTestId('first-week-prompt');
    expect(screen.queryByTestId('first-week-question')).toBeNull();
  });
  it('keeps the question when an answer cannot be saved', async () => {
    const question = { key: 'stay', title: 'Why did you stay?', choices: [{ key: 'time', label: 'Time' }], noteLength: 500 };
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

// OURS (2026-12-25)
describe('help with the trial, refunds and deleting an account', () => {
  const read = (page: HelpKey) => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    vi.stubEnv('OURS_FIRST_WEEK_FROM', '2026-12-25');
    return render(createElement(Help, { page })).container.textContent!.replace(/\s+/g, ' ');
  };
  const source = (path: string) => readFileSync(join(__dirname, path), 'utf8');
  afterEach(() => vi.unstubAllEnvs());

  it('gives the same days as the plan screen and its emails', () => {
    const trial = read('trial');
    expect(trial).toContain(`The trial lasts ${STANDARD_TRIAL_DAYS} days`);
    const { first, last } = trialReminders(STANDARD_TRIAL_DAYS).last;
    expect(trial).toContain(`a reminder ${first} to ${last} days before the first payment`);
    expect(trial).toContain(`${REFUND_DAYS} days after your first payment`);
    const cancel = read('cancel');
    expect(cancel).toContain(`In the ${REFUND_DAYS} days after your first payment`);
    // every other number of days there is the later refund's, as in the terms
    expect([...new Set(cancel.match(/\d+(?=[ -]days?)/g))].map(Number)).toEqual([REFUND_DAYS, 120]);
    expect(source('../legal/terms.of.service.tsx')).toMatch(/ask within\s+120 days of your last payment/);
  });
  it('names buttons as the screens do', () => {
    const cancel = read('cancel');
    const plan = source('../plans/autumn.plan.tsx');
    for (const label of ['Cancel plan', 'Cancel my plan', 'Cancel for a full refund', 'Cancel and refund me', 'Keep my plan']) {
      expect(cancel).toContain(label);
      expect(plan).toContain(label);
    }
    expect(read('trial')).toContain('Card and billing details');
    expect(plan).toContain('Card and billing details');
    const account = read('account');
    for (const label of ['Delete Account', 'Yes, delete my account']) {
      expect(account).toContain(label);
      expect(source('../../components/settings/delete-account.component.tsx')).toContain(`'${label}'`);
    }
    expect(account).toContain('Check again');
    expect(source('../account/deletion.billing.tsx')).toContain('Check again');
  });
  it('covers paying by the year and moving only once the terms do', () => {
    vi.stubEnv('NEXT_PUBLIC_LEGAL_BIGGER_PLANS', 'false');
    for (const page of ['trial', 'cancel'] as const) expect(read(page)).not.toMatch(/year|bigger plan|change plan/);
    cleanup();
    vi.stubEnv('NEXT_PUBLIC_LEGAL_BIGGER_PLANS', 'true');
    const { first, last } = trialReminders(STANDARD_TRIAL_DAYS).early;
    expect(read('trial')).toContain(`an earlier one, ${first} to ${last} days before it`);
    expect(read('trial')).toContain('You can’t change plan during the trial');
    const cancel = read('cancel');
    for (const button of ['Stay on', 'Keep paying']) {
      expect(cancel).toContain(button);
      expect(source('../plans/autumn.offers.tsx')).toContain(button);
    }
    expect(cancel).toContain('We also refund what we took off the year');
    expect(cancel).toContain('each time you pay for a year');
    expect(cancel).toContain('If you pay by the month, you can also ask for a refund within 120 days');
    expect(cancel).toContain('We’ll put you back on the plan you had and refund what you paid to move');
  });
  // the First week step, both help pages and what the app really asks Facebook for
  it('says what Facebook is asked for, and covers every permission', async () => {
    for (const [page, provider] of [['facebook', new FacebookProvider()], ['instagram', new InstagramProvider()]] as const) {
      expect(CHANNEL_NEEDS[page].allows?.join(' ')).toContain('We never see it.');
      expect(read(page)).toContain('What Facebook asks you to allow, and why');
      // a new one needs a line on the pages first
      expect(provider.scopes.filter((scope) => !/^(pages_show_list|business_management|pages_manage_posts|pages_manage_engagement|pages_read_engagement|read_insights|instagram_basic|instagram_content_publish|instagram_manage_comments|instagram_manage_insights)$/.test(scope))).toEqual([]);
    }
  });
  // the price and the dates are on Plan and usage, which knows them
  it('says no price, and its links between pages work', () => {
    const pages = Object.values(HELP_PAGES).map(({ path }) => path as string);
    for (const page of Object.keys(HELP_PAGES) as HelpKey[]) {
      expect(read(page)).not.toMatch(/[£€$]\d/);
      for (const link of document.querySelectorAll('a[href^="/help-"]')) {
        const [path, id] = link.getAttribute('href')!.split('#');
        expect(pages).toContain(path);
        if (!id) continue;
        const { container } = render(createElement(Help, { page: Object.keys(HELP_PAGES)[pages.indexOf(path)] as HelpKey }));
        expect(container.querySelector(`#${id}`)).not.toBeNull();
      }
      cleanup();
    }
  });
});
