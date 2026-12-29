// @vitest-environment jsdom
// OURS (2026-12-27): a change to one channel of a post can go to the others.
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
dayjs.extend(utc);

const mock = vi.hoisted(() => ({ open: vi.fn(), show: vi.fn() }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mock.show }) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useDecisionModal: () => ({ open: mock.open }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string, values: Record<string, unknown> = {}) =>
    text.replace(/{{(\w+)}}/g, (_match, name) => String(values[name])),
}));

import { changedAlone, changedOnly, matchOthers, Opened, Written } from './matching.channels';
import { useMatchingChannels } from './use.matching.channels';

const at = (days: number) => dayjs.utc().add(days, 'day').format('YYYY-MM-DDTHH:mm:ss');
const day = at(1);
const scheduled = () => 'schedule';
const old = '<p>Boiler service £79</p>';
const names: Record<string, string> = { york: 'Helens York', hull: 'Helens Hull', leeds: 'Helens Leeds', selby: 'Helens Selby', ripon: 'Helens Ripon' };

const opened = (id: string, over: Partial<Opened['posts'][number]> = {}): Opened => ({
  integration: id,
  posts: [{ id: `${id}-1`, content: old, image: [], delay: 0, state: 'QUEUE', publishDate: new Date(day + 'Z'), ...over }],
});
const written = (id: string, content = old, date?: string): Written => ({
  integration: { id },
  ...(date ? { date } : {}),
  value: [{ id: `${id}-1`, content, delay: 0, image: [] }],
});
const three = [opened('york'), opened('hull'), opened('leeds')];
const platform = (id: string) => (id === 'leeds' ? 'other' : 'facebook');
const others = (result: ReturnType<typeof changedAlone>) => result?.others.map((channel) => channel.was.integration);

it('finds the one channel whose words changed, and gives them to the others', () => {
  const posts = [written('york'), written('hull', '<p>Boiler service £89</p>'), written('leeds')];
  const alone = changedAlone(three, posts, day, platform, scheduled)!;
  expect(alone.one.was.integration).toBe('hull');
  expect(others(alone)).toEqual(['york', 'leeds']);
  matchOthers(alone, day);
  expect(posts.map((post) => post.value)).toEqual(
    ['york', 'hull', 'leeds'].map((id) => [{ id: `${id}-1`, content: '<p>Boiler service £89</p>', delay: 0, image: [] }])
  );
  expect(changedOnly(three, posts, day, scheduled)).toBeUndefined();
});

it('never gives one channel’s post to another when a comment is added', () => {
  const posts = [written('york'), written('hull')];
  posts[0].value.push({ id: 'new', content: '<p>Book by Friday</p>', delay: 0, image: [] });
  matchOthers(changedAlone(three, posts, day, platform, scheduled)!, day);
  expect(posts[1].value.map(({ id }) => id)).toEqual(['hull-1', undefined]);
});

it('moves the others to the same time', () => {
  const later = at(3);
  const posts = [written('york', old, later), written('hull'), written('leeds')];
  const alone = changedAlone(three, posts, day, platform, scheduled)!;
  expect(others(alone)).toEqual(['hull', 'leeds']);
  matchOthers(alone, day);
  expect(posts.map((post) => post.date)).toEqual([later, later, later]);
  expect(posts[1].value[0].content).toBe(old);
});

it('doesn’t take the editor’s own tidying for a change', () => {
  const was = [opened('york', { content: 'Line one\nLine two' }), opened('hull', { content: 'Line one\nLine two' })];
  const tidied = '<p dir="auto">Line one</p><p>Line two</p>';
  expect(changedAlone(was, [written('york', tidied), written('hull', tidied)], day, platform, scheduled)).toBeUndefined();
});

it('notices a picture or its description', () => {
  const photo = [{ id: 'a', path: '/a.jpg', alt: null }];
  const was = [opened('york', { image: photo }), opened('hull', { image: photo })];
  const posts = [written('york'), written('hull')];
  posts[0].value[0].image = [{ path: '/a.jpg', alt: 'A boiler' }];
  posts[1].value[0].image = [{ path: '/a.jpg' }];
  expect(others(changedAlone(was, posts, day, platform, scheduled))).toEqual(['hull']);
});

it('keeps a video’s own thumbnail when only that differs', () => {
  const film = (thumbnail: string, thumbnailTimestamp: number) => [{ path: '/a.mp4', alt: '', thumbnail, thumbnailTimestamp }];
  const was = [opened('york', { image: film('/one.jpg', 1) }), opened('hull', { image: film('/two.jpg', 2) }), opened('leeds', { image: film('/one.jpg', 1) })];
  const posts = [written('york', '<p>New</p>'), written('hull'), written('leeds')];
  posts.forEach((post, index) => (post.value[0].image = was[index].posts[0].image as ReturnType<typeof film>));
  expect(others(changedAlone(was, posts, day, platform, scheduled))).toEqual(['leeds']);
  // and a new thumbnail is a change of its own
  posts[0] = { ...written('york'), value: [{ ...written('york').value[0], image: film('/three.jpg', 3) }] };
  expect(others(changedAlone(was, posts, day, platform, scheduled))).toEqual(['leeds']);
});

it.each([
  ['nothing changed', three, [written('york'), written('hull'), written('leeds')]],
  ['two channels changed', three, [written('york', '<p>A</p>'), written('hull', '<p>B</p>'), written('leeds')]],
  ['the others said something else', [opened('york'), opened('hull', { content: '<p>Hull only</p>' })], [written('york', '<p>A</p>'), written('hull', '<p>Hull only</p>')]],
  ['the others went out', [opened('york'), opened('hull', { state: 'PUBLISHED' })], [written('york', '<p>A</p>'), written('hull')]],
  ['the others failed', [opened('york'), opened('hull', { state: 'ERROR' })], [written('york', '<p>A</p>'), written('hull')]],
  ['the changed one went out', [opened('york', { state: 'PUBLISHED' }), opened('hull')], [written('york', '<p>A</p>'), written('hull')]],
  ['the new time has passed', three, [written('york', old, at(-1)), written('hull'), written('leeds')]],
  ['a repeating post opens on a later date', [opened('york', { intervalInDays: 7 }), opened('hull', { intervalInDays: 7 })], [written('york', old, at(8)), written('hull')]],
])('asks nothing when %s', (_name, was, posts) => {
  expect(changedAlone(was as Opened[], posts as Written[], day, platform, scheduled)).toBeUndefined();
});

it('never asks about a comment’s wait by itself, or takes away one the owner just set', () => {
  const comment = (id: string, content = old, delay = 1) => ({ id: `${id}-2`, content, delay, image: [] });
  const was = ['york', 'hull'].map((id) => ({ ...opened(id), posts: [...opened(id).posts, comment(id)] }));
  const post = (id: string, content = old, delay = 1): Written => ({
    integration: { id },
    value: [...written(id).value, comment(id, content, delay)],
  });
  expect(changedAlone(was, [post('york', old, 10), post('hull')], day, platform, scheduled)).toBeUndefined();
  expect(changedOnly(was, [post('york', old, 10), post('hull')], day, scheduled)).toBeUndefined();
  const words = '<p>Book by Friday</p>';
  expect(changedAlone(was, [post('york', words), post('hull', old, 10)], day, platform, scheduled)).toBeUndefined();
  expect(others(changedAlone(was, [post('york', words, 10), post('hull')], day, platform, scheduled))).toEqual(['hull']);
});

it('keeps a picture put inside the text to the post it was put in', () => {
  const pictured = old + '<img src="https://app.test/van.jpg">';
  const posts = [written('york', pictured), written('hull'), written('leeds')];
  expect(changedAlone(three, posts, day, platform, scheduled)).toBeUndefined();
  expect(changedOnly(three, posts, day, scheduled)).toEqual({ text: true, moved: false, ids: ['york'] });
});

it('keeps a tagged account on its own platform', () => {
  const posts = [written('york', '<p><span data-mention-id="1">@Ann</span></p>'), written('hull'), written('leeds')];
  expect(others(changedAlone(three, posts, day, platform, scheduled))).toEqual(['hull']);
});

it('says what a save changed only when it was one thing', () => {
  const york = (content: string, date?: string) => [written('york', content, date), written('hull'), written('leeds')];
  expect(changedOnly(three, york('<p>New</p>'), day, scheduled)).toEqual({ text: true, moved: false, ids: ['york'] });
  expect(changedOnly(three, york(old, at(3)), day, scheduled)).toEqual({ text: false, moved: true, ids: ['york'] });
  expect(changedOnly(three, york('<p>New</p>', at(3)), day, scheduled)).toEqual({ text: true, moved: true, ids: ['york'] });
  expect(changedOnly(three, [written('york', '<p>New</p>'), written('hull', old, at(3)), written('leeds')], day, scheduled)).toBeUndefined();
  expect(changedOnly(three, york(old), day, scheduled)).toBeUndefined();
});

it('says nothing of a time that “Just update” leaves as it was', () => {
  const kept = (id: string) => (id === 'york' ? 'update' : 'schedule');
  const posts = (content: string) => [written('york', content, at(3)), written('hull'), written('leeds')];
  expect(changedAlone(three, posts(old), day, platform, kept)).toBeUndefined();
  expect(changedOnly(three, posts(old), day, kept)).toBeUndefined();
  expect(changedOnly(three, posts('<p>New</p>'), day, kept)).toEqual({ text: true, moved: false, ids: ['york'] });
  // nor offers a new time to one that would keep its own
  const hull = (id: string) => (id === 'hull' ? 'update' : 'schedule');
  expect(others(changedAlone(three, posts(old), day, platform, hull))).toEqual(['leeds']);
});

let hook: ReturnType<typeof useMatchingChannels>;
const open = (was: Opened[]) => {
  const Editor = () => {
    hook = useMatchingChannels(was, (id) => ({ name: names[id], identifier: platform(id) }));
    return null;
  };
  render(createElement(Editor));
};
beforeEach(() => {
  mock.open.mockReset();
  mock.show.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

it('asks by name, and changes nothing else when the answer is no', async () => {
  open(three);
  mock.open.mockResolvedValue(false);
  const posts = [written('york'), written('hull', '<p>New</p>'), written('leeds')];
  await hook.match(posts, day, scheduled);
  expect(mock.open.mock.calls[0][0]).toMatchObject({
    title: 'Change the other channels too?',
    description: 'You changed the text or pictures for Helens Hull only. They’re still the old ones for Helens York, Helens Leeds.',
    approveLabel: 'Change them too',
    cancelLabel: 'Only Helens Hull',
  });
  expect(posts[0].value[0].content).toBe(old);
  expect(hook.saved(posts, day, scheduled)).toBe('Text or pictures changed for Helens Hull only');
});

it('changes them all when the answer is yes, and says nothing special after', async () => {
  open(three);
  mock.open.mockResolvedValue(true);
  const posts = [written('york'), written('hull', '<p>New</p>'), written('leeds')];
  await hook.match(posts, day, scheduled);
  expect(posts.map((post) => post.value[0].content)).toEqual(['<p>New</p>', '<p>New</p>', '<p>New</p>']);
  expect(hook.saved(posts, day, scheduled)).toBeUndefined();
});

it('asks about the time when only that changed', async () => {
  open(three);
  await hook.match([written('york', old, at(3)), written('hull'), written('leeds')], day, scheduled);
  expect(mock.open.mock.calls[0][0].description).toBe(
    'You changed the time for Helens York only. It’s still the old time for Helens Hull, Helens Leeds.'
  );
});

it('asks about both when both changed, as a yes changes both', async () => {
  open(three);
  mock.open.mockResolvedValue(true);
  const later = at(3);
  const posts = [written('york', '<p>New</p>', later), written('hull'), written('leeds')];
  await hook.match(posts, day, scheduled);
  expect(mock.open.mock.calls[0][0].description).toBe(
    'You changed the text or pictures for Helens York only. They’re still the old ones for Helens Hull, Helens Leeds. ' +
      'You changed the time for Helens York only. It’s still the old time for Helens Hull, Helens Leeds.'
  );
  expect(posts.map((post) => [post.value[0].content, post.date])).toEqual(three.map(() => ['<p>New</p>', later]));
});

it.each([
  ['yes', true, 'schedule', 'schedule', false],
  ['no', false, 'schedule', 'schedule', false],
  ['yes, for a draft among scheduled ones', true, 'draft', 'schedule', false],
  ['no, for a draft', false, 'draft', 'schedule', true],
  ['yes, all drafts', true, 'draft', 'draft', true],
])('sends nothing at once when the new time passes before the answer: %s', async (_name, answer, one, rest, goesOn) => {
  open(three);
  const soon = at(2);
  const posts = [written('york', old, soon), written('hull'), written('leeds')];
  mock.open.mockImplementation(async () => {
    vi.useFakeTimers({ now: dayjs.utc(soon).add(1, 'minute').toDate(), toFake: ['Date'] });
    return answer;
  });
  expect(await hook.match(posts, day, (id) => (id === 'york' ? one : rest))).toBe(goesOn);
  expect(mock.show).toHaveBeenCalledTimes(goesOn ? 0 : 1);
  expect(posts[1].date).toBe(goesOn && answer ? soon : undefined);
});

it('counts the channels when there are many', async () => {
  const ids = Object.keys(names);
  open(ids.map((id) => opened(id)));
  mock.open.mockResolvedValue(false);
  await hook.match(ids.map((id) => written(id, id === 'york' ? '<p>New</p>' : old)), day, scheduled);
  expect(mock.open.mock.calls[0][0].description).toContain('for 4 channels.');
});

it('never asks about a new post, or one with a single channel', async () => {
  open([{ integration: '', posts: [] }]);
  await hook.match([written('york', '<p>A</p>'), written('hull')], day, scheduled);
  expect(hook.saved([written('york', '<p>A</p>')], day, scheduled)).toBeUndefined();
  open([opened('york')]);
  await hook.match([written('york', '<p>A</p>')], day, scheduled);
  expect(hook.saved([written('york', '<p>A</p>')], day, scheduled)).toBeUndefined();
  expect(mock.open).not.toHaveBeenCalled();
});

it('says where a new post, or a draft that was scheduled, goes', () => {
  open(three);
  const saved = { type: 'now' as const, date: day, posts: [written('york'), written('hull')] };
  const from = (was: string, now = 'now') => ({ was, now });
  expect(hook.added(saved, [])).toBe('Posting now to Helens York, Helens Hull');
  expect(hook.added(saved, [from('draft'), from('draft')])).toBe('Posting now to Helens York, Helens Hull');
  // one was scheduled already, or stays a draft: "Updated"
  expect(hook.added(saved, [from('draft'), from('schedule')])).toBeUndefined();
  expect(hook.added(saved, [from('draft'), from('draft', 'draft')])).toBeUndefined();
  expect(hook.added({ ...saved, type: 'draft' }, [from('draft', 'draft')])).toBeUndefined();
});

// it goes out again next week, with whatever its words are then
it('asks about a repeating post that has gone out once, but never moves it', () => {
  const weekly = (id: string) => opened(id, { state: 'PUBLISHED', publishDate: new Date(at(-3) + 'Z'), intervalInDays: 7 });
  const update = () => 'update';
  const posts = [written('york', '<p>Boiler service £89</p>'), written('hull')];
  const alone = changedAlone([weekly('york'), weekly('hull')], posts, day, platform, update);
  expect(others(alone)).toEqual(['hull']);
  matchOthers(alone!, day);
  expect(posts[1]).toEqual({ ...written('hull'), value: [{ ...posts[0].value[0], id: 'hull-1' }] });
  // one that failed has stopped repeating
  const failed = { ...weekly('hull'), posts: weekly('hull').posts.map((post) => ({ ...post, state: 'ERROR' })) } as Opened;
  expect(changedAlone([weekly('york'), failed], [posts[0], written('hull')], day, platform, update)).toBeUndefined();
});

it('says which platform when a Page and an Instagram account share a name', async () => {
  const kinds: Record<string, string> = { page: 'facebook', insta: 'instagram-standalone', other: 'linkedin-page' };
  const Editor = () => {
    hook = useMatchingChannels(['page', 'insta', 'other'].map((id) => opened(id)), (id) => ({ name: id === 'other' ? 'Helens' : 'Helens York', identifier: kinds[id] }));
    return null;
  };
  render(createElement(Editor));
  mock.open.mockResolvedValue(false);
  const posts = [written('page', '<p>New</p>'), written('insta'), written('other')];
  await hook.match(posts, day, scheduled);
  expect(mock.open.mock.calls[0][0]).toMatchObject({
    description: 'You changed the text or pictures for Helens York (Facebook) only. They’re still the old ones for Helens York (Instagram), Helens.',
    cancelLabel: 'Only Helens York (Facebook)',
  });
  expect(hook.saved(posts, day, scheduled)).toBe('Text or pictures changed for Helens York (Facebook) only');
  // a new post says so for the channels it goes to
  expect(hook.added({ type: 'now', date: day, posts: posts.slice(0, 2) }, [])).toBe('Posting now to Helens York (Facebook), Helens York (Instagram)');
  expect(hook.added({ type: 'now', date: day, posts: posts.slice(1) }, [])).toBe('Posting now to Helens York, Helens');
});
