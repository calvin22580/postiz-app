// @vitest-environment jsdom
// OURS (2026-12-15): run the editor save hook against fictional responses.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flushSync } from 'react-dom';
import { Fragment, createElement } from 'react';
import dayjs from 'dayjs';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCalendarSave } from './use.calendar.save';
import { Action, Loaded, Save, channelSaves } from './calendar.save';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { calendarReloading, cardHeld } from './calendar.hold';
import { customFetch } from '@gitroom/helpers/utils/custom.fetch.func';
import { watchAnswers } from './calendar.answer';
import { setSent } from '@gitroom/frontend/ours/editor/kept.post';

const request = vi.fn();
const toast = vi.fn();
const decide = vi.fn();
let account = { id: 'owner', orgId: 'shop' };
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useDecisionModal: () => ({ open: decide }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => account }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/ours/editor/kept.post', () => ({ setSent: vi.fn() }));
// the organisation's channel list; empty until loaded, so the editor's own channels label them
let listed: unknown[] = [];
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({ data: listed }),
}));

const channel = (id: string, assistant: boolean): Loaded => ({
  integration: id, group: id + '-group',
  posts: [{ id: id + '-root', updatedAt: '2026-12-15T12:00:00Z', creationMethod: assistant ? 'MCP' : 'WEB' }],
  ...(assistant ? { calendarCheck: id + '-check' } : {}),
});
const first = channel('first', true);
const second = channel('second', false);
const post = (id: string) => ({
  integration: { id }, group: id + '-group',
  settings: { audience: 'friends' }, automationId: 'welcome',
  value: [
    { id: id + '-root', content: 'Opening hours', delay: 0, image: [{ path: '/image', alt: 'Sign' }] },
    { id: id + '-reply', content: 'Find us here', delay: 20, image: [] },
  ],
});
const input = () => ({
  type: 'schedule' as const, date: '2099-01-01T10:00:00', shortLink: false, tags: [] as string[],
  posts: [post('first'), post('second')],
});
const split = (id: string) => id === 'first' ? 'update' : 'schedule';
const success = (...ids: string[]) => Response.json(ids.map(integration => ({ integration, postId: integration + '-root' })));
const failure = (status: number) => Response.json({ message: 'Refused' }, { status });
const earlier = (savedIntegrationIds?: unknown) =>
  Response.json({ calendarAlreadySaved: true, savedIntegrationIds, message: 'Earlier commit' }, { status: 409 });
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const writes = () => request.mock.calls.filter(([url]) => url === '/posts').map(([, init]) => JSON.parse(init.body));
const named = [{ id: 'first', name: 'Shop' }, { id: 'second', name: 'Cafe' }, { id: 'third', name: 'Market' }];
let integrations: { id: string; name: string; identifier?: string }[] = named;

function editor(opened: Loaded & { siblings?: Loaded[] } = { ...first, siblings: [second] }, prefilled = false) {
  const loading = vi.fn();
  const refresh = vi.fn();
  const read = vi.fn(async () => 'initial');
  const hook = renderHook(({ load }) =>
    useCalendarSave(load, integrations, loading, refresh, read, prefilled),
    { initialProps: { load: opened } });
  const save = async (data: Save = input(), action: (id: string) => Action = split) => {
    let complete = false;
    await act(async () => hook.result.current.run(async () => {
      loading(true);
      hook.result.current.capture('initial');
      complete = await hook.result.current.save(data, action);
    }));
    return complete;
  };
  const check = async () => {
    const view = render(hook.result.current.notice);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check before retrying' })); });
    view.unmount();
  };
  return { ...hook, save, loading, refresh, read, check };
}

const store = useLaunchStore.getState();
beforeEach(() => {
  useLaunchStore.setState(store, true);
  vi.resetAllMocks();
  account = { id: 'owner', orgId: 'shop' };
  integrations = named;
  listed = [];
});
afterEach(async () => {
  vi.unstubAllGlobals();
  cleanup();
  // Lets go of calendar cards a test's save left held for the reload.
  calendarReloading(Promise.resolve());
  await new Promise(resolve => setTimeout(resolve, 0));
});

describe('Calendar retry', () => {
  // Kept and offered back later, a post that may have gone out could go twice.
  it.each([
    ['refused', () => failure(402), false],
    ['unanswered', () => failure(504), true],
    ['partly saved', () => earlier(['first']), true],
  ] as const)('tells the kept post whether a %s save may have been sent', async (_name, answer, may) => {
    const ui = editor({ integration: '', posts: [] });
    expect(setSent).not.toHaveBeenCalled();
    request.mockImplementationOnce(async () => {
      expect(setSent).toHaveBeenLastCalledWith(true);
      return answer();
    });
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    expect(setSent).toHaveBeenLastCalledWith(may);
  });
  it('never offers back a post whose answer was lost, also once the owner has checked', async () => {
    const ui = editor({ integration: '', posts: [] });
    request.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce(failure(402));
    decide.mockResolvedValue(true);
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    await ui.check();
    expect(setSent).toHaveBeenLastCalledWith(true);
    // the open editor can still try again, and a refusal then changes nothing
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    expect(writes()).toHaveLength(2);
    expect(setSent).toHaveBeenLastCalledWith(true);
  });

  it.each(['new', 'duplicate', 'chat', 'stored'])('keeps one ID through lost and late %s saves, without accepting amended content', async source => {
    const ui = editor(source === 'stored' ? first : source === 'chat'
      ? { integration: 'first', group: 'local', posts: [{ id: 'local' }] }
      : { integration: '', posts: [] }, source === 'duplicate' || source === 'chat');
    const single = { ...input(), posts: [post('first')] };
    const initial = JSON.stringify(single);
    request.mockRejectedValueOnce(new Error('Connection lost'));
    if (source === 'stored') request.mockResolvedValueOnce(Response.json(first));
    request.mockResolvedValueOnce(failure(504));
    if (source === 'stored') request.mockResolvedValueOnce(Response.json(first));
    request.mockResolvedValueOnce(earlier());
    decide.mockResolvedValue(true);
    expect(await ui.save(single, () => 'now')).toBe(false);
    expect(JSON.stringify(single)).toBe(initial);
    const sent = writes()[0].posts[0];
    expect(sent.calendarSaveId).toMatch(uuidV4);
    expect(JSON.stringify(writes()[0]).match(/calendarSaveId/g)).toHaveLength(1);
    await ui.check();
    single.posts[0].value[0].content = 'Amended';
    single.posts[0].value[0].id = 'regenerated';
    single.posts[0].value[1].id = 'another-reply';
    if (source !== 'stored') single.posts[0].group = 'another-local-group';
    single.date = '2099-03-15T09:00:00';
    expect(await ui.save(single, () => 'draft')).toBe(false);
    await ui.check();
    expect(await ui.save(single, () => 'schedule')).toBe(false);
    expect(ui.result.current.pending('first')).toBe(false);
    const notice = render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toMatch(/^An earlier save went through for Shop.*reopen/);
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    notice.unmount();
    expect(await ui.save(single, () => 'schedule')).toBe(false);
    expect(writes().map(w => w.type)).toEqual(['now', 'draft', 'schedule']);
    expect(writes().map(w => w.posts[0].calendarSaveId)).toEqual(Array(3).fill(sent.calendarSaveId));
    expect(writes()[2].posts[0].value[0].content).toBe('Amended');
    expect(writes()[2].posts[0].calendarCheck).toBe(source === 'stored' ? first.calendarCheck : undefined);
    if (source === 'chat') expect(ui.refresh).not.toHaveBeenCalled();
    render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Shop (earlier save)');
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    expect(ui.loading).toHaveBeenLastCalledWith(false);
  });

  it('follows the integration when channel order and checklist choices change on a retry', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(failure(504))
      .mockResolvedValueOnce(Response.json(first)).mockResolvedValueOnce(Response.json(second))
      .mockResolvedValueOnce(success('second')).mockResolvedValueOnce(success('first'));
    const data = input();
    await ui.save(data, () => 'schedule');
    const [a, b] = writes()[0].posts;
    await ui.check();
    data.posts.reverse();
    expect(await ui.save(data, id => id === 'first' ? 'draft' : 'schedule')).toBe(true);
    expect(writes().slice(1).map(w => [w.type, w.posts[0].calendarSaveId])).toEqual([
      ['schedule', b.calendarSaveId], ['draft', a.calendarSaveId],
    ]);
  });

  it.each(['schedule', 'now'] as const)('retries the full %s selection together after a refusal', async type => {
    const ui = editor();
    request.mockResolvedValueOnce(failure(403))
      .mockResolvedValueOnce(Response.json(first)).mockResolvedValueOnce(Response.json(second))
      .mockResolvedValueOnce(failure(403));
    expect(await ui.save(input(), () => type)).toBe(false);
    await ui.check();
    expect(await ui.save(input(), () => type)).toBe(false);
    const [initial, retry] = writes();
    expect(writes()).toHaveLength(2);
    expect(initial.posts).toHaveLength(2);
    expect(retry).toEqual(initial);
  });

  it.each(['together', 'split'] as const)('treats a sign-out on a %s save as refused, asks nothing more and lets the owner retry', async mode => {
    // The auth middleware refuses a 401 before any channel is written, with an empty body.
    const ui = editor();
    const signedOut = () => new Response(null, { status: 401, headers: { logout: 'true' } });
    if (mode === 'split') request.mockResolvedValueOnce(success('first'));
    request.mockResolvedValueOnce(signedOut());
    expect(await ui.save(input(), mode === 'split' ? split : () => 'schedule')).toBe(false);
    expect(ui.refresh).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledOnce();
    expect(toast.mock.calls[0][0]).toMatch(/^You’ve been signed out, so these changes weren’t saved\./);
    expect(toast.mock.calls[0][0]).not.toContain('may already be saved');
    const notice = render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).not.toContain('Unconfirmed');
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    notice.unmount();
    request.mockResolvedValueOnce(success(...(mode === 'split' ? ['second'] : ['first', 'second'])));
    expect(await ui.save(input(), mode === 'split' ? split : () => 'schedule')).toBe(true);
    expect(writes()).toHaveLength(mode === 'split' ? 3 : 2);
    expect(decide).not.toHaveBeenCalled();
  });

  it('lets the owner retry with fewer channels at once after a plan limit refusal made before any write', async () => {
    const ui = editor({ integration: '', posts: [] });
    const message = 'You don’t have enough scheduled posts left for all these channels. Choose fewer channels or check Plan and usage.';
    request.mockResolvedValueOnce(Response.json({ statusCode: 403, message, calendarRefused: true }, { status: 403 }))
      .mockResolvedValueOnce(success('first'));
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    const notice = render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.getByRole('alert').textContent).not.toContain('Unconfirmed');
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    notice.unmount();
    const fewer = { ...input(), posts: [post('first')] };
    expect(await ui.save(fewer, () => 'schedule')).toBe(true);
    expect(writes().map(w => w.posts.map((p: { integration: { id: string } }) => p.integration.id)))
      .toEqual([['first', 'second'], ['first']]);
  });

  it('still asks to check after an unmarked 403 for several channels', async () => {
    const ui = editor({ integration: '', posts: [] });
    request.mockResolvedValueOnce(Response.json({ message: 'Refused', calendarRefused: false }, { status: 403 }));
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Unconfirmed');
    expect(screen.getByRole('button', { name: 'Check before retrying' })).toBeTruthy();
    expect(await ui.save({ ...input(), posts: [post('first')] }, () => 'schedule')).toBe(false);
    expect(writes()).toHaveLength(1);
  });

  it('keeps a new pair linked on retry and accepts complete receipts in either order', async () => {
    const ui = editor({ integration: '', posts: [] });
    request.mockResolvedValueOnce(failure(503)).mockResolvedValueOnce(success('second', 'first'));
    decide.mockResolvedValueOnce(true);
    await ui.save(input(), () => 'schedule');
    await ui.check();
    expect(await ui.save(input(), () => 'schedule')).toBe(true);
    expect(writes()).toHaveLength(2);
    expect(writes()[1].posts).toEqual(writes()[0].posts);
  });

  it('checks the unnamed channel after a grouped conflict and asks before saving it', async () => {
    const ui = editor();
    const schedule = () => 'schedule' as const;
    request.mockResolvedValueOnce(failure(504))
      .mockResolvedValueOnce(Response.json(first)).mockResolvedValueOnce(Response.json(second))
      .mockResolvedValueOnce(earlier(['first']))
      .mockResolvedValueOnce(Response.json(second)).mockResolvedValueOnce(success('second'));
    const data = input();
    await ui.save(data, schedule);
    const [a, b] = writes()[0].posts;
    expect(a.calendarSaveId).toMatch(uuidV4);
    expect(b.calendarSaveId).toMatch(uuidV4);
    expect(a.calendarSaveId).not.toBe(b.calendarSaveId);
    await ui.check();
    data.posts[0].value[0].content = 'Keep this edit open';
    expect(await ui.save(data, schedule)).toBe(false);
    expect(toast).toHaveBeenLastCalledWith(expect.stringMatching(/earlier save.*Shop.*reopen/), 'warning');
    expect(ui.result.current.pending('first')).toBe(false);
    expect(ui.result.current.pending('second')).toBe(true);
    expect(await ui.save(data, schedule)).toBe(false);
    await ui.check();
    expect(request.mock.calls.at(-1)?.[0]).toBe('/posts/group/second-group');
    expect(writes()).toHaveLength(2);
    decide.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await ui.save(data, schedule)).toBe(false);
    expect(writes()).toHaveLength(2);
    data.posts[1].value[0].content = 'Corrected';
    expect(await ui.save(data, () => 'draft')).toBe(false);
    expect(writes().map(w => w.posts.map((p: any) => p.calendarSaveId))).toEqual([
      [a.calendarSaveId, b.calendarSaveId], [a.calendarSaveId, b.calendarSaveId], [b.calendarSaveId],
    ]);
    expect(writes()[2].type).toBe('draft');
    expect(writes()[2].posts[0].value[0].content).toBe('Corrected');
    expect(await ui.save(data, schedule)).toBe(false);
    expect(writes()).toHaveLength(3);
  });

  it('reconciles only unnamed new channels and keeps both together with explicit consent', async () => {
    const ui = editor({ integration: '', posts: [] });
    const data = input();
    data.posts.push(post('third'));
    request.mockResolvedValueOnce(earlier(['second'])).mockResolvedValueOnce(success('third', 'first'));
    decide.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await ui.save(data, () => 'now');
    await ui.check();
    expect(decide.mock.calls[0][0].description).toContain('Shop, Market');
    expect(decide.mock.calls[0][0].description).not.toContain('Cafe');
    expect(await ui.save(data, () => 'schedule')).toBe(false);
    expect(writes()).toHaveLength(1);
    expect(decide.mock.calls[1][0].approveLabel).toBe('Save remaining only');
    expect(await ui.save(data, () => 'schedule')).toBe(false);
    expect(writes()).toHaveLength(2);
    const [a, , c] = writes()[0].posts;
    expect(writes()[1].posts).toEqual([a, c]);
    expect(writes()[1].type).toBe('schedule');
    expect(await ui.save(data, () => 'now')).toBe(false);
    expect(writes()).toHaveLength(2);
  });

  it('never reuses a changed assistant version after another channel is confirmed', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(earlier(['second']))
      .mockResolvedValueOnce(Response.json({ ...first, calendarCheck: 'different' }));
    await ui.save(input(), () => 'now');
    await ui.check();
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    expect(writes()).toHaveLength(1);
    expect(decide).not.toHaveBeenCalled();
    render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Original version changed or unavailable — Shop');
  });

  it('holds all named saves without accepting the current wording or action', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(earlier(['second', 'first']));
    expect(await ui.save(input(), () => 'now')).toBe(false);
    expect(await ui.save(input(), () => 'draft')).toBe(false);
    expect(writes()).toHaveLength(1);
    render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Cafe (earlier save), Shop (earlier save)');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([undefined, null, 'first', [], ['first', 'first'], ['first', 2], ['first', 'third']]
    .map(ids => ({ ids })))('keeps ambiguous batch attribution unconfirmed ($ids)', async ({ ids }) => {
    const ui = editor();
    request.mockResolvedValueOnce(earlier(ids));
    await ui.save(input(), () => 'draft');
    await ui.save(input(), () => 'draft');
    expect(writes()).toHaveLength(1);
    render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Unconfirmed — Shop, Cafe');
  });

  it('does not attribute a named conflict to a different action in the same editor', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(earlier(['second']));
    await ui.save();
    expect(writes()).toHaveLength(1);
    render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Unconfirmed — Shop');
    expect(screen.getByRole('alert').textContent).toContain('Still to save — Cafe');
  });

  // QA R10-003: two Sandbox channels called Fog Blue were both named
  // "Fog Blue" in the alert; the channel picker shows the second as "Fog Blue (2)"
  describe('names channels of the same name as the channel picker does', () => {
    const fog = [
      { id: 'first', name: 'Fog Blue', identifier: 'sandbox' },
      { id: 'second', name: 'Fog Blue', identifier: 'sandbox' },
      { id: 'third', name: 'Fog Blue (2)', identifier: 'sandbox' },
    ];
    const refusal = () => Response.json({ message: 'Choose a time that has not passed.', calendarRefused: true }, { status: 400 });

    it.each([
      ['the editor was given every channel', fog, []],
      ['only the list has every channel', fog.slice(0, 2), fog],
    ])('when %s', async (_, given, list) => {
      integrations = given;
      listed = list;
      const ui = editor({ integration: '', posts: [] });
      request.mockResolvedValueOnce(refusal());
      expect(await ui.save(input(), () => 'schedule')).toBe(false);
      render(ui.result.current.notice);
      expect(screen.getByRole('alert').textContent).toContain('Still to save — Fog Blue, Fog Blue (3).');
    });
  });

  it('uses secure random bytes without randomUUID and retains the ID when randomness becomes unavailable', async () => {
    const ui = editor(first);
    const single = { ...input(), posts: [post('first')] };
    const bytes = vi.fn((array: Uint8Array) => array.fill(0xab));
    vi.stubGlobal('crypto', { getRandomValues: bytes });
    request.mockResolvedValueOnce(failure(403)).mockResolvedValueOnce(success('first'));
    expect(await ui.save(single)).toBe(false);
    expect(bytes).toHaveBeenCalledOnce();
    vi.stubGlobal('crypto', {});
    expect(await ui.save(single)).toBe(true);
    expect(writes().map(w => w.posts[0].calendarSaveId)).toEqual(Array(2).fill('abababab-abab-4bab-abab-abababababab'));
    expect(await editor(first).save(single)).toBe(false);
    expect(writes()).toHaveLength(2);
  });

  it.each([true, false])('skips only the confirmed update, assistant first = %s', async assistant => {
    const ui = editor({ ...channel('first', assistant), siblings: [channel('second', !assistant)] });
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(403))
      .mockResolvedValueOnce(success('second'));
    expect(await ui.save()).toBe(false);
    expect(ui.refresh).toHaveBeenCalledOnce();
    expect(ui.loading).toHaveBeenLastCalledWith(false);
    const changed = input();
    changed.posts[1].value[0].content = 'New text';
    expect(await ui.save(changed)).toBe(true);
    expect(writes().map(w => w.type)).toEqual(['update', 'schedule', 'schedule']);
    expect(writes()[0].posts[0].calendarCheck).toBe(assistant ? 'first-check' : undefined);
    expect(writes()[2].posts[0].calendarCheck).toBe(assistant ? undefined : 'second-check');
    expect(writes()[2].posts[0].value[0].content).toBe('New text');
  });

  // Review P1: the internal plugs of LinkedIn, LinkedIn Page and X can load
  // after the first batch landed. Their empty keys on a retry are not an
  // edit to the saved channel; turning a plug on or filling it still is.
  it.each([['empty plugs that loaded late', true], ['a plug turned on', false], ['a plug account picked', false], ['a plug delay', false], ['a plug field filled', false]] as const)('retries the outstanding channel after %s on a saved channel', async (change, saves) => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(403))
      .mockResolvedValueOnce(success('second'));
    expect(await ui.save()).toBe(false);
    const retry = input();
    const plug = {
      'plug--linkedin-add-comment--active': false, 'plug--linkedin-add-comment--integrations': [],
      'plug--linkedin-add-comment--delay': '0', 'plug--linkedin-add-comment--comment': '',
    };
    if (change === 'a plug turned on') plug['plug--linkedin-add-comment--active'] = true;
    if (change === 'a plug account picked') plug['plug--linkedin-add-comment--integrations'] = [{ id: 'third' }] as never;
    if (change === 'a plug delay') plug['plug--linkedin-add-comment--delay'] = '3600000';
    if (change === 'a plug field filled') plug['plug--linkedin-add-comment--comment'] = 'See you there';
    Object.assign(retry.posts[0].settings, plug);
    expect(await ui.save(retry)).toBe(saves);
    expect(writes().map(w => w.type)).toEqual(saves ? ['update', 'schedule', 'schedule'] : ['update', 'schedule']);
    expect(writes().flatMap(w => w.posts.map((p: any) => p.integration.id))).toEqual(saves ? ['first', 'second', 'second'] : ['first', 'second']);
    if (!saves) expect(toast).toHaveBeenLastCalledWith(expect.stringContaining('Changes to Shop won’t be saved here'), 'warning');
  });

  it('lets the owner pick another time at once after a refusal the server made before any write', async () => {
    const ui = editor({ integration: '', posts: [] });
    request.mockResolvedValueOnce(Response.json({ message: 'That time has already passed.', calendarRefused: true }, { status: 400 }))
      .mockResolvedValueOnce(success('first', 'second'));
    expect(await ui.save({ ...input(), date: '2020-01-01T10:00:00' }, () => 'schedule')).toBe(false);
    const notice = render(ui.result.current.notice);
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    notice.unmount();
    expect(await ui.save(input(), () => 'schedule')).toBe(true);
    expect(writes().map(w => w.date)).toEqual(['2020-01-01T10:00:00', '2099-01-01T10:00:00']);
  });

  it('lets the owner try again at once when the database was too busy to save anything', async () => {
    const ui = editor({ integration: '', posts: [] });
    const message = 'We couldn’t save that. Please try again.';
    request.mockResolvedValueOnce(Response.json({ statusCode: 503, message, calendarRefused: true }, { status: 503 }))
      .mockResolvedValueOnce(success('first', 'second'));
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    const notice = render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    notice.unmount();
    expect(await ui.save(input(), () => 'schedule')).toBe(true);
    // the same save, so it can't be stored twice
    expect(writes()[1].posts).toEqual(writes()[0].posts);
  });

  it('checks the original version after a pre-write 503, without replaying on check', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(503))
      .mockResolvedValueOnce(Response.json(second)).mockResolvedValueOnce(success('second'));
    await ui.save();
    await ui.save();
    expect(writes()).toHaveLength(2);
    await ui.check();
    expect(request.mock.calls[2][0]).toBe('/posts/group/second-group');
    expect(writes()).toHaveLength(2);
    expect(await ui.save()).toBe(true);
    expect(writes().map(w => w.type)).toEqual(['update', 'schedule', 'schedule']);
  });

  it('requires a deliberate pending-only choice for changes to a saved reply', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(403))
      .mockResolvedValueOnce(success('second'));
    await ui.save();
    const changed = input();
    changed.posts[0].value[1].content = 'New reply';
    decide.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await ui.save(changed)).toBe(false);
    expect(writes()).toHaveLength(2);
    expect(await ui.save(changed)).toBe(false);
    expect(writes().map(w => w.type)).toEqual(['update', 'schedule', 'schedule']);
    expect(toast).toHaveBeenLastCalledWith(expect.stringContaining('Unsaved changes remain for Shop'), 'warning');
  });

  it.each(['now', 'schedule', 'draft'] as const)('holds a mixed %s request even on a later 4xx', async type => {
    const ui = editor();
    request.mockResolvedValueOnce(failure(409)).mockResolvedValueOnce(failure(404))
      .mockResolvedValueOnce(Response.json(second)).mockResolvedValueOnce(success('second'));
    await ui.save(input(), () => type);
    await ui.save(input(), () => type);
    expect(writes()).toHaveLength(1);
    await ui.check();
    decide.mockResolvedValueOnce(true);
    expect(await ui.save(input(), () => type)).toBe(false);
    expect(writes()[1].posts.map((p: any) => p.integration.id)).toEqual(['second']);
    expect(writes()[1].type).toBe(type);
  });

  it.each(['lost', 'gateway', 'empty', 'wrong root', 'wrong channel', 'non-JSON'])('does not accept %s as confirmation or adopt a new check', async mode => {
    const ui = editor(first);
    const single = { ...input(), posts: [post('first')] };
    if (mode === 'lost') request.mockRejectedValueOnce(new Error('Disconnected'));
    else request.mockResolvedValueOnce(mode === 'gateway' ? failure(504) : mode === 'empty' ? success() :
      mode === 'wrong root' ? Response.json([{ integration: 'first', postId: 'other' }]) :
      mode === 'wrong channel' ? success('second') : new Response('error'));
    request.mockResolvedValueOnce(Response.json({ ...first, calendarCheck: 'different' }));
    expect(await ui.save(single)).toBe(false);
    expect(ui.refresh).toHaveBeenCalledOnce();
    expect(ui.loading).toHaveBeenLastCalledWith(false);
    await ui.check();
    expect(await ui.save(single)).toBe(false);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].posts[0].calendarCheck).toBe('first-check');
  });

  it('keeps the block through a failed read and a changed ordinary version', async () => {
    const ui = editor(second);
    const single = { ...input(), posts: [post('second')] };
    request.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(Response.json({ ...second, posts: [{ ...second.posts[0], updatedAt: 'new' }] }));
    await ui.save(single);
    await ui.check();
    await ui.save(single);
    await ui.check();
    expect(await ui.save(single)).toBe(false);
    expect(writes()).toHaveLength(1);
  });

  it.each(['new', 'duplicate', 'chat'])('requires manual reconciliation of a lost %s insert with no readable original', async source => {
    const ui = editor(source === 'chat'
      ? { integration: 'first', group: 'first-group', posts: [{ id: 'first-root' }] }
      : { integration: '', posts: [] }, source !== 'new');
    const single = { ...input(), posts: [post('first')] };
    request.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json([{ integration: 'first', postId: 'new' }]));
    decide.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await ui.save(single);
    await ui.check();
    await ui.save(single);
    await ui.check();
    expect(writes()).toHaveLength(1);
    expect(ui.refresh).toHaveBeenCalledTimes(source === 'chat' ? 0 : 1);
    expect(await ui.save(single)).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('keeps strict receipt identity for a stored ordinary group even when prefilled', async () => {
    const ui = editor(second, true);
    request.mockResolvedValueOnce(Response.json([{ integration: 'second', postId: 'different' }]));
    expect(await ui.save({ ...input(), posts: [post('second')] })).toBe(false);
    expect(ui.refresh).toHaveBeenCalledOnce();
  });

  it('keeps earlier opt-outs on retry without opting back into immediate publication', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(403));
    await ui.save(input(), id => id === 'first' ? 'schedule' : 'draft');
    const rows = [
      { id: 'first', checked: false, locked: false },
      { id: 'second', checked: true, locked: false },
    ];
    ui.result.current.restoreChoices('schedule', rows);
    expect(rows.map(row => row.checked)).toEqual([false, false]);
    expect(await ui.save({ ...input(), posts: [post('first')] })).toBe(false);
    expect(writes()).toHaveLength(2);
  });

  it('locks rapid submissions before awaiting and releases after a validation throw', async () => {
    const ui = editor();
    const work = vi.fn(async () => { throw new Error(); });
    await act(async () => {
      const run = ui.result.current.run;
      await Promise.all([run(work), run(work)]);
    });
    expect(work).toHaveBeenCalledOnce();
    expect(ui.loading).toHaveBeenLastCalledWith(false);
    await act(async () => ui.result.current.run(work));
    expect(work).toHaveBeenCalledTimes(2);
  });

  it.each(['workspace', 'user', 'group', 'check', 'unmount', 'typing', 'date', 'channel date', 'tags', 'repeat'])('stops before the next action after a change to %s', async change => {
    const ui = editor();
    request.mockImplementationOnce(async () => {
      if (change === 'unmount') ui.unmount();
      else if (change === 'typing') ui.read.mockResolvedValue('edited');
      else if (change === 'date') flushSync(() => useLaunchStore.setState({ date: dayjs('2099-02-01T10:00:00Z') }));
      else if (change === 'channel date') flushSync(() => useLaunchStore.setState({ channelDates: { second: dayjs('2099-02-01T10:00:00Z') } }));
      else if (change === 'tags') flushSync(() => useLaunchStore.setState({ tags: [{ value: 'offer', label: 'Offer' }] }));
      else if (change === 'repeat') flushSync(() => useLaunchStore.setState({ repeater: 7 }));
      else {
        if (change === 'workspace') account.orgId = 'other';
        if (change === 'user') account.id = 'other';
        const load = { ...first, siblings: [second] };
        if (change === 'check') load.calendarCheck = 'next';
        if (change === 'group') load.group = 'next';
        flushSync(() => ui.rerender({ load }));
      }
      return success('first');
    });
    expect(await ui.save()).toBe(false);
    expect(writes()).toHaveLength(1);
  });

  // QA R16-003: after a reload the shortlink preference and the channels'
  // link flags finish loading after a quick Update. Neither is an edit, but
  // the dates, tags and repeat the owner sets still stop the first write.
  it.each(['settings load', 'date', 'tags'])('compares a quick first Update after %s with the editor as it was at Update', async change => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(success('second'));
    let complete = false;
    await act(async () => ui.result.current.run(async () => {
      // The editor's Update callback closes over the render it was chosen in.
      const { capture, save } = ui.result.current;
      capture('initial');
      if (change === 'date') flushSync(() => useLaunchStore.setState({ date: dayjs('2099-02-01T10:00:00Z') }));
      else if (change === 'tags') flushSync(() => useLaunchStore.setState({ tags: [{ value: 'offer', label: 'Offer' }] }));
      else flushSync(() => useLaunchStore.setState({ stripLinks: { first: false, second: true } }));
      flushSync(() => ui.rerender({ load: { ...first, siblings: [second] } }));
      complete = await save(input(), split);
    }));
    const settled = change === 'settings load';
    expect(complete).toBe(settled);
    expect(writes().map(w => w.type)).toEqual(settled ? ['update', 'schedule'] : []);
    expect(toast).toHaveBeenCalledTimes(settled ? 0 : 1);
  });

  // Review P1: on LinkedIn, LinkedIn Page and X the internal plugs load after
  // a quick Update and register their empty defaults mid-save, before the
  // next batch or after the last write. Neither is an edit. A change to a
  // setting the channel had at Update, or to the text, still stops the save.
  it.each([['plugs that finished loading', true], ['a setting the channel had', false], ['the text', false]] as const)('compares %s mid-save with the editor at Update', async (change, settles) => {
    const ui = editor();
    const at = [
      { id: 'first', identifier: 'linkedin', values: [{ id: 'first-root', content: 'Opening hours' }], settings: { __type: 'linkedin', post_as_images_carousel: false } },
      { id: 'second', identifier: 'x', values: [{ id: 'second-root', content: 'Opening hours' }], settings: { __type: 'x', who_can_reply_post: 'everyone' } },
    ];
    const later = structuredClone(at) as { values: { content: string }[]; settings: Record<string, unknown> }[];
    if (change === 'plugs that finished loading') {
      Object.assign(later[0].settings, { 'plug--linkedin-add-comment--integrations': [], 'plug--linkedin-add-comment--delay': '0' });
      Object.assign(later[1].settings, { 'plug--x-autoplug--integrations': [], 'plug--x-autoplug--delay': '0' });
    } else if (change === 'a setting the channel had') later[1].settings.who_can_reply_post = 'following';
    else later[0].values[0].content = 'Opening hours from 9';
    // The settings land once the first batch is under way.
    ui.read.mockResolvedValueOnce(at as never).mockResolvedValue(later as never);
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(success('second'));
    let complete = false;
    await act(async () => ui.result.current.run(async () => {
      ui.result.current.capture(at);
      complete = await ui.result.current.save(input(), split);
    }));
    expect(complete).toBe(settles);
    expect(writes().map(w => w.type)).toEqual(settles ? ['update', 'schedule'] : ['update']);
    expect(toast).toHaveBeenCalledTimes(settles ? 0 : 1);
  });

  // QA R16-002: a correction typed into a write in flight could not be saved
  // in the same editor. The editor is read-only until the save ends.
  it.each([['confirmed', true], ['refused', false]] as const)('keeps the editor read-only from Update until a %s save ends', async (outcome, closes) => {
    const ui = editor(first);
    let respond!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }));
    expect(ui.result.current.saving).toBe(false);
    let running!: Promise<void>;
    let complete = false;
    act(() => {
      running = ui.result.current.run(async () => {
        ui.result.current.capture('initial');
        complete = await ui.result.current.save({ ...input(), posts: [post('first')] }, () => 'update');
      });
    });
    expect(ui.result.current.saving).toBe(true);
    await act(async () => {
      respond(outcome === 'confirmed' ? success('first') : failure(400));
      await running;
    });
    expect(complete).toBe(closes);
    // A confirmed save closes the editor. A refused one hands it back.
    expect(ui.result.current.saving).toBe(closes);
    expect(writes()).toHaveLength(1);
  });

  it('unlocks the editor after a validation throw or a changed account', async () => {
    const ui = editor();
    await act(async () => ui.result.current.run(async () => { throw new Error(); }));
    expect(ui.result.current.saving).toBe(false);
    request.mockImplementationOnce(async () => {
      account.orgId = 'other';
      flushSync(() => ui.rerender({ load: { ...first, siblings: [second] } }));
      return success('first');
    });
    expect(await ui.save()).toBe(false);
    expect(ui.result.current.saving).toBe(false);
  });

  // Review P1: the comparison reads the store itself, so a tag that lands
  // mid-save (the tag modal's reload resolving) counts before React re-renders.
  it('stops before the next batch after a change the editor has not re-rendered yet', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first'));
    // Before the second batch, the tag lands just before the comparison runs.
    ui.read.mockResolvedValueOnce('initial').mockImplementationOnce(() => {
      const read = Promise.resolve('initial');
      read.then(() => useLaunchStore.setState({ tags: [{ value: 'offer', label: 'Offer' }] }));
      return read;
    });
    expect(await ui.save()).toBe(false);
    expect(writes()).toHaveLength(1);
  });

  // Review P1: an abandoned save unlocks at once, not when its request settles.
  it('unlocks the editor while a write is still in flight once the account changes', async () => {
    const ui = editor(first);
    let respond!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }));
    let running!: Promise<void>;
    act(() => {
      running = ui.result.current.run(async () => {
        ui.result.current.capture('initial');
        await ui.result.current.save({ ...input(), posts: [post('first')] }, () => 'update');
      });
    });
    expect(ui.result.current.saving).toBe(true);
    account.orgId = 'other';
    act(() => ui.rerender({ load: first }));
    expect(ui.result.current.saving).toBe(false);
    await act(async () => {
      respond(success('first'));
      await running;
    });
    expect(ui.result.current.saving).toBe(false);
  });

  // A small editor: its modal root (marked as OursModalFocus marks it), the
  // inert body with Update, and optionally a question opened on top.
  function page(work: () => Promise<void>, question = false) {
    let api!: ReturnType<typeof useCalendarSave>;
    function Editor() {
      api = useCalendarSave(first, integrations, vi.fn(), vi.fn(), async () => 'initial');
      return createElement(Fragment, null,
        createElement('div', { 'aria-modal': 'true', role: 'dialog', tabIndex: -1, 'aria-label': 'Editor' },
          createElement('div', { inert: api.saving },
            createElement('button', { type: 'button', onClick: () => api.run(work) }, 'Update'))),
        question && createElement('div', { 'aria-modal': 'true', role: 'dialog', tabIndex: -1, 'aria-label': 'Question' },
          createElement('button', { type: 'button' }, 'Keep editing')),
        createElement('input', { 'aria-label': 'Elsewhere' }));
    }
    render(createElement(Editor));
    return {
      api: () => api,
      root: screen.getByRole('dialog', { name: 'Editor' }),
      update: screen.getByRole('button', { name: 'Update' }),
    };
  }

  // Review P1: a question cancelled during the save closes while Update is
  // still inert, so focus fell to the editor's root and stayed there.
  it.each([['the editor', true], ['somewhere else', false]] as const)('gives focus back to Update when a question asked during the save closes, focus on %s', async (where, back) => {
    let ui!: ReturnType<typeof page>;
    ui = page(async () => {
      // The question closed: focus went to the editor or the owner moved it.
      if (back) ui.root.focus();
      else screen.getByRole('textbox', { name: 'Elsewhere' }).focus();
    });
    ui.update.focus();
    await act(async () => { fireEvent.click(ui.update); });
    expect(ui.api().saving).toBe(false);
    expect(document.activeElement).toBe(back ? ui.update : screen.getByRole('textbox', { name: 'Elsewhere' }));
  });

  // QA R17-001: Escape closed the editor over a write in flight, so Calendar
  // never reloaded and the next drag was refused. It now waits, like Close and
  // Back, while a question the save opened still closes with Escape.
  it.each([['the editor', false], ['a question on top', true]] as const)('keeps Escape from the editor during a save, with focus on %s', async (where, passes) => {
    let finish!: () => void;
    const ui = page(() => new Promise<void>(resolve => { finish = resolve; }), passes);
    const modal = vi.fn();
    document.addEventListener('keydown', modal);
    try {
      await act(async () => { fireEvent.click(ui.update); });
      expect(ui.api().saving).toBe(true);
      const focused = passes ? screen.getByRole('button', { name: 'Keep editing' }) : ui.root;
      focused.focus();
      fireEvent.keyDown(focused, { key: 'Escape' });
      expect(modal).toHaveBeenCalledTimes(passes ? 1 : 0);
      fireEvent.keyDown(focused, { key: 'Tab' });
      expect(modal).toHaveBeenCalledTimes(passes ? 2 : 1);
      await act(async () => finish());
      expect(ui.api().saving).toBe(false);
      fireEvent.keyDown(ui.root, { key: 'Escape' });
      expect(modal).toHaveBeenCalledTimes(passes ? 3 : 2);
    } finally {
      document.removeEventListener('keydown', modal);
    }
  });

  // QA R17-001: however the editor closes during a write, Calendar reloads
  // once the write settles, so the saved post shows before the next move. A
  // chat prefill's callback advances the chat, so it is never called here.
  it.each(['stored', 'new', 'chat'])('reloads Calendar once a %s write in flight settles after the editor closed', async source => {
    const ui = editor(source === 'stored' ? first : source === 'new'
      ? { integration: '', posts: [] }
      : { integration: 'first', group: 'first-group', posts: [{ id: 'first-root' }] }, source === 'chat');
    let respond!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }));
    let running!: Promise<void>;
    act(() => {
      running = ui.result.current.run(async () => {
        ui.result.current.capture('initial');
        await ui.result.current.save({ ...input(), posts: [post('first')] }, () => 'schedule');
      });
    });
    // Escape and Yes after the write has started, before its answer.
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    ui.unmount();
    expect(ui.refresh).not.toHaveBeenCalled();
    await act(async () => {
      respond(success('first'));
      await running;
    });
    expect(writes()).toHaveLength(1);
    expect(ui.refresh).toHaveBeenCalledTimes(source === 'chat' ? 0 : 1);
    // A stored post's card waits for that reload, as after any editor save.
    expect(cardHeld('first-root')).toBe(source === 'stored' ? 'moving' : undefined);
  });

  it('does not reload Calendar for an editor closed before anything was written', async () => {
    const ui = editor();
    ui.read.mockImplementationOnce(async () => { ui.unmount(); return 'initial'; });
    expect(await ui.save()).toBe(false);
    expect(writes()).toHaveLength(0);
    expect(ui.refresh).not.toHaveBeenCalled();
  });

  it('locks the whole Calendar editor and compares only the owner’s own controls', () => {
    const modal = readFileSync(join(__dirname, '../../components/new-launch/manage.modal.tsx'), 'utf8');
    expect(modal).toMatch(/return \(\s*<div inert=\{calendar\.saving\} className="w-full h-full flex-1/);
    const start = modal.indexOf('useCalendarSave(');
    expect(modal.slice(start, modal.indexOf(';', start))).not.toMatch(/shortlink|stripLinks|\[/);
  });

  it('does not transfer acknowledgements to a reopened editor', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(403))
      .mockResolvedValueOnce(success('first')).mockResolvedValueOnce(success('second'));
    await ui.save();
    ui.unmount();
    expect(await editor().save()).toBe(true);
    expect(writes().map(w => w.type)).toEqual(['update', 'schedule', 'update', 'schedule']);
    expect(new Set(writes().map(w => w.posts[0].calendarSaveId)).size).toBe(4);
  });
});

describe('effective save comparison', () => {
  const fingerprint = (data: Save, action: Action = 'schedule') =>
    channelSaves(data, [first], () => action)[0].fingerprint;
  it('includes each channel option, media, settings and reply in the comparison', () => {
    const data = input(), original = fingerprint(data), item = data.posts[0];
    expect(fingerprint(data, 'now')).not.toBe(original);
    for (const changes of [{ shortLink: true }, { tags: ['tag'] }, { inter: 7 }, { republish: true }, { date: 'new' }]) {
      expect(fingerprint({ ...data, ...changes })).not.toBe(original);
    }
    for (const changes of [
      { settings: { audience: 'all' } }, { automationId: '' }, { value: item.value.slice(0, 1) },
      { value: [item.value[0], { ...item.value[1], delay: 1 }] },
      { value: [{ ...item.value[0], image: [{ path: '/image', alt: 'Changed' }] }, ...item.value.slice(1)] },
    ]) expect(fingerprint({ ...data, posts: [{ ...item, ...changes }] })).not.toBe(original);
  });

  it('leaves out only plugs that do nothing, and sends the settings unchanged', () => {
    const data = input(), original = fingerprint(data), item = data.posts[0];
    const empty = {
      'plug--x-autoplug--active': false, 'plug--x-autoplug--integrations': [],
      'plug--x-autoplug--delay': 0, 'plug--x-autoplug--post': '',
    };
    const late = { ...data, posts: [{ ...item, settings: { ...item.settings, ...empty } }] };
    expect(fingerprint(late)).toBe(original);
    expect(channelSaves(late, [first], () => 'schedule')[0].post.settings).toEqual({ ...item.settings, ...empty });
    for (const changes of [
      { 'plug--x-autoplug--active': true }, { 'plug--x-autoplug--integrations': [{ id: 'third' }] },
      { 'plug--x-autoplug--delay': '3600000' }, { 'plug--x-autoplug--post': 'Thanks' },
    ]) expect(fingerprint({ ...data, posts: [{ ...item, settings: { ...item.settings, ...empty, ...changes } }] })).not.toBe(original);
  });

  it('uses a sibling’s own date and the loaded assistant root', () => {
    const data = { ...input(), posts: [{ ...post('first'), date: 'own' }] };
    const before = fingerprint(data);
    data.posts[0].value[0].id = 'regenerated';
    expect(fingerprint({ ...data, date: 'main changed' })).toBe(before);
    data.posts[0].date = 'changed';
    expect(fingerprint(data)).not.toBe(before);
  });
});

// OURS (2026-12-22): each opened channel sends the version it loaded, and a
// refusal of an older copy keeps the text and says why (QA R12-001).
describe('stale editor copies', () => {
  const version = new Date(second.posts[0].updatedAt!).toISOString();
  const refusal = (calendarRefused = true) => Response.json(
    { calendarStale: true, ...(calendarRefused ? { calendarRefused } : {}), message: 'Server wording' }, { status: 409 });

  it('sends the loaded version for each opened channel, and none for a chat prefill', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first', 'second'));
    expect(await ui.save(input(), () => 'schedule')).toBe(true);
    expect(writes()[0].posts.map((p: { calendarVersion?: string }) => p.calendarVersion)).toEqual([version, version]);
    cleanup();
    request.mockReset();
    const chat = editor({ integration: 'first', group: 'local', posts: [{ id: 'local' }] }, true);
    request.mockResolvedValueOnce(success('first'));
    await chat.save({ ...input(), posts: [post('first')] }, () => 'schedule');
    expect(writes()[0].posts[0]).not.toHaveProperty('calendarVersion');
  });

  it('keeps the editor open, explains, refreshes Calendar and sends nothing more from that copy', async () => {
    const ui = editor(second);
    request.mockResolvedValueOnce(refusal());
    const data = { ...input(), posts: [post('second')] };
    expect(await ui.save(data, () => 'update')).toBe(false);
    expect(ui.refresh).toHaveBeenCalled();
    const notice = render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('Someone changed or withdrew this post after you opened it');
    expect(screen.getByRole('alert').textContent).toContain('Your text is still here');
    expect(screen.getByRole('link', { name: 'Open the latest Calendar in a new tab' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    notice.unmount();
    expect(ui.loading).toHaveBeenLastCalledWith(false);
    expect(await ui.save(data, () => 'schedule')).toBe(false);
    expect(writes()).toHaveLength(1);
  });

  it('treats a stale refusal for several channels as unconfirmed unless the server made it before any write', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(refusal(false));
    expect(await ui.save(input(), () => 'schedule')).toBe(false);
    expect(ui.result.current.pending('first')).toBe(true);
    let notice = render(ui.result.current.notice);
    expect(screen.getByRole('button', { name: 'Check before retrying' })).toBeTruthy();
    notice.unmount();
    cleanup();
    request.mockReset();
    const refused = editor();
    request.mockResolvedValueOnce(refusal());
    expect(await refused.save(input(), () => 'schedule')).toBe(false);
    notice = render(refused.result.current.notice);
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Someone changed or withdrew this post');
    notice.unmount();
  });

  // OURS (2026-12-22): a stale channel must not block the channels that can still be saved.
  it('lets the owner check, then save the unchanged channel, after a stale refusal that may follow a commit', async () => {
    const ui = editor();
    const schedule = () => 'schedule' as const;
    request.mockResolvedValueOnce(refusal(false))
      .mockResolvedValueOnce(Response.json({ ...first, group: 'rotated' }))
      .mockResolvedValueOnce(Response.json(second))
      .mockResolvedValueOnce(success('second'));
    decide.mockResolvedValueOnce(true);
    expect(await ui.save(input(), schedule)).toBe(false);
    const notice = render(ui.result.current.notice);
    expect(screen.getByRole('alert').textContent).toContain('At least one channel changed after you opened it. Check before retrying');
    expect(screen.getByRole('alert').textContent).not.toContain('haven’t been saved');
    notice.unmount();
    await ui.check();
    expect(ui.result.current.pending('second')).toBe(true);
    await ui.save(input(), schedule);
    expect(decide.mock.calls[0][0].approveLabel).toBe('Save remaining only');
    expect(writes()).toHaveLength(2);
    expect(writes()[1].posts.map((p: { integration: { id: string } }) => p.integration.id)).toEqual(['second']);
    expect(ui.result.current.pending('second')).toBe(false);
  });

  it('names only the refused channel when an earlier channel of the same save went through', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(refusal());
    expect(await ui.save(input(), split)).toBe(false);
    render(ui.result.current.notice);
    const text = screen.getByRole('alert').textContent;
    expect(text).toContain('Confirmed saves — Shop (update).');
    expect(text).toContain('Original version changed or unavailable — Cafe.');
    expect(text).toContain('Someone changed or withdrew these channels after you opened them, so they weren’t saved.');
    expect(text).not.toContain('your changes haven’t been saved');
    expect(screen.queryByRole('button', { name: 'Check before retrying' })).toBeNull();
    expect(ui.result.current.pending('second')).toBe(false);
    expect(ui.refresh).toHaveBeenCalled();
  });
});

// OURS (2026-12-22): every save gives the post a new group, so the calendar's
// cards for it are held until the calendar has reloaded. Moving or deleting
// them meanwhile would send the replaced copy, and be refused (QA R14-003).
describe('Calendar cards after a save', () => {
  it('holds the opened posts’ cards until the calendar has reloaded, after the editor closes', async () => {
    const ui = editor();
    request.mockResolvedValueOnce(success('first', 'second'));
    expect(await ui.save(input(), () => 'schedule')).toBe(true);
    expect(cardHeld('first-root')).toBe('moving');
    expect(cardHeld('second-root')).toBe('moving');
    ui.unmount();
    let reloaded!: () => void;
    calendarReloading(new Promise<void>(resolve => { reloaded = resolve; }));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(cardHeld('first-root')).toBe('moving');
    reloaded();
    await vi.waitFor(() => expect(cardHeld('first-root')).toBeUndefined());
    expect(cardHeld('second-root')).toBeUndefined();
  });

  it('holds them through the reload after a partial save too', async () => {
    const ui = editor();
    let reloaded!: () => void;
    ui.refresh.mockImplementation(() => calendarReloading(new Promise<void>(resolve => { reloaded = resolve; })));
    request.mockResolvedValueOnce(success('first')).mockResolvedValueOnce(failure(403));
    expect(await ui.save()).toBe(false);
    expect(ui.refresh).toHaveBeenCalledOnce();
    expect(cardHeld('first-root')).toBe('moving');
    reloaded();
    await vi.waitFor(() => expect(cardHeld('first-root')).toBeUndefined());
  });

  it('holds no card for a post the chat has not saved yet', async () => {
    const ui = editor({ integration: 'first', group: 'local', posts: [{ id: 'local' }] }, true);
    request.mockResolvedValueOnce(success('first'));
    expect(await ui.save({ ...input(), posts: [post('first')] }, () => 'schedule')).toBe(true);
    expect(cardHeld('local')).toBeUndefined();
  });
});

// CodeRabbit (PR 224): upstream's fetch waits for the dashboard's
// afterRequest, which can hold a question open, and never settles once that
// has sent the owner on (to billing after a 402, or after the 406 question
// about ending the trial), so the editor stayed locked until a reload.
describe('a save the dashboard holds, or that gets no answer', () => {
  const unanswered = 20_000;
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  // The dashboard's fetch as layout.context.tsx builds it: the server answers
  // with `server`, then afterRequest returns what the owner's answer to its
  // question returns. False keeps the answer from the caller for good.
  const dashboard = (server: () => Promise<Response>, owner: () => Promise<boolean>) => {
    vi.stubGlobal('fetch', vi.fn(server));
    request.mockImplementationOnce(customFetch({ baseUrl: '', afterRequest: watchAnswers(owner) }));
  };
  const later = <T,>(ms: number, value: T) => () => new Promise<T>(resolve => { setTimeout(() => resolve(value), ms); });
  const single = () => ({ ...input(), posts: [post('first')] });
  const update = (ui: ReturnType<typeof editor>, data: Save = single(), action: (id: string) => Action = () => 'update') => {
    let running!: Promise<void>;
    act(() => {
      running = ui.result.current.run(async () => {
        ui.result.current.capture('initial');
        await ui.result.current.save(data, action);
      });
    });
    return () => running;
  };
  const wait = (ms: number, running?: () => Promise<void>) => act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await running?.();
  });
  const notice = (ui: ReturnType<typeof editor>) => {
    const view = render(ui.result.current.notice);
    const text = (screen.queryByRole('alert')?.textContent ?? '').trim();
    const check = !!screen.queryByRole('button', { name: 'Check before retrying' });
    view.unmount();
    return { text, check };
  };

  // The owner answers the dashboard's question after `ms`, or never: still
  // open, or closed with X or Escape before new-modal.tsx answered No there.
  const never = () => new Promise<boolean>(() => undefined);
  const held = (ms: number, passed: boolean) => later(ms, passed);

  it.each([
    ['Move to billing', held(1_000, false)],
    ['the question still open', never],
  ] as const)('unlocks at once after a 402 (%s), and saves once the owner has paid', async (_owner, owner) => {
    const ui = editor(first);
    dashboard(async () => failure(402), owner);
    const running = update(ui);
    await wait(0, running);
    expect(ui.result.current.saving).toBe(false);
    expect(ui.loading).toHaveBeenLastCalledWith(false);
    // Refused before any write: nothing in doubt, nothing to reload.
    expect(notice(ui)).toEqual({ text: 'Refused Still to save — Shop.', check: false });
    expect(ui.refresh).not.toHaveBeenCalled();
    expect(ui.result.current.pending('first')).toBe(true);
    await wait(unanswered + 5_000);
    expect(notice(ui).check).toBe(false);
    expect(ui.refresh).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(success('first'));
    expect(await ui.save(single(), () => 'update')).toBe(true);
    expect(writes()).toHaveLength(2);
    expect(writes()[1].posts[0].calendarSaveId).toBe(writes()[0].posts[0].calendarSaveId);
  });

  // PoliciesGuard answers 402 before the route runs, so nothing was written
  // for any channel of the request.
  it('refuses every channel of a request that gets a 402, without doubt', async () => {
    const ui = editor();
    dashboard(async () => failure(402), held(1_000, true));
    const running = update(ui, input(), () => 'schedule');
    await wait(0, running);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].posts).toHaveLength(2);
    expect(ui.result.current.saving).toBe(false);
    expect(notice(ui)).toEqual({ text: 'Refused Still to save — Shop, Cafe.', check: false });
    expect(ui.refresh).not.toHaveBeenCalled();
  });

  it.each([
    ['End trial and pay now, after a while', held(unanswered + 10_000, false)],
    ['No, cancel!, after a while', held(unanswered + 10_000, false)],
    ['the question closed with X or Escape', never],
  ] as const)('unlocks at once after the 406 trial question (%s)', async (_owner, owner) => {
    const ui = editor(first);
    dashboard(async () => failure(406), owner);
    const running = update(ui);
    await wait(0, running);
    expect(ui.result.current.saving).toBe(false);
    expect(notice(ui)).toEqual({ text: 'Refused Still to save — Shop.', check: false });
    await wait(unanswered + 10_000);
    expect(notice(ui).check).toBe(false);
    expect(ui.refresh).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(1);
  });

  // A question held open past the wait is not an unanswered write. Signed out,
  // a reload would only ask the owner again.
  it.each([
    ['402, No, cancel!', 402, 'Refused Still to save — Shop.'],
    ['402, OK for a member who can’t pay', 402, 'Refused Still to save — Shop.'],
    ['401, Stay on this page', 401, 'You’ve been signed out, so these changes weren’t saved. Copy your text, then sign in again. Still to save — Shop.'],
  ] as const)('settles a refusal while its question stays open past the wait (%s)', async (_question, status, message) => {
    const ui = editor(first);
    dashboard(async () => failure(status), held(unanswered + 10_000, true));
    const running = update(ui);
    await wait(0, running);
    expect(ui.result.current.saving).toBe(false);
    expect(notice(ui)).toEqual({ text: message, check: false });
    await wait(unanswered + 10_000);
    expect(notice(ui)).toEqual({ text: message, check: false });
    expect(ui.refresh).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(1);
  });

  it('is not settled by another request the dashboard answers meanwhile', async () => {
    const ui = editor(first);
    vi.stubGlobal('fetch', vi.fn((url: string) => url === '/posts'
      ? new Promise<Response>(() => undefined) : Promise.resolve(failure(402))));
    const dash = customFetch({ baseUrl: '', afterRequest: watchAnswers(held(1_000, true)) });
    request.mockImplementationOnce(dash);
    const running = update(ui);
    let other!: Response;
    await act(async () => { void dash('/posts/tags', { method: 'POST', body: '{}' }).then(r => { other = r; }); });
    await wait(1_000);
    expect(other.status).toBe(402);
    expect(ui.result.current.saving).toBe(true);
    await wait(unanswered - 2_000);
    expect(ui.result.current.saving).toBe(true);
    await wait(1_000, running);
    expect(ui.result.current.saving).toBe(false);
    expect(notice(ui).check).toBe(true);
  });

  it.each(['open', 'closed'])('gives up on a request with no answer at all, with the editor %s', async state => {
    const ui = editor(first);
    dashboard(() => new Promise<Response>(() => undefined), async () => true);
    const running = update(ui);
    await wait(unanswered - 1_000);
    expect(ui.result.current.saving).toBe(true);
    expect(ui.refresh).not.toHaveBeenCalled();
    if (state === 'closed') ui.unmount();
    await wait(1_000, running);
    // Possibly applied: Calendar reloads, also for an editor closed during
    // the wait (QA R17-001), and the card waits for that reload.
    expect(ui.refresh).toHaveBeenCalledTimes(1);
    expect(cardHeld('first-root')).toBe('moving');
    if (state === 'open') {
      expect(ui.result.current.saving).toBe(false);
      expect(notice(ui)).toEqual({ text: expect.stringContaining('Unconfirmed — Shop.'), check: true });
      // Update again waits for the owner's check, before anything is sent.
      expect(await ui.save(single(), () => 'update')).toBe(false);
      expect(toast).toHaveBeenLastCalledWith(expect.stringContaining('Check before retrying'), 'warning');
    }
    expect(writes()).toHaveLength(1);
  });

  // A late answer while the owner is checking: its notice stands.
  it('keeps a late refusal’s notice when it lands during a check', async () => {
    const ui = editor(first);
    dashboard(later(unanswered + 5_000, failure(401)), async () => true);
    const running = update(ui);
    await wait(unanswered, running);
    let group!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { group = resolve; }));
    const view = render(ui.result.current.notice);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check before retrying' })); });
    view.unmount();
    await wait(5_000);
    await act(async () => { group(Response.json(first)); });
    expect(notice(ui)).toEqual({ text: 'You’ve been signed out, so these changes weren’t saved. Copy your text, then sign in again. Still to save — Shop.', check: false });
    expect(ui.refresh).toHaveBeenCalledTimes(1);
  });

  it('clears the doubt, without reloading again, when a slow request turns out to be signed out', async () => {
    const ui = editor(first);
    dashboard(later(unanswered + 5_000, failure(401)), async () => true);
    const running = update(ui);
    await wait(unanswered, running);
    expect(notice(ui).check).toBe(true);
    expect(ui.refresh).toHaveBeenCalledTimes(1);
    await wait(5_000);
    expect(notice(ui)).toEqual({ text: 'You’ve been signed out, so these changes weren’t saved. Copy your text, then sign in again. Still to save — Shop.', check: false });
    expect(ui.refresh).toHaveBeenCalledTimes(1);
    // Signed in again, the same save goes through.
    request.mockResolvedValueOnce(success('first'));
    expect(await ui.save(single(), () => 'update')).toBe(true);
    expect(writes()).toHaveLength(2);
    expect(writes()[1].posts[0].calendarSaveId).toBe(writes()[0].posts[0].calendarSaveId);
  });

  // A save that is only slow unlocks too. Saving again needs a check first,
  // and the retry carries the first save's ID (and, for a stored post, the
  // version the editor opened), so the server refuses it as already saved,
  // or as stale over a newer save: never a second post, never an older copy
  // over the first.
  it.each([
    ['a stored post, already saved', first, () => earlier(['first'])],
    ['a stored post, stale', first, () => Response.json({ calendarStale: true, calendarRefused: true }, { status: 409 })],
    ['a new post, already saved', { integration: '', posts: [] }, () => earlier()],
  ] as const)('saves a slow save again only after a check, as the same save (%s)', async (_case, opened, answer) => {
    const ui = editor(opened);
    let respond!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }));
    const running = update(ui);
    await wait(unanswered, running);
    expect(ui.result.current.saving).toBe(false);
    expect(await ui.save(single(), () => 'update')).toBe(false);
    expect(writes()).toHaveLength(1);
    // The check still finds the post as the editor opened it, or, for a new
    // post, the owner says none appeared in Calendar.
    if (opened.integration) request.mockResolvedValueOnce(Response.json(first));
    else decide.mockResolvedValueOnce(true);
    await ui.check();
    request.mockResolvedValueOnce(answer());
    expect(await ui.save(single(), () => 'update')).toBe(false);
    const [one, two] = writes().map(w => w.posts[0]);
    expect(writes()).toHaveLength(2);
    expect(two.calendarSaveId).toMatch(uuidV4);
    expect(two.calendarSaveId).toBe(one.calendarSaveId);
    expect(two.calendarVersion).toBe(opened.integration ? '2026-12-15T12:00:00.000Z' : undefined);
    expect(two.calendarVersion).toBe(one.calendarVersion);
    // Nothing more is sent from this editor.
    expect(await ui.save(single(), () => 'update')).toBe(false);
    expect(writes()).toHaveLength(2);
    // The slow answer arrives after all: Calendar reloads again to show it.
    const reloads = ui.refresh.mock.calls.length;
    const said = notice(ui).text;
    await act(async () => { respond(success('first')); });
    expect(ui.refresh).toHaveBeenCalledTimes(reloads + 1);
    // What it said about an earlier save still stands.
    if (said.includes('An earlier save went through')) expect(notice(ui).text).toBe(said);
    expect(writes()).toHaveLength(2);
  });

  // The late answer settles it, whatever the owner says next: a saved post
  // taken for unsaved would be offered back and could go out twice.
  it.each(['before the check', 'during the check', 'after the check'])('knows a new post is saved when the answer lands %s', async when => {
    const ui = editor({ integration: '', posts: [] });
    let respond!: (response: Response) => void;
    let decided!: (none: boolean) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }));
    const running = update(ui, single(), () => 'schedule');
    await wait(unanswered, running);
    const land = () => act(async () => { respond(success('first')); });
    if (when === 'before the check') await land();
    else {
      decide.mockReturnValueOnce(new Promise<boolean>(resolve => { decided = resolve; }));
      const view = render(ui.result.current.notice);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check before retrying' })); });
      view.unmount();
      if (when === 'during the check') await land();
      await act(async () => { decided(true); });
      if (when === 'after the check') {
        // still unanswered, so still not safe to offer back
        expect(setSent).toHaveBeenLastCalledWith(true);
        await land();
      }
    }
    expect(setSent).toHaveBeenLastCalledWith(true);
    expect(notice(ui)).toEqual({ text: 'Confirmed saves — Shop (schedule). No channels left to save here.', check: false });
    expect(ui.result.current.pending('first')).toBe(false);
    await ui.save(single(), () => 'schedule');
    expect(writes()).toHaveLength(1);
  });

  it.each([
    ['saved, before the retry is refused', () => success('first'), ''],
    ['saved, after the retry is refused', () => success('first'), 'Confirmed saves — Shop (schedule). No channels left to save here.'],
    ['already saved, after the retry is refused', () => earlier(['first']), 'Confirmed saves — Shop (earlier save). No channels left to save here.'],
  ] as const)('still knows it when the first answer is %s', async (when, answer, says) => {
    const ui = editor({ integration: '', posts: [] });
    const answers: ((response: Response) => void)[] = [];
    const slow = () => new Promise<Response>(resolve => { answers.push(resolve); });
    request.mockReturnValueOnce(slow());
    await wait(unanswered, update(ui, single(), () => 'schedule'));
    decide.mockResolvedValueOnce(true);
    await ui.check();
    request.mockReturnValueOnce(slow());
    const retry = update(ui, single(), () => 'schedule');
    await wait(0);
    expect(writes()).toHaveLength(2);
    const land = () => act(async () => { answers[0](answer()); });
    if (when.includes('before')) await land();
    await act(async () => { answers[1](failure(402)); });
    await wait(0, retry);
    expect(setSent).toHaveBeenLastCalledWith(true);
    if (says) await land();
    expect(setSent).toHaveBeenLastCalledWith(true);
    expect(ui.result.current.pending('first')).toBe(false);
    if (says) expect(notice(ui)).toEqual({ text: says, check: false });
    else expect(notice(ui).text).toContain('Confirmed saves — Shop (schedule).');
  });

  it('keeps the post again once every slow answer was a refusal', async () => {
    const ui = editor({ integration: '', posts: [] });
    let respond!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { respond = resolve; }));
    await wait(unanswered, update(ui, single(), () => 'schedule'));
    decide.mockResolvedValueOnce(true);
    await ui.check();
    expect(setSent).toHaveBeenLastCalledWith(true);
    await act(async () => { respond(failure(402)); });
    expect(setSent).toHaveBeenLastCalledWith(false);
  });
});
