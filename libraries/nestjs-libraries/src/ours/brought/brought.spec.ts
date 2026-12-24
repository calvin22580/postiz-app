// OURS: "What this brought you" shows only what was counted: a number we
// don't have is null and never 0, test posts and robots are left out, one
// business never sees another's, and nothing answers while it is off.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BroughtService } from '@gitroom/nestjs-libraries/ours/brought/brought.service';
import { isClick, linkBase } from '@gitroom/nestjs-libraries/ours/brought/brought.config';
import { isMonth, monthOf, monthPlus, monthRange, outIn } from '@gitroom/nestjs-libraries/ours/brought/brought.month';

vi.mock('@gitroom/nestjs-libraries/ours/captions/caption.service', () => ({ BUSINESS_SWITCHED: 'switched', CaptionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));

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

  const post = (publishDate: string, publishedAt: string | null, intervalInDays: number | null = null) => ({
    publishDate: new Date(publishDate), publishedAt: publishedAt ? new Date(publishedAt) : null, intervalInDays,
  });
  const december = monthRange('2026-12', TZ);

  it('puts a post in the month it really went out', () => {
    expect(outIn(post('2026-11-30T23:58:00Z', '2026-12-01T00:01:00Z'), december)).toEqual(new Date('2026-12-01T00:01:00Z'));
    expect(outIn(post('2026-12-05T10:00:00Z', null), december)).toEqual(new Date('2026-12-05T10:00:00Z'));
    expect(outIn(post('2026-12-31T23:59:00Z', '2027-01-01T00:00:00Z'), december)).toBeNull();
  });

  it('counts a repeating post once in each month one of its dates falls in, until it last went out', () => {
    // every four weeks from 10 October, last out on 2 January
    const monthly = post('2026-10-10T09:00:00Z', '2027-01-02T09:00:00Z', 28);
    const [oct, nov, dec, jan, feb] = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map((m) => outIn(monthly, monthRange(m, TZ))?.toISOString().slice(0, 10));
    expect([oct, nov, dec, jan, feb]).toEqual(['2026-10-10', '2026-11-07', '2026-12-05', '2027-01-02', undefined]);
    // every 60 days: nothing in November
    expect(outIn(post('2026-10-10T09:00:00Z', '2026-12-09T09:00:00Z', 60), monthRange('2026-11', TZ))).toBeNull();
    // not before it started
    expect(outIn(post('2027-01-05T09:00:00Z', '2027-02-05T09:00:00Z', 7), december)).toBeNull();
  });
});

describe('what counts as a click', () => {
  it.each([
    ['a phone', PHONE],
    ['a computer', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'],
    ['Instagram’s own browser', `${PHONE} Instagram 400.0.0.0.0 (iPhone17,1)`],
    ['Facebook’s own browser', `${PHONE} [FBAN/FBIOS;FBAV/500.0]`],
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
    ['WhatsApp’s preview', 'WhatsApp/2.23.20.0'],
    ['a browser without a screen', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/140.0 Safari/537.36'],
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
    createdAt: new Date('2026-11-20T09:00:00Z'), ...over,
  });
  const make = (rows: ReturnType<typeof row>[] = [], links: ReturnType<typeof link>[] = []) => {
    const repo = {
      // as the query does it: this org's posts that could be in the range
      published: vi.fn(async (_org: string, from: Date, to: Date) =>
        rows.filter((r) => (r.publishedAt ?? r.publishDate) >= from && ((r.publishedAt ?? r.publishDate) < to || !!r.intervalInDays))),
      failed: vi.fn(async () => 0),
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
      answer: vi.fn(async (_org: string, _month: string) => null as { answer: string; note: string | null; updatedAt: Date } | null),
      saveAnswer: vi.fn(async () => ({ id: 'a' })),
    };
    const performance = {
      refresh: vi.fn(async () => undefined),
      reported: vi.fn(async () => new Map<string, { reach: number | null; interactions: number | null }>()),
    };
    const plan = { assertActive: vi.fn(async () => undefined) };
    return { service: new BroughtService(repo as never, performance as never, plan as never), repo, performance, plan };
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
    expect(repo.addClick).toHaveBeenCalledTimes(1);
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
    expect(posts.channels.map((c) => [c.name, c.posts])).toEqual([['Kett Plumbing', 2], ['Our Instagram', 1]]);
    expect(posts.list.map((p) => [p.id, p.text, p.url, p.reach, p.interactions])).toEqual([
      ['a', 'Post a', 'https://social.test/a', 90, 0],
      ['b', 'Post b', null, null, null],
      ['c', 'Post c', 'https://social.test/c', null, null],
    ]);
    expect(question.canAnswer).toBe(true);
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
    repo.answer.mockImplementation(async (_org, month) => (month === '2026-11' ? { answer: 'no', note: null, updatedAt: NOW } : null));
    expect((await service.overview('o1', true, undefined, NOW)).askAbout).toBeNull();
  });

  it('gives clicks for the links that existed, and says from when it counted', async () => {
    const { service, repo } = make([row('a', '2026-10-20T09:00:00Z')], [link(), link({ id: 'l2', code: 'zzz2345', label: 'Email', createdAt: new Date('2026-12-02T09:00:00Z') })]);
    // before any link: unknown
    expect((await service.overview('o1', true, '2026-10', NOW)).clicks).toBeNull();
    // the month the first one was made: from that day, and without the later one
    const november = (await service.overview('o1', true, '2026-11', NOW)).clicks!;
    expect(november.since).toEqual(new Date('2026-11-20T09:00:00Z'));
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
    for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://kett.test/x', 'https://user:pw@kett.test', 'kett', '', 'https://app.example.test/go/abc2345']) {
      await expect(service.addLink('o1', 'o1', 'Bio', url), url).rejects.toMatchObject({ status: 400 });
    }
    await expect(service.addLink('o1', 'o1', ' ', 'kett.test')).rejects.toMatchObject({ status: 400 });
    await expect(service.addLink('o1', 'o1', 'instagram BIO', 'kett.test')).rejects.toMatchObject({ status: 400 });
    await expect(service.addLink('o1', 'o2', 'Bio', 'kett.test')).rejects.toMatchObject({ status: 409 });
    plan.assertActive.mockRejectedValueOnce(new Error('lapsed'));
    await expect(service.addLink('o1', 'o1', 'Bio', 'kett.test')).rejects.toThrow('lapsed');
    expect(repo.addLink).toHaveBeenCalledTimes(1);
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
    expect(repo.addClick).toHaveBeenCalledWith('o1', 'l1', '2026-07-01');
    // a robot is sent on too, and not counted
    expect(await service.open('abc2345', { method: 'GET', userAgent: 'Twitterbot/1.0' }, NOW)).toContain('kett.test');
    expect(repo.addClick).toHaveBeenCalledTimes(1);
    expect(await service.open('nothere', { method: 'GET', userAgent: PHONE }, NOW)).toBeNull();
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
