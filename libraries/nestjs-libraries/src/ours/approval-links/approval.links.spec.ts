// OURS (2026-12-24): approving posts by a link. No database or network: the
// repository keeps its rows in memory and the weekly posts are stand-ins.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ApproveByLinkController } from '@gitroom/backend/ours/approval.link.controller';
import { CaptionsController } from '@gitroom/backend/ours/captions.controller';
import { ApprovalLinkMiddleware } from '@gitroom/backend/ours/approval.link.middleware';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { CHECK_POLICIES_KEY } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { MAX_LINKS, MAX_WRONG_CODES } from './approval.link.config';
import { ApproveSharedDto, AskForChangeDto, CreateApprovalLinkDto, ShareAgainDto } from './dtos/approval.link.dto';
import { ApprovalLinkService } from './approval.link.service';

const ORG = 'org-1';
// every made-up post starts at this version
const SEEN = '2026-12-24T09:00:00.000Z~1~2';
const soon = (hours: number) => new Date(Date.now() + hours * 60 * 60 * 1000);

const caption = (id: string, over: object = {}) => ({
  id,
  version: SEEN,
  platform: 'facebook',
  scheduledFor: soon(48),
  theme: 'Private theme',
  text: `Words of ${id}`,
  facts: [{ field: 'phone', value: '01632 960123' }],
  status: 'PENDING_APPROVAL',
  channelId: null,
  postId: null,
  calendar: null,
  notInProfile: [],
  graphic: { path: null, layout: 'card', photo: null },
  ...over,
});

const CHANNEL = { id: 'ch-1', name: 'Harbour Lane', suffix: null, identifier: 'facebook', platform: 'facebook', choose: null };

const setup = () => {
  const links: any[] = [];
  const posts: any[] = [];
  const week: any = { id: 'week-1', demo: false, timezone: 'Europe/London', minLeadMs: 300_000, captions: [caption('a'), caption('b'), caption('c')] };
  const member: { role: string | null } = { role: 'SUPERADMIN' };
  const works = (l: any) => !l.stoppedAt && l.expiresAt > new Date() && l.wrongCodes < MAX_WRONG_CODES;
  const repository = {
    create: async (org: string, link: any, items: any[]) => {
      if (links.filter((l) => l.organizationId === org && l.weekId === link.weekId && works(l)).length >= MAX_LINKS) return 'full';
      links.push({ wrongCodes: 0, stoppedAt: null, openedAt: null, createdAt: new Date(), ...link, organizationId: org });
      posts.push(...items.map((p) => ({ answer: null, answeredBy: null, note: null, version: null, photo: null, answeredAt: null, ...p, organizationId: org, linkId: link.id })));
      return 'made';
    },
    ofWeek: async (org: string, weekId: string) => links.filter((l) => l.organizationId === org && l.weekId === weekId),
    postsOf: async (org: string, ids: string[]) => posts.filter((p) => p.organizationId === org && ids.includes(p.linkId)),
    shareAgain: async (org: string, linkId: string, items: any[]) => {
      for (const { draftId, ...data } of items) Object.assign(posts.find((p) => p.organizationId === org && p.linkId === linkId && p.draftId === draftId), data);
    },
    stop: async (org: string, id: string) => {
      const link = links.find((l) => l.organizationId === org && l.id === id);
      if (link) link.stoppedAt = new Date();
    },
    byToken: async (tokenHash: string) => links.find((l) => l.tokenHash === tokenHash && works(l)) ?? null,
    wrongCode: async (_: string, id: string) => { links.find((l) => l.id === id).wrongCodes++; },
    opened: async (_: string, id: string) => { links.find((l) => l.id === id).openedAt = new Date(); },
    maker: async (org: string) => member.role && { id: org, name: 'Harbour Lane Bakery', createdAt: new Date(), users: [{ role: member.role }] },
    approved: async (org: string, linkId: string, draftId: string, data: any) => {
      Object.assign(posts.find((p) => p.organizationId === org && p.linkId === linkId && p.draftId === draftId), data, { answer: 'APPROVED', answeredAt: new Date() });
    },
    askForChange: async (org: string, linkId: string, draftId: string, since: Date | null, data: any) => {
      const post = posts.find((p) => p.organizationId === org && p.linkId === linkId && p.draftId === draftId);
      if (post.answeredAt !== since) return false;
      Object.assign(post, data, { answer: 'CHANGE', answeredAt: new Date() });
      return true;
    },
  };
  const captions = {
    getWeek: vi.fn(async () => ({ week, nextWeekStart: '2026-12-28' })),
    getChannels: vi.fn(async () => ({ sandboxEnabled: false, realEnabled: true, channels: [CHANNEL] })),
    approve: vi.fn(async (_org: string, id: string): Promise<any> => {
      week.captions.find((c: any) => c.id === id).status = 'APPROVED';
      return { week };
    }),
    getGraphic: vi.fn(async () => ({ image: Buffer.from('png'), mime: 'image/png' })),
  };
  const told = vi.fn(async (_org: string, _subject: string, _message: string) => undefined);
  const service = new ApprovalLinkService(repository as any, captions as any, { inAppNotification: told } as any);
  return { service, repository, captions, told, links, posts, week, member };
};

const seen = (week: any, ...ids: string[]) =>
  ids.map((id) => ({ id, version: week.captions.find((c: any) => c.id === id).version, integrationId: 'ch-1' }));

const status = async (run: Promise<unknown>) => {
  try {
    await run;
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus();
    throw error;
  }
  return 200;
};

let t: ReturnType<typeof setup>;
const make = async (...ids: string[]) => {
  const made = await t.service.create(ORG, true, 'user-1', { organizationId: ORG, name: 'Sam', posts: seen(t.week, ...ids) } as any);
  const token = made.url.split('#')[1];
  return { ...made, token, ...(await t.service.enter(token, made.code)) };
};

beforeEach(() => {
  vi.stubEnv('OURS_APPROVAL_LINKS', 'true');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
  t = setup();
});
afterEach(() => vi.unstubAllEnvs());

describe('making a link', () => {
  it('keeps the token out of what a web server sees, and stores neither it nor the code', async () => {
    const made = await make('a', 'b');
    expect(made.url).toMatch(/^https:\/\/app\.example\.test\/p\/approve#[A-Za-z0-9]{43}$/);
    expect(made.code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    const stored = JSON.stringify([t.links, t.posts]);
    expect(stored).not.toContain(made.token);
    expect(stored).not.toContain(made.code);
    expect(stored).not.toContain(made.code.replace('-', ''));
    expect(JSON.stringify(await t.service.overview(ORG, true, 'user-1'))).not.toMatch(/hash/i);
    expect(t.captions.approve).not.toHaveBeenCalled();
  });

  it('lasts until the last of its posts is due', async () => {
    t.week.captions[1].scheduledFor = soon(72);
    await make('a', 'b');
    expect(t.links[0].expiresAt).toEqual(t.week.captions[1].scheduledFor);
  });

  it('is only for the owner or an admin, on the business they are looking at', async () => {
    const body = { organizationId: ORG, name: 'Sam', posts: seen(t.week, 'a') } as any;
    expect(await status(t.service.create(ORG, false, 'u', body))).toBe(403);
    expect(await status(t.service.create('org-2', true, 'u', body))).toBe(409);
    expect(await status(t.service.stop(ORG, false, 'user-1', 'x', ORG))).toBe(403);
    expect(await t.service.overview(ORG, false, 'user-1')).toEqual({ organizationId: ORG, on: false, links: [] });
  });

  it('refuses posts that changed, are not waiting, or have nowhere to go', async () => {
    const create = (posts: any[]) => status(t.service.create(ORG, true, 'u', { organizationId: ORG, name: 'Sam', posts } as any));
    expect(await create([{ id: 'a', version: 'older', integrationId: 'ch-1' }])).toBe(409);
    expect(await create([{ ...seen(t.week, 'a')[0], photoVersion: 2 }])).toBe(409);
    expect(await create([{ id: 'zzz', version: 'v', integrationId: 'ch-1' }])).toBe(409);
    expect(await create([{ ...seen(t.week, 'a')[0], integrationId: 'other' }])).toBe(400);
    expect(await create([...seen(t.week, 'a'), ...seen(t.week, 'a')])).toBe(409);
    t.week.captions[0].platform = 'instagram';
    expect(await create(seen(t.week, 'a'))).toBe(400);
    t.week.captions[1].status = 'APPROVED';
    expect(await create(seen(t.week, 'b'))).toBe(409);
    t.week.captions[2].scheduledFor = soon(0.01);
    expect(await create(seen(t.week, 'c'))).toBe(409);
    expect(t.links).toHaveLength(0);
  });

  it('stops at a few links at a time', async () => {
    for (let i = 0; i < MAX_LINKS; i++) await make('a');
    expect(await status(make('a'))).toBe(400);
    await t.service.stop(ORG, true, 'user-1', t.links[0].id, ORG);
    expect(await status(make('a'))).toBe(200);
    // last week's links don't count: they show nothing any more
    t.week.id = 'week-2';
    expect(await status(make('a'))).toBe(200);
  });

  it('names the board or channel picked from the channel’s own list', async () => {
    t.captions.getChannels.mockResolvedValue({ sandboxEnabled: false, realEnabled: true, channels: [{ ...CHANNEL, choose: { list: 'boards', label: 'board' } }] } as any);
    const posts = [{ ...seen(t.week, 'a')[0], choice: '42', choiceName: 'Spring menu' }];
    const made = await t.service.create(ORG, true, 'user-1', { organizationId: ORG, name: 'Sam', posts } as any);
    const { link } = await t.service.enter(made.url.split('#')[1], made.code);
    expect((await t.service.view(link, 'x')).posts[0].channel).toBe('Harbour Lane, Spring menu');
    // never one whose name the person wouldn't be shown
    for (const missing of [{ choiceName: ' ' }, { choiceName: undefined }, { choice: '' }]) {
      const body = { organizationId: ORG, name: 'Sam', posts: [{ ...posts[0], ...missing }] } as any;
      expect(await status(t.service.create(ORG, true, 'user-1', body))).toBe(400);
    }
    const version = t.week.captions[0].version;
    await t.service.approve(link, 'x', { id: 'a', name: 'Sam', version });
    expect(t.captions.approve.mock.calls[0].slice(0, 4)).toEqual([ORG, 'a', 'ch-1', '42']);
  });
});

describe('getting in', () => {
  it('takes the code in any case, with or without its dash', async () => {
    const { token, code } = await make('a');
    expect(await status(t.service.enter(token, ` ${code.toLowerCase().replace('-', ' ')} `))).toBe(200);
  });

  it('needs the code, and stops for good after too many wrong ones', async () => {
    const { token, code } = await make('a');
    expect(await status(t.service.enter(token, undefined))).toBe(403);
    expect(await status(t.service.enter(token, { length: 8 }))).toBe(403);
    expect(await status(t.service.enter(token, 'AB'))).toBe(403);
    expect(t.links[0].wrongCodes).toBe(0);
    for (let i = 0; i < MAX_WRONG_CODES; i++) expect(await status(t.service.enter(token, '2222-2222'))).toBe(403);
    expect(await status(t.service.enter(token, code))).toBe(404);
    expect((await t.service.overview(ORG, true, 'user-1')).links[0].state).toBe('locked');
  });

  it('gives the same answer for a link that never was, ran out, was switched off, or whose maker has left', async () => {
    const { token, code, link } = await make('a');
    const message = async (tried: unknown) => t.service.enter(tried, code).catch((e) => `${e.getStatus()} ${e.message}`);
    const never = await message('nope');
    expect(never).toMatch(/^404 /);
    t.member.role = null;
    expect(await message(token)).toBe(never);
    t.member.role = 'ADMIN';
    link.expiresAt = soon(-1);
    expect(await message(token)).toBe(never);
    link.expiresAt = soon(1);
    await t.service.stop(ORG, true, 'user-1', link.id, ORG);
    expect(await message(token)).toBe(never);
    expect(await message(['x'])).toBe(never);
  });

  it('is shut while the feature is off', async () => {
    const { token, code } = await make('a');
    vi.stubEnv('OURS_APPROVAL_LINKS', '');
    expect(await status(t.service.enter(token, code))).toBe(404);
    expect(await status(t.service.create(ORG, true, 'u', { organizationId: ORG, name: 'Sam', posts: seen(t.week, 'a') } as any))).toBe(404);
  });

  it('puts the business on the request, as signing in does, and takes the secrets out of the body', async () => {
    const { token, code } = await make('a');
    const req: any = { body: { token, code, id: 'a' } };
    const next = vi.fn();
    const setHeader = vi.fn();
    await new ApprovalLinkMiddleware(t.service).use(req, { setHeader } as any, next);
    expect(next).toHaveBeenCalledWith();
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(req.org).toMatchObject({ id: ORG, users: [{ role: 'SUPERADMIN' }] });
    expect(req.body).toEqual({ id: 'a' });
    const refused = vi.fn();
    expect(await status(new ApprovalLinkMiddleware(t.service).use({ body: undefined } as any, { setHeader } as any, refused))).toBe(404);
    expect(refused).not.toHaveBeenCalled();
  });

  it('has nothing to open with a GET, and checks the plan as the app does', () => {
    const routes = Object.getOwnPropertyNames(ApproveByLinkController.prototype).filter((name) => name !== 'constructor');
    for (const name of routes) {
      expect(Reflect.getMetadata(METHOD_METADATA, (ApproveByLinkController.prototype as any)[name])).toBe(RequestMethod.POST);
    }
    const policies = Reflect.getMetadata(CHECK_POLICIES_KEY, ApproveByLinkController.prototype.approve);
    expect(policies).toBeTruthy();
    expect(policies).toEqual(Reflect.getMetadata(CHECK_POLICIES_KEY, CaptionsController.prototype.approve));
    // and only so many requests an hour from one network
    expect(Reflect.getMetadata(GUARDS_METADATA, ApproveByLinkController)).toEqual([ThrottlerRealIpGuard]);
  });
});

describe('looking', () => {
  it('shows its own posts only, and approves nothing', async () => {
    const { link } = await make('a', 'b');
    t.week.captions[1].status = 'REJECTED';
    const view = await t.service.view(link, 'Harbour Lane Bakery');
    expect(view.posts).toHaveLength(1);
    expect(view.posts[0]).toMatchObject({
      id: 'a', platform: 'Facebook', channel: 'Harbour Lane', test: false, text: 'Words of a', picture: true, state: 'waiting', answer: null,
    });
    expect(view.posts[0].when).toMatch(/^\w+day \d{2}\/\d{2}\/\d{4} at \d{2}:\d{2}$/);
    // nothing about the rest of the week, the profile or the business's ids
    const text = JSON.stringify(view);
    // nor what the owner calls this person
    expect(text).not.toContain('Sam');
    for (const secret of ['Words of b', 'Words of c', 'Private theme', '01632', ORG, 'ch-1']) expect(text).not.toContain(secret);
    await t.service.picture(link, 'a');
    expect(await status(t.service.picture(link, 'c'))).toBe(404);
    expect(t.captions.approve).not.toHaveBeenCalled();
    expect(t.posts.every((p) => p.answer === null)).toBe(true);
  });

  it('says that AI wrote the posts, but not for template ones', async () => {
    const { link } = await make('a');
    expect((await t.service.view(link, 'x')).writtenByAi).toBe(true);
    t.week.demo = true;
    expect((await t.service.view(link, 'x')).writtenByAi).toBe(false);
  });

  it('shows an approved post’s own picture, never one drawn again since', async () => {
    const { link } = await make('a', 'b');
    Object.assign(t.week.captions[0], { status: 'APPROVED', graphic: { path: 'https://example.test/a.png', layout: 'card', photo: null } });
    Object.assign(t.week.captions[1], { status: 'APPROVED' });
    expect((await t.service.view(link, 'x')).posts.map((p) => p.picture)).toEqual(['https://example.test/a.png', false]);
    expect(await status(t.service.picture(link, 'a'))).toBe(409);
    expect(t.captions.getGraphic).not.toHaveBeenCalled();
  });

  it('shows nothing once a newer week has replaced the posts', async () => {
    const { link } = await make('a');
    t.week.id = 'week-2';
    expect((await t.service.view(link, 'x')).posts).toEqual([]);
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: 'v' }))).toBe(404);
  });

  it('follows an approved post in the calendar', async () => {
    const { link } = await make('a', 'b', 'c');
    const calendar = { publishDate: soon(50), state: 'QUEUE', deleted: false, edited: true, text: 'New words' };
    Object.assign(t.week.captions[0], { status: 'APPROVED', calendar });
    Object.assign(t.week.captions[1], { status: 'APPROVED', calendar: { ...calendar, deleted: true } });
    Object.assign(t.week.captions[2], { status: 'APPROVED', calendar: { ...calendar, state: 'DRAFT' } });
    const { posts } = await t.service.view(link, 'x');
    expect(posts.map((p) => p.state)).toEqual(['approved', 'closed', 'closed']);
    expect(posts[0].text).toBe('New words');
    // pulled back: what the owner writes now is their own again
    expect(posts.slice(1).map((p) => [p.text, p.picture])).toEqual([[null, false], [null, false]]);
    t.week.captions[0].calendar = { ...calendar, state: 'PUBLISHED' };
    t.week.captions[1].calendar = { ...calendar, state: 'ERROR' };
    const later = (await t.service.view(link, 'x')).posts;
    expect(later.map((p) => [p.state, p.sent])).toEqual([['approved', true], ['closed', false], ['closed', false]]);
  });

  it('never calls a real post a test, or the reverse, when the owner approved it on another channel', async () => {
    const { link } = await make('a', 'b');
    const sandbox = { ...CHANNEL, id: 'ch-2', name: 'Practice', identifier: 'sandbox', platform: null };
    t.captions.getChannels.mockResolvedValue({ sandboxEnabled: true, realEnabled: true, channels: [CHANNEL, sandbox] } as any);
    Object.assign(t.week.captions[0], { status: 'APPROVED', channelId: 'ch-2' });
    const { posts } = await t.service.view(link, 'x');
    expect(posts.map((p) => [p.channel, p.test])).toEqual([['Practice', true], ['Harbour Lane', false]]);
    t.week.captions[0].calendar = { publishDate: soon(50), state: 'QUEUE', deleted: false, edited: false, text: '', sandbox: false };
    expect((await t.service.view(link, 'x')).posts[0].test).toBe(false);
  });
});

describe('approving', () => {
  it('approves the version they saw, on the owner’s channel, and says who', async () => {
    const { link } = await make('a', 'b');
    const version = t.week.captions[0].version;
    const view = await t.service.approve(link, 'x', { id: 'a', name: 'Sam Lee', version });
    expect(t.captions.approve.mock.calls).toEqual([[ORG, 'a', 'ch-1', undefined, version, null, undefined]]);
    // only the link's own posts come back, never the week
    expect(view.posts.map((p) => [p.id, p.state])).toEqual([['a', 'approved'], ['b', 'waiting']]);
    expect(view.posts[0].answer).toMatchObject({ kind: 'APPROVED', by: 'Sam Lee' });
    expect(t.told.mock.calls[0][2]).toMatch(/^Sam Lee approved your Facebook post for \w+day /);
    // in the app only: no email is asked for
    expect(t.told.mock.calls[0]).toHaveLength(3);
  });

  it('never approves a post that changed since the owner shared it, until they share it again', async () => {
    const { link, id } = await make('a', 'b').then((made) => ({ ...made, id: made.links[0].id }));
    const newer = '2026-12-24T10:00:00.000Z~1~2';
    Object.assign(t.week.captions[0], { version: newer, text: 'Half finished', notInProfile: ['£5'] });
    // the visitor sees that it's changing, and nothing of what it says now
    const view = await t.service.view(link, 'x');
    expect(view.posts.map((p) => p.state)).toEqual(['changed', 'waiting']);
    expect(view.posts[0]).toMatchObject({ text: null, picture: false, checkFirst: [] });
    expect(await status(t.service.picture(link, 'a'))).toBe(409);
    // neither the old version nor the new one can be approved or answered
    for (const version of [SEEN, newer]) {
      expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version }))).toBe(409);
      expect(await status(t.service.askForChange(link, 'x', { id: 'a', name: 'Sam', version, note: 'No' }))).toBe(409);
    }
    expect(t.captions.approve).not.toHaveBeenCalled();
    const changed = async () => (await t.service.overview(ORG, true, 'user-1')).links[0].posts.map((p) => p.changed);
    expect(await changed()).toEqual([true, false]);

    // only an owner or admin, only what is on their screen now, only this link's posts
    const again = (over: object, canManage = true, org = ORG, who = 'user-1') =>
      status(t.service.shareAgain(ORG, canManage, who, id, { organizationId: org, posts: [{ ...seen(t.week, 'a')[0], ...over }] } as any));
    expect(await again({}, false)).toBe(403);
    expect(await again({}, true, 'org-2')).toBe(409);
    // another admin's word would outlast them: the link follows its maker
    expect(await again({}, true, ORG, 'user-2')).toBe(403);
    expect(await again({ version: SEEN })).toBe(409);
    expect(await again(seen(t.week, 'c')[0])).toBe(409);
    expect(await changed()).toEqual([true, false]);
    expect(await again({})).toBe(200);
    expect(await changed()).toEqual([false, false]);
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN }))).toBe(409);
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: newer }))).toBe(200);

    await t.service.stop(ORG, true, 'user-1', id, ORG);
    expect(await status(t.service.shareAgain(ORG, true, 'user-1', id, { organizationId: ORG, posts: seen(t.week, 'b') } as any))).toBe(400);
  });

  it('never moves a post to another channel when it’s shared again', async () => {
    const practice = { ...CHANNEL, id: 'ch-2', name: 'Practice', identifier: 'sandbox', platform: null };
    t.captions.getChannels.mockResolvedValue({ sandboxEnabled: true, realEnabled: true, channels: [CHANNEL, practice] } as any);
    const made = await t.service.create(ORG, true, 'user-1', { organizationId: ORG, name: 'Sam', posts: [{ ...seen(t.week, 'a')[0], integrationId: 'ch-2' }] } as any);
    const { link } = await t.service.enter(made.url.split('#')[1], made.code);
    const version = '2026-12-24T10:00:00.000Z~1~2';
    t.week.captions[0].version = version;
    const post = async () => (await t.service.overview(ORG, true, 'user-1')).links[0].posts[0];
    expect(await post()).toMatchObject({ place: 'Practice', real: false, changed: true, pictureOnly: false });
    // the screen has gone back to the real page since
    await t.service.shareAgain(ORG, true, 'user-1', link.id, { organizationId: ORG, posts: seen(t.week, 'a') } as any);
    expect(await post()).toMatchObject({ place: 'Practice', real: false, changed: false });
    await t.service.approve(link, 'x', { id: 'a', name: 'Sam', version });
    expect(t.captions.approve.mock.calls[0].slice(0, 3)).toEqual([ORG, 'a', 'ch-2']);
  });

  it('approves nothing once the link is switched off, or its maker has left, while a yes is on its way', async () => {
    const { link } = await make('a');
    const yes = () => status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN }));
    t.member.role = null;
    expect(await yes()).toBe(404);
    expect((await t.service.overview(ORG, true, 'user-2')).links[0]).toMatchObject({ state: 'left', mine: false });
    t.member.role = 'ADMIN';
    await t.service.stop(ORG, true, 'user-1', link.id, ORG);
    expect(await yes()).toBe(404);
    expect(t.captions.approve).not.toHaveBeenCalled();
  });

  it('doesn’t name a board the owner may not have used, when they approve it themselves', async () => {
    t.captions.getChannels.mockResolvedValue({ sandboxEnabled: false, realEnabled: true, channels: [{ ...CHANNEL, choose: { list: 'boards', label: 'board' } }] } as any);
    const posts = [{ ...seen(t.week, 'a')[0], choice: '42', choiceName: 'Spring menu' }];
    await t.service.create(ORG, true, 'user-1', { organizationId: ORG, name: 'Sam', posts } as any);
    const place = async () => (await t.service.overview(ORG, true, 'user-1')).links[0].posts[0].place;
    expect(await place()).toBe('Harbour Lane, Spring menu');
    Object.assign(t.week.captions[0], { status: 'APPROVED', channelId: 'ch-1' });
    expect(await place()).toBe('Harbour Lane');
  });

  it('counts another photo as a change', async () => {
    // real ones are times in milliseconds: too big for a database Int
    const [first, second] = [1798156800123, 1798156800456];
    t.week.captions[0].graphic.photo = { version: first };
    const posts = [{ ...seen(t.week, 'a')[0], photoVersion: first }];
    const made = await t.service.create(ORG, true, 'user-1', { organizationId: ORG, name: 'Sam', posts } as any);
    const { link } = await t.service.enter(made.url.split('#')[1], made.code);
    expect(t.posts[0].sharedPhoto).toBe(String(first));
    t.week.captions[0].graphic.photo = { version: second };
    expect((await t.service.view(link, 'x')).posts[0].state).toBe('changed');
    expect((await t.service.overview(ORG, true, 'user-1')).links[0].posts[0]).toMatchObject({ changed: true, pictureOnly: true });
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN, photoVersion: second }))).toBe(409);
    t.week.captions[0].graphic.photo = { version: first };
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN, photoVersion: first }))).toBe(200);
  });

  it('approves once, however often they say yes', async () => {
    const { link } = await make('a', 'b');
    const yes = (id: string) => t.service.approve(link, 'x', { id, name: 'Sam', version: SEEN });
    await yes('a');
    expect((await yes('a')).posts[0]).toMatchObject({ state: 'approved', answer: { kind: 'APPROVED', by: 'Sam' } });
    // nor one the owner has approved: it isn't put down to them
    t.week.captions[1].status = 'APPROVED';
    expect((await yes('b')).posts[1]).toMatchObject({ state: 'approved', answer: null });
    expect(t.captions.approve).toHaveBeenCalledTimes(1);
    expect(t.told).toHaveBeenCalledTimes(1);
  });

  it('never approves a post that isn’t on the link', async () => {
    const { link } = await make('a');
    expect(await status(t.service.approve(link, 'x', { id: 'c', name: 'Sam', version: t.week.captions[2].version }))).toBe(404);
    expect(t.captions.approve).not.toHaveBeenCalled();
  });

  it('asks them to look again when the post changed, and saves no approval', async () => {
    const { link } = await make('a');
    t.captions.approve.mockRejectedValueOnce(new HttpException({ message: 'changed', changedSinceSeen: true }, 409));
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN }))).toBe(409);
    expect(t.posts[0].answer).toBeNull();
    expect(t.told).not.toHaveBeenCalled();
  });

  it('tells the owner, not the visitor, when the plan or channel refuses it', async () => {
    const { link } = await make('a');
    t.captions.approve.mockRejectedValueOnce(new HttpException('You’ve used all 30 posts on your plan', 403));
    const error = await t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN }).catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(error.message).not.toContain('plan');
    expect(t.told.mock.calls[0][2]).toContain('couldn’t schedule it');
    expect(t.posts[0].answer).toBeNull();
  });

  it('never says no to a post that was scheduled before something failed', async () => {
    const { link } = await make('a', 'b');
    t.captions.approve.mockImplementationOnce(async () => {
      Object.assign(t.week.captions[0], { status: 'APPROVED', postId: 'post-1' });
      throw new Error('database away');
    });
    const view = await t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN });
    expect(view.posts[0]).toMatchObject({ state: 'approved', answer: { kind: 'APPROVED', by: 'Sam' } });
    expect(t.told.mock.calls[0][2]).toContain('It’s scheduled');
    // and when it can't look, or can't tell yet, it says it doesn't know
    t.captions.approve.mockImplementationOnce(async () => {
      t.week.captions[1].status = 'APPROVED';
      throw new Error('database away');
    });
    expect(await status(t.service.approve(link, 'x', { id: 'b', name: 'Sam', version: SEEN }))).toBe(503);
    t.week.captions[1].status = 'PENDING_APPROVAL';
    t.captions.approve.mockImplementationOnce(async () => {
      t.captions.getWeek.mockRejectedValueOnce(new Error('database away'));
      throw new Error('database away');
    });
    expect(await status(t.service.approve(link, 'x', { id: 'b', name: 'Sam', version: SEEN }))).toBe(503);
    expect(t.told.mock.calls[1][2]).toContain('couldn’t check whether it was scheduled');
    expect(t.told.mock.calls[2][2]).toContain('couldn’t check whether it was scheduled');
  });

  it('doesn’t credit them with the owner’s own approval a moment before', async () => {
    const { link } = await make('a');
    t.captions.approve.mockImplementationOnce(async () => {
      Object.assign(t.week.captions[0], { status: 'APPROVED', postId: 'post-1' });
      throw new HttpException('You’ve used all 30 posts on your plan', 402);
    });
    expect(await status(t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN }))).toBe(400);
    expect(t.posts[0].answer).toBeNull();
  });

  it('stays approved when saying who fails', async () => {
    const { link } = await make('a');
    t.repository.approved = async () => { throw new Error('database away'); };
    t.told.mockRejectedValueOnce(new Error('away'));
    const view = await t.service.approve(link, 'x', { id: 'a', name: 'Sam', version: SEEN });
    expect(view.posts[0].state).toBe('approved');
  });
});

describe('asking for a change', () => {
  it('saves the note for the owner and approves nothing', async () => {
    const { link } = await make('a');
    const version = t.week.captions[0].version;
    await t.service.askForChange(link, 'x', { id: 'a', name: 'Sam', version, note: 'Say 10am, not 9am' });
    expect(t.captions.approve).not.toHaveBeenCalled();
    const answer = async () => (await t.service.overview(ORG, true, 'user-1')).links[0].posts[0].answer;
    expect(await answer()).toMatchObject({ kind: 'CHANGE', by: 'Sam', note: 'Say 10am, not 9am', changedSince: false });
    // the note itself isn't in the notification, which makes links of addresses
    expect(t.told.mock.calls[0][2]).not.toContain('10am');
    // a new brand colour isn't an answer to it; new words are
    t.week.captions[0].version = '2026-12-24T09:00:00.000Z~1~9';
    expect((await answer())!.changedSince).toBe(false);
    t.week.captions[0].version = '2026-12-24T10:00:00.000Z~1~2';
    expect((await answer())!.changedSince).toBe(true);
    expect(await status(t.service.askForChange(link, 'x', { id: 'a', name: 'Sam', version, note: 'Again' }))).toBe(409);
  });

  it('keeps every note still to do, once each, and after a yes too', async () => {
    const { link } = await make('a');
    const ask = (note: string, name = 'Sam') => status(t.service.askForChange(link, 'x', { id: 'a', name, version: SEEN, note }));
    const answer = async () => (await t.service.overview(ORG, true, 'user-1')).links[0].posts[0].answer;
    expect([await ask('10am, not 9am'), await ask('10am, not 9am'), await ask('Name the car park', 'Alex')]).toEqual([200, 200, 200]);
    expect(await answer()).toMatchObject({ by: 'Sam', note: '10am, not 9am\n\nAlex: Name the car park' });
    // a second press isn't news
    expect(t.told).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 3; i++) await ask(`${i}`.repeat(500));
    expect(await ask('x'.repeat(500))).toBe(400);
    await t.service.approve(link, 'x', { id: 'a', name: 'Alex', version: SEEN });
    expect(await answer()).toMatchObject({ kind: 'APPROVED', by: 'Alex', note: expect.stringContaining('Name the car park') });
  });

  it('starts again once the post has changed, and never writes over an answer it hasn’t seen', async () => {
    const { link } = await make('a');
    const body = { id: 'a', name: 'Sam', version: SEEN, note: 'Shorter' };
    await t.service.askForChange(link, 'x', body);
    const version = '2026-12-24T10:00:00.000Z~1~2';
    t.week.captions[0].version = version;
    t.posts[0].sharedVersion = version;
    await t.service.askForChange(link, 'x', { ...body, version, note: 'Longer' });
    expect(t.posts[0].note).toBe('Longer');
    const { postsOf } = t.repository;
    t.repository.postsOf = async (org, ids) => (await postsOf(org, ids)).map((p) => ({ ...p, answeredAt: null }));
    expect(await status(t.service.askForChange(link, 'x', { ...body, version, note: 'Late' }))).toBe(409);
    expect(t.posts[0].note).toBe('Longer');
  });

  it('is about the photo they saw', async () => {
    t.week.captions[0].graphic.photo = { version: 1798156800123 };
    const posts = [{ ...seen(t.week, 'a')[0], photoVersion: 1798156800123 }];
    const made = await t.service.create(ORG, true, 'user-1', { organizationId: ORG, name: 'Sam', posts } as any);
    const { link } = await t.service.enter(made.url.split('#')[1], made.code);
    const body = { id: 'a', name: 'Sam', version: SEEN, note: 'A brighter photo' };
    expect(await status(t.service.askForChange(link, 'x', body))).toBe(409);
    expect(await status(t.service.askForChange(link, 'x', { ...body, photoVersion: 1798156800123 }))).toBe(200);
    t.week.captions[0].graphic.photo = { version: 1798156800456 };
    expect((await t.service.overview(ORG, true, 'user-1')).links[0].posts[0].answer!.changedSince).toBe(true);
  });
});

describe('what may be typed', () => {
  const errors = (type: any, body: object) => validateSync(plainToInstance(type, body) as object).length;
  const post = { id: 'a', version: 'v' };

  it('takes ordinary names, and none that could become a link', () => {
    for (const name of ['Sam', 'Siân O’Neill-Jones', 'Zoë K.', '小林', "D'Arcy", ' Sam ']) {
      expect(errors(ApproveSharedDto, { ...post, name })).toBe(0);
    }
    for (const name of ['', '   ', 'https://evil.test', 'a/b', '<b>Sam</b>', 'x'.repeat(61), undefined]) {
      expect(errors(ApproveSharedDto, { ...post, name })).toBe(1);
    }
  });

  it('needs a version, and a note to change something', () => {
    expect(errors(ApproveSharedDto, { id: 'a', name: 'Sam' })).toBe(1);
    expect(errors(AskForChangeDto, { ...post, name: 'Sam', note: '  ' })).toBe(1);
    expect(errors(AskForChangeDto, { ...post, name: 'Sam', note: 'Shorter please' })).toBe(0);
    expect(errors(AskForChangeDto, { ...post, name: 'Sam', note: 'Shorter please', photoVersion: '3' })).toBe(1);
  });

  it('needs posts to share, a channel for each and someone to share them with', () => {
    const shared = { ...post, integrationId: 'ch-1' };
    const body = { organizationId: ORG, name: 'Sam', posts: [shared] };
    expect(errors(CreateApprovalLinkDto, body)).toBe(0);
    for (const wrong of [{ name: ' ' }, { posts: [] }, { posts: [post] }, { posts: ['a'] }, { posts: undefined }, { organizationId: undefined }]) {
      expect(errors(CreateApprovalLinkDto, { ...body, ...wrong })).toBe(1);
    }
    expect(errors(ShareAgainDto, { organizationId: ORG, posts: [post] })).toBe(0);
    expect(errors(ShareAgainDto, { organizationId: ORG, posts: [] })).toBe(1);
  });
});
