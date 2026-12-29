// OURS: "What this brought you" shows only what was counted: a number we
// don't have is null and never 0, test posts and robots are left out, one
// business never sees another's, and nothing answers while it is off.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BroughtService } from '@gitroom/nestjs-libraries/ours/brought/brought.service';
import { isClick, linkBase } from '@gitroom/nestjs-libraries/ours/brought/brought.config';
import { isMonth, monthOf, monthPlus, monthRange } from '@gitroom/nestjs-libraries/ours/brought/brought.month';

vi.mock('@gitroom/nestjs-libraries/ours/captions/caption.service', () => ({ BUSINESS_SWITCHED: 'switched', CaptionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/brought/brought.limit', () => ({ ClickLimit: class {} }));

const TZ = 'Europe/London';
const NOW = new Date('2026-12-24T12:00:00Z');
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

describe('months', () => {
  it('reads and steps through months', () => {
    expect(['2026-12', '2026-13', '2026-00', '26-12', '2026-1', '2026-12-01'].map(isMonth)).toEqual([true, false, false, false, false, false]);
    expect([monthPlus('2026-12', 1), monthPlus('2027-01', -1), monthPlus('2026-06', 0)]).toEqual(['2027-01', '2026-12', '2026-06']);
  });

  it('starts and ends a month at midnight where the business is', () => {
    // British Summer Time: 1 July starts at 23:00 UTC on 30 June
    expect(monthRange('2026-07', TZ)).toEqual({ from: new Date('2026-06-30T23:00:00Z'), to: new Date('2026-07-31T23:00:00Z') });
    expect(monthOf(new Date('2026-06-30T23:30:00Z'), TZ)).toBe('2026-07');
    expect(monthRange('2026-10', TZ).to).toEqual(new Date('2026-11-01T00:00:00Z'));
  });
});

describe('what counts as a click', () => {
  it.each([
    ['a phone', PHONE],
    ['a computer', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'],
    ['Instagram’s own browser', `${PHONE} Instagram 400.0.0.0.0 (iPhone17,1)`],
    ['Facebook’s own browser', `${PHONE} [FBAN/FBIOS;FBAV/500.0]`],
    ['Telegram’s own browser', 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 Telegram-Android/11.4 (Google Pixel 8; Android 14; SDK 34; HIGH)'],
    ['a Cubot phone', 'Mozilla/5.0 (Linux; Android 14; CUBOT P80) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'],
  ])('counts %s', (_who, userAgent) => {
    expect(isClick({ method: 'GET', userAgent })).toBe(true);
  });

  it.each([
    ['nobody', undefined],
    ['a script', 'curl/8.5.0'],
    ['Google', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
    ['Facebook’s preview', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'],
    ['Meta’s preview as a browser', 'Mozilla/5.0 (compatible; meta-externalagent/1.1)'],
    ['LinkedIn’s preview', 'LinkedInBot/1.0 (compatible; Mozilla/5.0)'],
    ['X’s preview', 'Mozilla/5.0 (compatible; Twitterbot/1.0)'],
    ['Telegram’s preview', 'TelegramBot (like TwitterBot)'],
    ['WhatsApp’s preview', 'WhatsApp/2.23.20.0'],
    ['a browser without a screen', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/140.0 Safari/537.36'],
    ['Claude, sent by someone', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)'],
    ['Perplexity, sent by someone', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)'],
    ['Censys', 'Mozilla/5.0 (compatible; CensysInspect/1.1; +https://about.censys.io/)'],
    ['Google’s safety check', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Google-Safety'],
    ['Bing', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/140 Safari/537.36'],
  ])('leaves out %s', (_who, userAgent) => {
    expect(isClick({ method: 'GET', userAgent })).toBe(false);
  });

  it('leaves out a check without a visit, and a page fetched before anyone taps it', () => {
    expect(isClick({ method: 'HEAD', userAgent: PHONE })).toBe(false);
    expect(isClick({ method: 'GET', userAgent: PHONE, purposes: [undefined, 'preview'] })).toBe(false);
    expect(isClick({ method: 'GET', userAgent: PHONE, purposes: ['prefetch;prerender'] })).toBe(false);
    expect(isClick({ method: 'GET', userAgent: PHONE, purposes: [undefined, undefined] })).toBe(true);
  });
});

describe('the service', () => {
  const row = (id: string, at: string, over: Record<string, unknown> = {}) => ({
    id, publishDate: new Date(at), publishedAt: new Date(at) as Date | null, intervalInDays: null as number | null,
    content: `<p>Post ${id}</p>`, releaseURL: `https://social.test/${id}` as string | null,
    integration: { id: 'ch1', name: 'Kett Plumbing', customName: null as string | null, providerIdentifier: 'facebook' },
    ...over,
  });
  const sandbox = { id: 'ch9', name: 'Test', customName: null as string | null, providerIdentifier: 'sandbox' };
  const link = (over: Record<string, unknown> = {}) => ({
    id: 'l1', code: 'abc2345', label: 'Instagram bio', url: 'https://kett.test/', campaignId: null as string | null,
    createdAt: new Date('2026-11-20T09:00:00Z'), blockedAt: null as Date | null, ...over,
  });
  // each time the sender's record says a post went out
  const send = (postId: string, at: string, rootId = postId) => ({ postId, rootId, releaseURL: `https://social.test/${postId}/${at.slice(0, 10)}`, updatedAt: new Date(at) });
  const make = (rows: ReturnType<typeof row>[] = [], links: ReturnType<typeof link>[] = [], sends: ReturnType<typeof send>[] = []) => {
    const within = (date: Date, from: Date, to: Date) => date >= from && date < to;
    const repo = {
      // as the queries do it
      sends: vi.fn(async (_org: string, from: Date, to: Date) => sends.filter((x) => within(x.updatedAt, from, to))),
      recorded: vi.fn(async (_org: string, ids: string[]) => new Map(ids.flatMap((id) => {
        const times = sends.filter((x) => x.postId === id).length;
        return times ? [[id, times] as const] : [];
      }))),
      posts: vi.fn(async (_org: string, ids: string[], from: Date, to: Date) =>
        rows.filter((r) => ids.includes(r.id) || within(r.publishedAt ?? r.publishDate, from, to))),
      failed: vi.fn(async (..._args: unknown[]) => 0),
      firstOut: vi.fn(async () => (rows.length ? rows[rows.length - 1].publishDate : null) as Date | null),
      links: vi.fn(async () => links),
      linkByCode: vi.fn(async (code: string) => {
        const found = links.find((l) => l.code === code);
        return found ? { ...found, organizationId: 'o1' } : null;
      }),
      campaignLink: vi.fn(async (_org: string, id: string) => links.find((l) => l.campaignId === id) ?? null),
      addLink: vi.fn(async (_org: string, data: { code: string; label: string; url: string; campaignId?: string }) =>
        link({ id: 'new', ...data, campaignId: data.campaignId ?? null }) as ReturnType<typeof link> | null),
      changeLink: vi.fn(async () => true),
      addClick: vi.fn(async () => ({ id: 'x' })),
      clicks: vi.fn(async () => new Map<string, number>()),
      firstClicks: vi.fn(async () => new Map<string, string>()),
      answer: vi.fn(async (_org: string, _month: string) => null as { answer: string; note: string | null; updatedAt: Date } | null),
      saveAnswer: vi.fn(async () => ({ id: 'a' })),
    };
    const performance = {
      refresh: vi.fn(async () => undefined),
      reported: vi.fn(async () => new Map<string, { reach: number | null; interactions: number | null }>()),
    };
    const plan = { assertActive: vi.fn(async () => undefined) };
    const limit = { allow: vi.fn(async () => true) };
    return { service: new BroughtService(repo as never, performance as never, plan as never, limit as never), repo, performance, plan, limit };
  };

  beforeEach(() => {
    vi.stubEnv('OURS_WHAT_IT_BROUGHT', 'true');
    vi.stubEnv('OURS_LINK_BASE_URL', 'https://app.example.test/go/');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('answers 404 to everything but the status while it is off, but its links still work', async () => {
    vi.stubEnv('OURS_WHAT_IT_BROUGHT', '');
    const { service, repo } = make([], [link()]);
    expect(service.status()).toEqual({ on: false });
    await expect(service.overview('o1', true)).rejects.toMatchObject({ status: 404 });
    await expect(service.answer('o1', true, 'o1', '2026-12', 'yes')).rejects.toMatchObject({ status: 404 });
    await expect(service.addLink('o1', 'o1', 'Bio', 'kett.test')).rejects.toMatchObject({ status: 404 });
    await expect(service.changeLink('o1', 'o1', 'l1', 'kett.test')).rejects.toMatchObject({ status: 404 });
    expect(await service.campaignAddress('o1', 'c1', 'Offer', 'https://kett.test/')).toBeNull();
    expect(repo.addLink).not.toHaveBeenCalled();
    expect(await service.open('abc2345', { method: 'GET', userAgent: PHONE }, NOW)).toContain('https://kett.test/');
    await vi.waitFor(() => expect(repo.addClick).toHaveBeenCalledTimes(1));
  });

  it('says it doesn’t know, rather than 0, for a new business', async () => {
    const { service, performance } = make();
    const page = await service.overview('o1', true, undefined, NOW);
    expect(page).toMatchObject({
      month: '2026-12', soFar: true, earlier: null, later: null, clicks: null, askAbout: null, links: [], linksLeft: 20,
      posts: { out: 0, checked: 0, reported: 0, interactions: null, list: [] },
      question: { answer: null, canAnswer: false },
    });
    expect(performance.refresh).not.toHaveBeenCalled();
  });

  it('counts real posts by channel, never the Sandbox’s, and only the figures it has', async () => {
    const { service, performance, repo } = make([
      row('a', '2026-12-20T09:00:00Z'),
      row('b', '2026-12-18T09:00:00Z', { releaseURL: 'javascript:alert(1)' }),
      row('c', '2026-12-10T09:00:00Z', { integration: { id: 'ch2', name: 'x', customName: 'Our Instagram', providerIdentifier: 'instagram' } }),
      row('t', '2026-12-09T09:00:00Z', { integration: sandbox }),
    ]);
    performance.reported.mockResolvedValue(new Map([['a', { reach: 90, interactions: 0 }], ['c', { reach: null, interactions: null }]]));
    repo.failed.mockResolvedValue(1);
    const { posts, question } = await service.overview('o1', true, undefined, NOW);
    expect(performance.reported).toHaveBeenCalledWith('o1', ['a', 'b', 'c']);
    expect(posts).toMatchObject({ out: 3, sandbox: 1, failed: 1, checked: 2, reported: 1, interactions: 0 });
    expect(posts.channels).toEqual(['Kett Plumbing', 'Our Instagram']);
    expect(repo.failed).toHaveBeenCalledWith('o1', new Date('2026-12-01T00:00:00Z'), NOW, ['a', 'b', 'c', 't']);
    expect(posts.list.map((p) => [p.id.split(':')[0], p.text, p.url, p.reach, p.interactions])).toEqual([
      ['a', 'Post a', 'https://social.test/a', 90, 0],
      ['b', 'Post b', null, null, null],
      ['c', 'Post c', 'https://social.test/c', null, null],
    ]);
    expect(question.canAnswer).toBe(true);
  });

  it('only waits for fresh figures when a post on the page is one we ask about and can still change', async () => {
    const { service, performance } = make([row('a', '2026-12-20T09:00:00Z'), row('old', '2026-10-20T09:00:00Z')]);
    // the owner's own posts: no platform is asked
    await service.overview('o1', true, undefined, NOW);
    expect(performance.refresh).not.toHaveBeenCalled();
    performance.reported.mockResolvedValue(new Map(['a', 'old'].map((id) => [id, { reach: null, interactions: null }])));
    await service.overview('o1', true, '2026-10', NOW);
    expect(performance.refresh).not.toHaveBeenCalled();
    performance.refresh.mockImplementation(async () => {
      performance.reported.mockResolvedValue(new Map([['a', { reach: 90, interactions: 4 }]]));
      return undefined;
    });
    expect((await service.overview('o1', true, undefined, NOW)).posts.interactions).toBe(4);
    expect(performance.refresh).toHaveBeenCalledTimes(1);
  });

  it('dates a post on the day it was where the business is', async () => {
    const { service } = make([row('s', '2026-07-14T23:30:00Z')]);
    expect((await service.overview('o1', true, '2026-07', NOW)).posts.list[0].day).toBe('2026-07-15');
  });

  it('counts each time a repeating post really went out, whatever became of it since', async () => {
    // every four weeks from 10 October, stopped after 5 December: the row
    // itself only remembers its last time, and no longer that it repeated
    const stopped = row('r', '2026-12-05T10:00:00Z');
    const failing = row('f', '2026-10-01T09:00:00Z', { publishedAt: null, intervalInDays: 7 });
    const sends = [
      send('r', '2026-12-05T10:00:00Z'), send('r', '2026-11-07T10:00:00Z'), send('r', '2026-10-10T09:00:00Z'),
      // twice in November, then it had a problem
      send('f', '2026-11-12T09:00:00Z'), send('f', '2026-11-05T09:00:00Z'),
      // a comment under it isn't a post
      send('comment', '2026-11-12T09:00:05Z', 'f'),
    ];
    const { service, performance } = make([stopped, failing], [], sends);
    const days = async (month: string) =>
      (await service.overview('o1', true, month, NOW)).posts.list.map((p) => [p.id.split(':')[0], p.day, p.url, p.repeats]);
    expect(await days('2026-10')).toEqual([['r', '2026-10-10', 'https://social.test/r/2026-10-10', true]]);
    expect(await days('2026-11')).toEqual([
      ['f', '2026-11-12', 'https://social.test/f/2026-11-12', true],
      ['r', '2026-11-07', 'https://social.test/r/2026-11-07', true],
      ['f', '2026-11-05', 'https://social.test/f/2026-11-05', true],
    ]);
    // a platform's figures are about its last time only, so none are shown
    expect(await days('2026-12')).toEqual([['r', '2026-12-05', 'https://social.test/r/2026-12-05', true]]);
    for (const [, ids] of performance.reported.mock.calls as unknown[][]) expect(ids).toEqual([]);
  });

  it('puts a post sent around midnight in one month only', async () => {
    const late = row('m', '2026-11-30T23:59:00Z', { publishedAt: new Date('2026-12-01T00:00:20Z') });
    const { service } = make([late], [], [send('m', '2026-11-30T23:59:58Z')]);
    expect((await service.overview('o1', true, '2026-11', NOW)).posts.out).toBe(1);
    expect((await service.overview('o1', true, '2026-12', NOW)).posts.out).toBe(0);
  });

  it('asks nothing about a month with only test posts', async () => {
    const { service } = make([row('t', '2026-12-09T09:00:00Z', { integration: sandbox })]);
    expect((await service.overview('o1', true, undefined, NOW)).question.canAnswer).toBe(false);
    await expect(service.answer('o1', true, 'o1', '2026-12', 'yes', undefined, NOW)).rejects.toMatchObject({ status: 400 });
  });

  it('opens on last month until something has gone out in this one, and goes no further than there is', async () => {
    const { service } = make([row('a', '2026-11-20T09:00:00Z')]);
    expect(await service.overview('o1', true, undefined, NOW)).toMatchObject({ month: '2026-11', soFar: false, earlier: null, later: '2026-12' });
    expect(await service.overview('o1', true, '2026-12', NOW)).toMatchObject({ month: '2026-12', earlier: '2026-11', later: null, askAbout: '2026-11' });
    await expect(service.overview('o1', true, '2027-01', NOW)).rejects.toMatchObject({ status: 400 });
    await expect(service.overview('o1', true, 'nonsense', NOW)).rejects.toMatchObject({ status: 400 });
  });

  it('asks about last month only until it is answered, and only the owner', async () => {
    const { service, repo } = make([row('b', '2026-12-10T09:00:00Z'), row('a', '2026-11-20T09:00:00Z')]);
    expect((await service.overview('o1', true, undefined, NOW)).askAbout).toBe('2026-11');
    expect(await service.overview('o1', false, undefined, NOW)).toMatchObject({ askAbout: null, question: { canAnswer: false } });
    const said = (answer: string, at: string) =>
      repo.answer.mockImplementation(async (_org, month) => (month === '2026-11' ? { answer, note: null, updatedAt: new Date(at) } : null));
    said('no', '2026-12-03T09:00:00Z');
    expect((await service.overview('o1', true, undefined, NOW)).askAbout).toBeNull();
    // said on 2 November, with most of the month to come: asked once more
    said('no', '2026-11-02T09:00:00Z');
    expect((await service.overview('o1', true, undefined, NOW)).askAbout).toBe('2026-11');
    expect((await service.overview('o1', true, '2026-11', NOW)).question).toMatchObject({ answer: 'no', early: true });
    expect((await service.overview('o1', false, '2026-11', NOW)).question.early).toBe(false);
    said('yes', '2026-11-02T09:00:00Z');
    expect((await service.overview('o1', true, undefined, NOW)).askAbout).toBeNull();
  });

  it('keeps what the owner wrote from anyone else in the business', async () => {
    const { service, repo } = make([row('a', '2026-12-10T09:00:00Z')]);
    repo.answer.mockResolvedValue({ answer: 'yes', note: 'Two boilers for Mrs Kett', updatedAt: NOW });
    expect((await service.overview('o1', true, undefined, NOW)).question).toMatchObject({ answer: 'yes', note: 'Two boilers for Mrs Kett', isOwner: true });
    expect((await service.overview('o1', false, undefined, NOW)).question).toMatchObject({ answer: 'yes', note: null, isOwner: false });
  });

  it('doesn’t take a campaign’s unused link for one that was counting', async () => {
    const { service, repo } = make([row('a', '2026-12-10T09:00:00Z')], [link({ campaignId: 'c1' })]);
    expect(await service.overview('o1', true, undefined, NOW)).toMatchObject({ clicks: null, links: [], linksLeft: 20 });
    // its first click shows that the email went out with it
    repo.firstClicks.mockResolvedValue(new Map([['l1', '2026-12-03']]));
    repo.clicks.mockResolvedValue(new Map([['l1', 1]]));
    expect((await service.overview('o1', true, undefined, NOW)).clicks)
      .toMatchObject({ total: 1, since: '2026-12-03', links: [{ id: 'l1', clicks: 1 }] });
    // and nothing is claimed about the month it was only made in
    expect((await service.overview('o1', true, '2026-11', NOW)).clicks).toBeNull();
  });

  it('gives clicks for the links that existed, and says from when it counted', async () => {
    const { service, repo } = make([row('a', '2026-10-20T09:00:00Z')], [link(), link({ id: 'l2', code: 'zzz2345', label: 'Email', createdAt: new Date('2026-12-02T09:00:00Z') })]);
    // before any link: unknown
    expect((await service.overview('o1', true, '2026-10', NOW)).clicks).toBeNull();
    // the month the first one was made: from that day, and without the later one
    const november = (await service.overview('o1', true, '2026-11', NOW)).clicks!;
    expect(november.since).toBe('2026-11-20');
    expect(november).toMatchObject({ total: 0, links: [{ id: 'l1', clicks: 0 }] });
    repo.clicks.mockResolvedValue(new Map([['l2', 5], ['l1', 2]]));
    const december = (await service.overview('o1', true, '2026-12', NOW)).clicks!;
    expect(december).toMatchObject({ total: 7, since: null });
    expect(december.links.map((l) => [l.label, l.address, l.clicks])).toEqual([
      ['Email', 'https://app.example.test/go/zzz2345', 5], ['Instagram bio', 'https://app.example.test/go/abc2345', 2],
    ]);
  });

  it('saves the owner’s own answer, and nobody else’s', async () => {
    const { service, repo } = make([row('a', '2026-12-10T09:00:00Z')]);
    await expect(service.answer('o1', false, 'o1', '2026-12', 'yes', undefined, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(service.answer('o1', true, 'o2', '2026-12', 'yes', undefined, NOW)).rejects.toMatchObject({ status: 409 });
    await expect(service.answer('o1', true, 'o1', '2027-01', 'yes', undefined, NOW)).rejects.toMatchObject({ status: 400 });
    expect(repo.saveAnswer).not.toHaveBeenCalled();
    await service.answer('o1', true, 'o1', '2026-12', 'yes', '  Two boilers ', NOW);
    expect(repo.saveAnswer).toHaveBeenLastCalledWith('o1', '2026-12', { answer: 'yes', note: 'Two boilers' });
    // a note belongs to a yes
    await service.answer('o1', true, 'o1', '2026-12', 'no', 'Two boilers', NOW);
    expect(repo.saveAnswer).toHaveBeenLastCalledWith('o1', '2026-12', { answer: 'no', note: null });
  });

  it('makes a counted link for a customer’s own page only', async () => {
    const { service, repo, plan } = make([], [link()]);
    const made = await service.addLink('o1', 'o1', ' Email  signature ', 'www.kett.test/book');
    expect(repo.addLink).toHaveBeenCalledWith('o1', { code: expect.stringMatching(/^[a-hjkmnp-z2-9]{7}$/), label: 'Email signature', url: 'https://www.kett.test/book' });
    expect(made.address).toMatch(/^https:\/\/app\.example\.test\/go\/[a-z2-9]{7}$/);
    for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://kett.test/x', 'https://user:pw@kett.test', 'kett', '', 'https://app.example.test/go/abc2345', 'http://APP.example.test/api/ours/go/abc2345/', 'app.example.test/go/abc2345?x=1']) {
      await expect(service.addLink('o1', 'o1', 'Bio', url), url).rejects.toMatchObject({ status: 400 });
    }
    await expect(service.addLink('o1', 'o1', ' ', 'kett.test')).rejects.toMatchObject({ status: 400 });
    await expect(service.addLink('o1', 'o1', 'instagram BIO', 'kett.test')).rejects.toMatchObject({ status: 400 });
    await expect(service.addLink('o1', 'o2', 'Bio', 'kett.test')).rejects.toMatchObject({ status: 409 });
    plan.assertActive.mockRejectedValueOnce(new Error('lapsed'));
    await expect(service.addLink('o1', 'o1', 'Bio', 'kett.test')).rejects.toThrow('lapsed');
    expect(repo.addLink).toHaveBeenCalledTimes(1);
  });

  it('leaves out the one character the database can’t keep', async () => {
    const { service, repo } = make([row('a', '2026-12-10T09:00:00Z')]);
    await service.addLink('o1', 'o1', 'Bio\0', 'kett.test/\0book');
    expect(repo.addLink).toHaveBeenCalledWith('o1', expect.objectContaining({ label: 'Bio', url: 'https://kett.test/book' }));
    await service.changeLink('o1', 'o1', 'l1\0', 'kett.test\0');
    expect(repo.changeLink).toHaveBeenCalledWith('o1', 'l1', 'https://kett.test');
    await service.answer('o1', true, 'o1', '2026-12', 'yes', 'Two \0boilers', NOW);
    expect(repo.saveAnswer).toHaveBeenCalledWith('o1', '2026-12', { answer: 'yes', note: 'Two boilers' });
  });

  it('sends nobody on, and gives nobody the address, once we switched a link off', async () => {
    const { service, repo } = make([], [link({ campaignId: 'c1', blockedAt: NOW })]);
    expect(await service.open('abc2345', { method: 'GET', userAgent: PHONE }, NOW)).toBeNull();
    expect(repo.addClick).not.toHaveBeenCalled();
    // the campaign's email goes back to the page's own address
    expect(await service.campaignAddress('o1', 'c1', 'Tea for two', 'https://kett.test/tea')).toBeNull();
    const { service: own } = make([], [link({ blockedAt: NOW })]);
    expect((await own.overview('o1', true, undefined, NOW)).links).toMatchObject([{ id: 'l1', blocked: true }]);
  });

  it('stops at twenty links, not counting campaigns’ own', async () => {
    const many = Array.from({ length: 20 }, (_, i) => link({ id: `l${i}`, label: `Place ${i}` }));
    const full = make([], many);
    await expect(full.service.addLink('o1', 'o1', 'Bio', 'kett.test')).rejects.toMatchObject({ status: 400 });
    many[0] = link({ id: 'c', campaignId: 'c1' });
    await expect(make([], many).service.addLink('o1', 'o1', 'Bio', 'kett.test')).resolves.toMatchObject({ label: 'Bio' });
  });

  it('changes where a link goes only for the business that owns it', async () => {
    const { service, repo } = make([], [link()]);
    await service.changeLink('o1', 'o1', 'l1', 'kett.test/new');
    expect(repo.changeLink).toHaveBeenCalledWith('o1', 'l1', 'https://kett.test/new');
    repo.changeLink.mockResolvedValue(false);
    await expect(service.changeLink('o1', 'o1', 'other', 'kett.test')).rejects.toMatchObject({ status: 404 });
  });

  it('sends people on with a label for the website’s own statistics, and counts them on the business’s day', async () => {
    const { service, repo } = make([], [link({ url: 'https://kett.test/book?day=mon' })]);
    const page = new URL((await service.open('ABC2345', { method: 'GET', userAgent: PHONE }, new Date('2026-06-30T23:30:00Z')))!);
    expect([page.origin + page.pathname, ...['day', 'utm_source', 'utm_medium', 'utm_campaign'].map((k) => page.searchParams.get(k))])
      .toEqual(['https://kett.test/book', 'mon', 'instagram-bio', 'link', 'instagram-bio-2026-11-20']);
    await vi.waitFor(() => expect(repo.addClick).toHaveBeenCalledWith('o1', 'l1', '2026-07-01'));
    // a robot is sent on too, and not counted
    expect(await service.open('abc2345', { method: 'GET', userAgent: 'Twitterbot/1.0' }, NOW)).toContain('kett.test');
    await vi.waitFor(() => expect(repo.addClick).toHaveBeenCalledTimes(1));
    expect(await service.open('nothere', { method: 'GET', userAgent: PHONE }, NOW)).toBeNull();
    // nothing that can't be a code reaches the database
    repo.linkByCode.mockClear();
    for (const code of ['\0', 'a'.repeat(17), '../x', 'ab-c']) expect(await service.open(code, { method: 'GET', userAgent: PHONE }, NOW)).toBeNull();
    expect(repo.linkByCode).not.toHaveBeenCalled();
  });

  it('sends everyone on, but stops counting one network that keeps opening the link', async () => {
    const { service, repo, limit } = make([], [link()]);
    limit.allow.mockResolvedValue(false);
    expect(await service.open('abc2345', { method: 'GET', userAgent: PHONE, source: '203.0.113.9' }, NOW)).toContain('https://kett.test/');
    expect(limit.allow).toHaveBeenCalledWith('l1', '203.0.113.9');
    await new Promise((done) => setTimeout(done));
    expect(repo.addClick).not.toHaveBeenCalled();
  });

  it('keeps an owner’s own label, and sends people on even when the click can’t be saved', async () => {
    const { service, repo } = make([], [link({ url: 'https://kett.test/?utm_source=mine' })]);
    repo.addClick.mockRejectedValue(new Error('database away'));
    expect(await service.open('abc2345', { method: 'GET', userAgent: PHONE }, NOW)).toBe('https://kett.test/?utm_source=mine');
  });

  it('gives a campaign’s email one counted address, and never breaks the campaign', async () => {
    const { service, repo } = make([], [link({ campaignId: 'c1' })]);
    expect(await service.campaignAddress('o1', 'c1', 'Tea for two', 'https://kett.test/tea')).toBe('https://app.example.test/go/abc2345');
    expect(repo.addLink).not.toHaveBeenCalled();
    await service.campaignAddress('o1', 'c2', 'Tea for two', 'https://kett.test/tea');
    expect(repo.addLink).toHaveBeenCalledWith('o1', expect.objectContaining({ campaignId: 'c2', label: 'Email: Tea for two', url: 'https://kett.test/tea' }));
    expect(await service.campaignAddress('o1', 'c3', 'Tea for two', null)).toBeNull();
    repo.campaignLink.mockRejectedValue(new Error('database away'));
    expect(await service.campaignAddress('o1', 'c4', 'Tea for two', 'https://kett.test/tea')).toBeNull();
  });

  it('answers on the API’s own address until a shorter one is set', () => {
    expect(linkBase({ NEXT_PUBLIC_BACKEND_URL: 'https://app.example.test/api' } as never)).toBe('https://app.example.test/api/ours/go');
    expect(linkBase({ OURS_LINK_BASE_URL: 'https://go.example.test/' } as never)).toBe('https://go.example.test');
  });
});
