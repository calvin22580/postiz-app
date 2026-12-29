// OURS (2026-12-27): the free "three posts" page. Made-up websites and a
// stand-in for Claude: no SDK client, database or network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { HttpException } from '@nestjs/common';
import sharp from 'sharp';
import { longDate } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { THREE_POSTS_ABOUT_MAX, THREE_POSTS_TOKEN, ThreePost, threePostsCaps, threePostsMode } from '@gitroom/helpers/ours/three.posts';

const makeClient = vi.hoisted(() => vi.fn<(options?: unknown) => object>());
vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  return { ...sdk, default: new Proxy(sdk.default, { construct: (_target, args) => makeClient(args[0]) }) };
});
const redis = vi.hoisted(() => ({ eval: vi.fn(), status: 'ready' }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));

import { costUsd } from '../ai/ai.pricing';
import { CrawlError } from '../crawler/website.crawler';
import { AnthropicCaptionChecker } from '../captions/checkers/anthropic.caption.checker';
import { AnthropicCaptionWriter } from '../captions/writers/anthropic.caption.writer';
import { AnthropicProfileExtractor } from '../profile/extractors/anthropic.profile.extractor';
import { AnthropicPhotoPostsMaker } from '../photo-posts/makers/anthropic.photo.posts.maker';
import { CHILD_REASON, FILE_REASON, SMALL_REASON } from '../photo-posts/photo.posts.plan';
import { LOOK_SIDE, smallCopy } from '../photos/photo.image';
import {
  API_EXTRA_TOKENS, CALL_MS, mostTokens, PHOTO_TOKENS, THREE_POSTS_MODEL, THREE_POSTS_PHOTO_MODEL, THREE_POSTS_PHOTO_STEPS,
  THREE_POSTS_STEPS, threePostsClient,
} from './three.posts.client';
import { ThreePostsRepository } from './three.posts.repository';
import { AT_ONCE, THREE_POSTS_ORG, ThreePostsService } from './three.posts.service';

const usage = { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const answer = (body: unknown, stop_reason = 'end_turn') => ({
  model: THREE_POSTS_MODEL, usage, stop_reason, content: [{ type: 'text', text: JSON.stringify(body) }],
});
const HOME = 'https://bakery.example/';
const page = {
  url: HOME, title: 'Example Bakery',
  text: 'Example Bakery is a family bakery in Leeds. We bake sourdough bread every morning. We make birthday cakes to order.',
};
const claim = (field: string, value: string, quote: string) => ({ field, value, sources: [{ url: HOME, quote }] });
const NAME = claim('businessName', 'Example Bakery', 'Example Bakery is a family bakery in Leeds.');
const BREAD = claim('services', 'Sourdough bread', 'We bake sourdough bread every morning.');

const env = { ...process.env };
beforeEach(() => {
  vi.clearAllMocks();
  redis.eval.mockResolvedValue(1);
  // whatever is set where the tests run
  for (const name of Object.keys(process.env)) if (/^OURS_(THREE_POSTS|TURNSTILE)_/.test(name)) delete process.env[name];
  Object.assign(process.env, { JWT_SECRET: 'made up', REDIS_URL: 'redis://made-up', FRONTEND_URL: 'https://app.example', OURS_THREE_POSTS: 'demo' });
});
afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const useAi = () =>
  Object.assign(process.env, {
    OURS_THREE_POSTS: 'ai', OURS_THREE_POSTS_ANTHROPIC_KEY: 'its own key',
    OURS_TURNSTILE_SITE_KEY: 'site', OURS_TURNSTILE_SECRET_KEY: 'secret',
  });

describe('its switch and caps', () => {
  it('is off unless switched on, and real AI needs its own key and the robot check', () => {
    expect(threePostsMode({})).toBeUndefined();
    expect(threePostsMode({ OURS_THREE_POSTS: 'true' })).toBeUndefined();
    expect(threePostsMode({ OURS_THREE_POSTS: 'demo' })).toBe('demo');
    const on = {
      OURS_THREE_POSTS: 'ai', OURS_THREE_POSTS_ANTHROPIC_KEY: 'k', OURS_TURNSTILE_SITE_KEY: 's', OURS_TURNSTILE_SECRET_KEY: 't',
    };
    expect(threePostsMode(on)).toBe('ai');
    for (const name of Object.keys(on)) expect(threePostsMode({ ...on, [name]: '' })).toBeUndefined();
    // the app's own key is not borrowed
    expect(threePostsMode({ ...on, OURS_THREE_POSTS_ANTHROPIC_KEY: '', ANTHROPIC_API_KEY: 'k' })).toBeUndefined();
  });

  it('keeps the caps to whole numbers under a ceiling', () => {
    expect(threePostsCaps({})).toEqual({ day: 30, month: 300 });
    expect(threePostsCaps({ OURS_THREE_POSTS_DAILY: '0', OURS_THREE_POSTS_MONTHLY: '1000' })).toEqual({ day: 0, month: 1000 });
    for (const wrong of ['', '-1', '1e3', '5.5', '300x', '99999', 'Infinity']) {
      expect(threePostsCaps({ OURS_THREE_POSTS_DAILY: wrong, OURS_THREE_POSTS_MONTHLY: wrong })).toEqual({ day: 30, month: 300 });
    }
  });
});

describe('what one preview can cost', () => {
  const sent: any[] = [];
  const client = (message: object = answer({})) => ({
    beta: { messages: { stream: vi.fn((body: any, options: any) => {
      sent.push({ body, options });
      return { finalMessage: async () => message };
    }) } },
  });
  beforeEach(() => void (sent.length = 0));
  const small = { model: 'claude-opus-5-6', max_tokens: 64_000, messages: [{ role: 'user' as const, content: 'Hello' }] };

  it.each([
    ['pages', THREE_POSTS_STEPS, 0.38],
    ['photos', THREE_POSTS_PHOTO_STEPS, 0.367],
  ])('is at most 40 US cents, whatever the %s say', (_, steps, dollars) => {
    // a token is at least one byte
    const most = steps.reduce((sum, step) => sum + costUsd(step.model, mostTokens(step))!, 0);
    expect(most).toBeCloseTo(dollars, 3);
    expect(most).toBeLessThan(0.4);
  });

  it('fixes the model, the length and the service, and logs every call', async () => {
    const log = vi.fn(async () => {});
    const guarded = threePostsClient(THREE_POSTS_STEPS, log, client() as any);
    for (const step of THREE_POSTS_STEPS) {
      await guarded.beta.messages.stream({
        ...small, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: { effort: 'low' }, system: [{ type: 'text', text: 'Be kind', cache_control: { type: 'ephemeral' } }],
      } as any).finalMessage();
      const { body, options } = sent.at(-1);
      expect(body).toEqual({
        model: THREE_POSTS_MODEL, max_tokens: step.output, service_tier: 'standard_only',
        output_config: { effort: 'low' }, system: [{ type: 'text', text: 'Be kind' }], messages: small.messages,
      });
      expect(options).toMatchObject({ maxRetries: 0, fetchOptions: { redirect: 'error' } });
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(log).toHaveBeenLastCalledWith(step.feature, expect.objectContaining({ model: THREE_POSTS_MODEL }));
    }
    await expect(guarded.beta.messages.stream(small).finalMessage()).rejects.toThrow('made all its calls');
    expect(sent).toHaveLength(3);
  });

  it('counts a photo by its size on the screen, and sends no more of them than it should', async () => {
    // a token for each 28 x 28 pixels, at the largest a photo is ever sent
    expect(Math.ceil(LOOK_SIDE / 28) ** 2).toBe(PHOTO_TOKENS);
    const guarded = threePostsClient(THREE_POSTS_PHOTO_STEPS, vi.fn(async () => {}), client() as any);
    const image = { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: 'a'.repeat(300_000) } };
    const ask = (count: number) =>
      guarded.beta.messages.stream({ ...small, messages: [{ role: 'user', content: Array(count).fill(image) }] }).finalMessage();
    await ask(3);
    expect(sent.at(-1).body).toMatchObject({ model: THREE_POSTS_PHOTO_MODEL, max_tokens: 8_000 });
    await expect(ask(4)).rejects.toThrow('too big');
    expect(sent).toHaveLength(1);
  });

  it('has room for three photos and everything they are asked with', async () => {
    const guarded = threePostsClient(THREE_POSTS_PHOTO_STEPS, vi.fn(async () => {}), client(answer({ photos: [], posts: [], texts: [] })) as any);
    const maker = new AnthropicPhotoPostsMaker(guarded, 'x', 'x');
    const input = {
      photos: [1, 2, 3].map(() => Buffer.alloc(200_000)), tone: 'friendly and plain', platforms: ['facebook' as const],
      facts: [{ id: 'about', field: 'whatTheyDo' as const, value: '€'.repeat(THREE_POSTS_ABOUT_MAX) }],
      goOut: { first: 'Wednesday 30 September 2026', last: 'Wednesday 30 September 2026' },
    };
    const posts = ['1', '2', '3'].map((photo) => ({ key: `p${photo}`, photos: [photo], texts: { facebook: 'x'.repeat(1500) } }));
    await maker.write(input);
    await maker.check(input, posts, posts.map(({ key }) => ({ key, platform: 'facebook' as const, problem: 'not in the facts: '.padEnd(100, 'x') })));
    expect(sent).toHaveLength(2);
  });

  it('never sends a request that is too big', async () => {
    const guarded = threePostsClient(THREE_POSTS_STEPS, vi.fn(), client() as any);
    const big = { ...small, messages: [{ role: 'user' as const, content: '€'.repeat(THREE_POSTS_STEPS[0].bytes / 3) }] };
    await expect(guarded.beta.messages.stream(big).finalMessage()).rejects.toThrow('too big');
    expect(sent).toHaveLength(0);
  });

  it('logs an answer that did not fit the format, and refuses it', async () => {
    const log = vi.fn(async () => {});
    const guarded = threePostsClient(THREE_POSTS_STEPS, log, client(answer({}, 'schema_enforcement_failed')) as any);
    await expect(guarded.beta.messages.stream(small).finalMessage()).rejects.toThrow('format');
    expect(log).toHaveBeenCalledOnce();
  });

  it('logs the most a call can cost when it is cut off, and nothing when it is refused', async () => {
    const log = vi.fn(async () => {});
    const failing = (error: Error) => ({ beta: { messages: { stream: () => ({ finalMessage: async () => { throw error; } }) } } });
    const { APIUserAbortError, RateLimitError } = await vi.importActual<typeof import('@anthropic-ai/sdk')>('@anthropic-ai/sdk');
    await expect(threePostsClient(THREE_POSTS_STEPS, log, failing(new APIUserAbortError()) as any).beta.messages.stream(small).finalMessage()).rejects.toThrow();
    const [read] = THREE_POSTS_STEPS;
    expect(log.mock.calls).toEqual([[read.feature, expect.objectContaining({
      model: THREE_POSTS_MODEL, inputTokens: read.bytes + API_EXTRA_TOKENS, outputTokens: read.output,
    })]]);
    const busy = new RateLimitError(429, undefined, 'busy', new Headers());
    await expect(threePostsClient(THREE_POSTS_STEPS, log, failing(busy) as any).beta.messages.stream(small).finalMessage()).rejects.toThrow('busy');
    expect(log).toHaveBeenCalledOnce();
  });

  it('has room for the longest pages and the most facts we send', async () => {
    const text = 'We fit kitchens and bathrooms in Leeds, York and Harrogate.\n'.repeat(100);
    const pages = [1, 2, 3, 4].map((n) => ({
      url: `${HOME}a-fairly-long-address-for-a-page/number-${n}`, title: 'T'.repeat(200), text: text.slice(0, 6000),
    }));
    const facts = Array.from({ length: 40 }, (_, i) => ({
      id: `services.${i}`, field: 'services' as const, value: `Fitted kitchens and bathrooms, designed with you, number ${i}`,
    }));
    const guarded = threePostsClient(THREE_POSTS_STEPS, vi.fn(async () => {}), client(answer({ posts: [], results: [] })) as any);
    // only the size matters here: the answers are empty
    await new AnthropicProfileExtractor(guarded, 'x').extract(pages).catch(() => {});
    await new AnthropicCaptionWriter(guarded, 'x').write({
      facts, tone: 'friendly and plain', days: ['Monday', 'Wednesday', 'Friday'],
      dates: ['2027-01-04', '2027-01-06', '2027-01-08'], platforms: ['facebook'],
    }).catch(() => {});
    await new AnthropicCaptionChecker(guarded, 'x').check({
      facts, captions: [0, 1, 2].map((day) => ({ key: `${day}:facebook`, platform: 'facebook', text: 'x'.repeat(2000), postsAt: 'Monday' })),
    }).catch(() => {});
    const sizes = sent.map(({ body }) => Buffer.byteLength(JSON.stringify(body)));
    expect(sizes).toHaveLength(3);
    sizes.forEach((size, i) => expect(size, THREE_POSTS_STEPS[i].feature).toBeLessThan(THREE_POSTS_STEPS[i].bytes));
  });
});

// In memory, and only what the service asks of it.
function fixture({ crawl, used = {}, claims = [true, true] }: { crawl?: () => Promise<any>; used?: any; claims?: boolean[] } = {}) {
  const rows: any[] = [];
  const matches = (row: any, where: any) => Object.entries(where).every(([key, value]: any) =>
    value?.equals ? JSON.stringify(row[key]) === JSON.stringify(value.equals) : value?.gt ? row[key] > value.gt : value?.lt ? row[key] && row[key] < value.lt : (row[key] ?? null) === value);
  const model = {
    create: vi.fn(async ({ data }: any) => {
      rows.push({ id: `row${rows.length}`, state: 'READING', createdAt: new Date(), organizationId: null, ...data });
      return { id: rows.at(-1).id };
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      const found = rows.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    }),
    findFirst: vi.fn(async ({ where }: any) => rows.find((row) => matches(row, where)) || null),
    deleteMany: vi.fn(async ({ where }: any) => {
      const kept = rows.filter((row) => !matches(row, where));
      rows.splice(0, rows.length, ...kept);
    }),
  };
  const repository = new ThreePostsRepository({ model: { oursThreePosts: model } } as any);
  const answers = [...claims];
  const plans = { getUsage: vi.fn(async () => used), claim: vi.fn(async () => answers.shift() ?? true) };
  const crawler = { crawl: vi.fn(crawl || (async () => ({ pages: [page], skipped: [] }))) };
  const aiUsage = { logCall: vi.fn(async () => {}) };
  const service = new ThreePostsService(repository, plans as any, crawler as any, aiUsage as any);
  const start = (body = {}) => service.start({ website: 'bakery.example', mine: true, ...body }, '192.0.2.1');
  const finished = async (token: string) => {
    await vi.waitFor(() => expect(['READY', 'FAILED']).toContain(rows.at(-1).state));
    return service.status(token);
  };
  return { rows, model, repository, plans, crawler, aiUsage, service, start, finished };
}
const status = (promise: Promise<unknown>) =>
  promise.then(() => 200, (e) => (e instanceof HttpException ? e.getStatus() : e));

describe('a preview', () => {
  it('writes posts from the website, each with the page it rests on', async () => {
    const f = fixture();
    const { token } = await f.start();
    expect(token).toMatch(THREE_POSTS_TOKEN);
    const result = await f.finished(token);
    expect(result).toMatchObject({ state: 'ready', demo: true, website: HOME });
    if (result.state !== 'ready') return;
    expect(result.posts.length).toBeGreaterThan(0);
    expect(result.posts.length).toBeLessThanOrEqual(3);
    for (const post of result.posts) {
      expect(post.from.length).toBeGreaterThan(0);
      for (const source of post.from) expect(page.text + page.title).toContain(source.quote);
    }
    // the stand-in counts towards the caps like the real thing
    expect(f.plans.claim.mock.calls.map((c: any[]) => [c[0], c[1].slice(0, 4), c[3]])).toEqual([
      [THREE_POSTS_ORG, 'day:', 30], [THREE_POSTS_ORG, 'mont', 300],
    ]);
    expect(makeClient).not.toHaveBeenCalled();
    // a copy of the database opens nobody's posts
    expect(JSON.stringify(f.rows)).not.toContain(token);
  });

  it('writes with Claude, drops what the check fails, and logs the cost', async () => {
    useAi();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, action: 'three-posts', hostname: 'app.example' }))));
    const f = fixture();
    const post = (day: number, text: string, factIds: string[]) => ({
      day, theme: 'Bread', captions: [{ platform: 'facebook', text, factIds }],
    });
    const good = 'Example Bakery bakes sourdough bread every morning in Leeds. Come and say hello.';
    const answers = [
      { claims: [NAME, BREAD, claim('location', 'Leeds', 'Example Bakery is a family bakery in Leeds.'), claim('services', 'Wedding cakes', 'We make wedding cakes.')] },
      { posts: [post(0, good, ['businessName.0', 'services.0']), post(1, 'Example Bakery has won five awards for its bread in Leeds.', ['businessName.0'])] },
      { results: [
        { key: '0:facebook', verdict: 'pass', claims: [{ claim: 'in Leeds', factId: 'location.0' }], text: '' },
        { key: '1:facebook', verdict: 'drop', claims: [], text: '' },
      ] },
    ];
    const bodies: any[] = [];
    makeClient.mockReturnValue({ beta: { messages: { stream: (body: any) => {
      bodies.push(body);
      return { finalMessage: async () => answer(answers[bodies.length - 1]) };
    } } } });
    const result = await f.finished((await f.start({ check: 'yes' })).token);
    expect(makeClient).toHaveBeenCalledWith({ apiKey: 'its own key' });
    expect(result).toMatchObject({ state: 'ready', demo: false, businessName: 'Example Bakery' });
    if (result.state !== 'ready') return;
    expect(result.posts.map((p) => p.text)).toEqual([good]);
    expect(result.posts[0].from).toContainEqual({ value: 'Sourdough bread', url: HOME, quote: 'We bake sourdough bread every morning.' });
    // the writer didn't say so, the checker did
    expect(result.posts[0].from.map((s) => s.value)).toEqual(['Example Bakery', 'Sourdough bread', 'Leeds']);
    // not on the website, so the writer never saw it
    expect(JSON.stringify(bodies[1])).not.toContain('Wedding cakes');
    expect(f.aiUsage.logCall.mock.calls.map((c: any[]) => c.slice(0, 2))).toEqual(
      THREE_POSTS_STEPS.map((step) => [THREE_POSTS_ORG, step.feature])
    );
  });

  it('shows no posts at all when the check fails', async () => {
    useAi();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, action: 'three-posts', hostname: 'app.example' }))));
    const f = fixture();
    let calls = 0;
    makeClient.mockReturnValue({ beta: { messages: { stream: () => ({ finalMessage: async () => {
      calls++;
      if (calls === 3) throw new Error('unavailable');
      return answer(calls === 1
        ? { claims: [NAME, BREAD] }
        : { posts: [{ day: 0, theme: 'Bread', captions: [{ platform: 'facebook', text: 'Example Bakery bakes sourdough bread.', factIds: ['businessName.0'] }] }] });
    } }) } } });
    expect(await f.finished((await f.start({ check: 'yes' })).token)).toMatchObject({ state: 'failed', problem: 'failed', website: HOME });
    expect(calls).toBe(3);
  });

  it.each([
    ['nothing', []],
    ['about another post', [{ key: '1:facebook', verdict: 'pass', claims: [], text: '' }]],
  ])('leaves out a post when the check says %s about it', async (_, results) => {
    useAi();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, action: 'three-posts', hostname: 'app.example' }))));
    const f = fixture();
    const answers = [
      { claims: [NAME, BREAD] },
      { posts: [{ day: 0, theme: 'Bread', captions: [{ platform: 'facebook', text: 'Example Bakery customers love every loaf.', factIds: ['businessName.0'] }] }] },
      { results },
    ];
    makeClient.mockReturnValue({ beta: { messages: { stream: () => ({ finalMessage: async () => answer(answers.shift()) }) } } });
    expect(await f.finished((await f.start({ check: 'yes' })).token)).toMatchObject({ state: 'failed', problem: 'thin' });
    expect(answers).toEqual([]);
  });

  it.each([
    ['robots', new CrawlError('This website asks automated readers to stay away (robots.txt), so we did not read it.')],
    ['address', new CrawlError('We could not open that address.')],
    ['failed', new Error('something else')],
  ])('says %s when the website could not be read, and uses none of the allowance', async (problem, error) => {
    const f = fixture({ crawl: async () => { throw error; } });
    expect(await f.finished((await f.start()).token)).toMatchObject({ state: 'failed', problem, website: HOME });
    expect(f.plans.claim).not.toHaveBeenCalled();
  });

  it('writes nothing from a website that says too little', async () => {
    const f = fixture({ crawl: async () => ({ pages: [{ url: HOME, title: '', text: 'Coming soon' }], skipped: [] }) });
    expect(await f.finished((await f.start()).token)).toMatchObject({ state: 'failed', problem: 'thin', website: HOME });
  });

  it('reads as failed once it can no longer finish', async () => {
    const f = fixture({ crawl: () => new Promise(() => {}) });
    const { token } = await f.start();
    expect(await f.service.status(token)).toEqual({ state: 'reading' });
    // not before reading and all three calls have had their time
    f.rows[0].createdAt = new Date(Date.now() - 25_000 - 3 * CALL_MS);
    expect(await f.service.status(token)).toEqual({ state: 'reading' });
    f.rows[0].createdAt = new Date(Date.now() - 10 * 60_000);
    expect(await f.service.status(token)).toMatchObject({ state: 'failed', problem: 'failed', website: HOME });
  });
});

const photo = async (size = 1200) =>
  sharp({ create: { width: size, height: Math.round(size * 0.75), channels: 3, background: '#446688' } }).jpeg().toBuffer();
const useClaude = (...answers: object[]) => {
  const bodies: any[] = [];
  useAi();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, action: 'three-posts', hostname: 'app.example' }))));
  makeClient.mockReturnValue({ beta: { messages: { stream: (body: any) => {
    bodies.push(body);
    return { finalMessage: async () => {
      if (!answers[bodies.length - 1]) throw new Error('unavailable');
      return answer(answers[bodies.length - 1]);
    } };
  } } } });
  return bodies;
};
const seen = (n: number, more = {}) => ({ photo: String(n), people: 'none', private: 'none', unsafe: false, question: '', ...more });
const written = (n: number, text: string) => ({ photos: [String(n)], texts: [{ platform: 'facebook', text }] });
const passed = (n: number, text: string) => ({ key: `p${n}`, platform: 'facebook', ok: !!text, text });

describe('a preview from photos', () => {
  beforeEach(() => void (process.env.OURS_PHOTO_POSTS = 'true'));
  const TILES = 'Herringbone tiles behind the bath, cut in tight round the taps.';
  const PATH = 'I laid this path round the pond, with room beside it for planting.';
  const send = (f: ReturnType<typeof fixture>, files: Buffer[], body = {}) =>
    f.service.startPhotos({ about: ' Plumber in Leeds ', mine: 'true', check: 'yes', ...body }, files, () => {});

  it('writes with the app’s own maker, and never stores a photo', async () => {
    const f = fixture();
    const bodies = useClaude(
      { photos: [seen(1, { use: 'post' }), seen(2, { use: 'post' }), seen(3, { use: 'blurred' })], posts: [written(1, TILES), written(2, PATH)] },
      { photos: [seen(1), seen(2, { people: 'child' }), seen(3)], texts: [passed(1, TILES), passed(2, PATH)] }
    );
    const { token, id } = await send(f, [await photo(), await photo(), await photo()]);
    const result = await f.finished(token);
    expect(result).toMatchObject({
      state: 'ready', id, about: 'Plumber in Leeds', demo: false,
      // the second look saw a child the first one missed
      posts: [{ text: TILES, photos: [1], from: [] }, { text: PATH, photos: [2], ask: CHILD_REASON }],
      notUsed: [{ photo: 3, reason: expect.stringContaining('blurred') }],
    });
    if (result.state !== 'ready') return;
    expect(result.posts[0].ask).toBeUndefined();
    // a day each, never today
    expect(result.posts[0].date > new Date().toISOString().slice(0, 10)).toBe(true);
    expect(result.posts[1].date > result.posts[0].date).toBe(true);
    expect(bodies.map((body) => body.model)).toEqual([THREE_POSTS_PHOTO_MODEL, THREE_POSTS_MODEL]);
    expect(JSON.stringify(bodies[0])).toContain('Plumber in Leeds');
    expect(JSON.stringify(bodies[0])).toContain(`the first on ${longDate(result.posts[0].date)} at the earliest`);
    expect(f.aiUsage.logCall.mock.calls.map((c: any[]) => c.slice(0, 2))).toEqual(
      THREE_POSTS_PHOTO_STEPS.map((step) => [THREE_POSTS_ORG, step.feature])
    );
    const kept = JSON.stringify([f.rows, f.model.updateMany.mock.calls]);
    const image = bodies[0].messages[0].content.find((c: any) => c.type === 'image').source.data;
    expect(kept).not.toContain(image.slice(0, 40));
    expect(kept.length).toBeLessThan(10_000);
  });

  it('shows no words the check did not pass, nor ones our own rules stop', async () => {
    const f = fixture();
    useClaude(
      { photos: [seen(1, { use: 'post' }), seen(2, { use: 'post' })], posts: [written(1, TILES), written(2, 'New boiler fitted, only £900.')] },
      { photos: [seen(1), seen(2)], texts: [passed(1, ''), passed(2, 'New boiler fitted, only £900.')] }
    );
    const result = await f.finished((await send(f, [await photo(), await photo()])).token);
    expect(result).toMatchObject({ state: 'failed', problem: 'photos', about: 'Plumber in Leeds', notUsed: [{ photo: 1 }, { photo: 2 }] });
    expect(JSON.stringify(f.rows)).not.toMatch(/Herringbone|£900/);
  });

  it('shows nothing at all when the check fails', async () => {
    const f = fixture();
    const bodies = useClaude({ photos: [seen(1, { use: 'post' })], posts: [written(1, TILES)] });
    expect(await f.finished((await send(f, [await photo()])).token)).toMatchObject({ state: 'failed', problem: 'failed' });
    expect(bodies).toHaveLength(2);
    expect(JSON.stringify(f.rows)).not.toContain('Herringbone');
  });

  it('says why a photo can’t be used, and pays for nothing when none can', async () => {
    const f = fixture();
    const bodies = useClaude();
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('not really')]);
    const result = await f.finished((await send(f, [await photo(100), broken])).token);
    expect(result).toMatchObject({
      state: 'failed', problem: 'photos', notUsed: [{ photo: 1, reason: SMALL_REASON }, { photo: 2, reason: FILE_REASON }],
    });
    expect(bodies).toHaveLength(0);
    expect(f.plans.claim).not.toHaveBeenCalled();
  });

  it('opens nothing but a JPEG, and needs one and a word about the business', async () => {
    const f = fixture();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"/>');
    expect(await status(send(f, []))).toBe(400);
    expect(await status(send(f, [await photo(), svg]))).toBe(400);
    expect(await status(send(f, [await photo()], { about: '      ' }))).toBe(400);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('is only there while the app itself writes from photos', async () => {
    const f = fixture();
    delete process.env.OURS_PHOTO_POSTS;
    expect(await status(send(f, [await photo()]))).toBe(404);
  });

  it('shares its limits and its caps with the website way', async () => {
    const f = fixture({ used: { threePosts: 30 } });
    expect(await status(send(f, [await photo()]))).toBe(409);
    // everyone's only: there is no website to count, and mayUpload() counted
    // the network before the photos were read
    expect(redis.eval.mock.calls.map((c) => c[1])).toEqual([1]);
    const g = fixture();
    expect(await g.finished((await send(g, [await photo()])).token)).toMatchObject({ state: 'ready', demo: true });
    expect(g.plans.claim.mock.calls.map((c: any[]) => c[0])).toEqual([THREE_POSTS_ORG, THREE_POSTS_ORG]);
  });

  it('is asked before an upload is read', async () => {
    const f = fixture({ crawl: () => new Promise(() => {}) });
    const giveBack = await f.service.mayUpload('192.0.2.1');
    // what gives the place back does so once
    giveBack();
    giveBack();
    redis.eval.mockResolvedValueOnce(0);
    expect(await status(f.service.mayUpload('192.0.2.1'))).toBe(429);
    redis.eval.mockRejectedValueOnce(new Error('down'));
    expect(await status(f.service.mayUpload('192.0.2.1'))).toBe(503);
    // no room: the network's tries aren't used up
    await Promise.all(Array.from({ length: AT_ONCE }, () => f.start()));
    redis.eval.mockClear();
    expect(await status(f.service.mayUpload('192.0.2.1'))).toBe(503);
    delete process.env.OURS_PHOTO_POSTS;
    expect(await status(f.service.mayUpload('192.0.2.1'))).toBe(404);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('holds a place for each upload from before it is read, and passes it on to the writing', async () => {
    const f = fixture();
    const places = await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => f.service.mayUpload(`192.0.2.${i}`)));
    expect(await status(f.service.mayUpload('192.0.2.9'))).toBe(503);
    expect(await status(f.start())).toBe(503);
    // the last place is this upload's own, so it isn't refused for being full
    const { token } = await f.service.startPhotos({ about: 'Plumber in Leeds', mine: 'true', check: 'yes' }, [await photo()], places[0]);
    expect(await status(f.service.mayUpload('192.0.2.9'))).toBe(503);
    await f.finished(token);
    places.forEach((giveBack) => giveBack());
    await Promise.all(Array.from({ length: AT_ONCE }, () => f.service.mayUpload('192.0.2.9')));
    expect(await status(f.service.mayUpload('192.0.2.9'))).toBe(503);
  });

  // a small file can hold a picture that takes hundreds of megabytes to open
  it('doesn’t open a picture larger than the page would send', async () => {
    const f = fixture();
    const huge = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#446688' } }).jpeg().toBuffer();
    expect(huge.length).toBeLessThan(3 * 1024 * 1024);
    const { token } = await send(f, [huge]);
    expect(await f.finished(token)).toMatchObject({ state: 'failed', problem: 'photos', notUsed: [{ photo: 1, reason: FILE_REASON }] });
    expect(f.plans.claim).not.toHaveBeenCalled();
  });

  it('sends a photo without where it was taken', async () => {
    const tagged = await sharp(await photo()).withExif({ IFD0: { Make: 'Made-up camera' }, IFD3: { GPSLatitude: '51/1 30/1 0/1' } }).toBuffer();
    expect((await sharp(tagged).metadata()).exif).toBeDefined();
    const { exif, width } = await sharp((await smallCopy(tagged))!).metadata();
    expect(exif).toBeUndefined();
    expect(width).toBe(LOOK_SIDE);
  });
});

describe('its limits', () => {
  it('refuses an address that is not a website before anything else', async () => {
    const f = fixture();
    for (const website of ['ftp://bakery.example', 'nonsense', 'http://user:pass@bakery.example']) {
      expect(await status(f.start({ website }))).toBe(400);
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('refuses too many tries, and every try without Redis', async () => {
    const f = fixture();
    redis.eval.mockResolvedValueOnce(0);
    expect(await status(f.start())).toBe(429);
    redis.eval.mockRejectedValueOnce(new Error('down'));
    expect(await status(f.start())).toBe(503);
    expect(f.rows).toEqual([]);
    // only keyed digests are kept
    expect(JSON.stringify(redis.eval.mock.calls.map((c) => c.slice(2)))).not.toMatch(/192\.0\.2|bakery/);
  });

  it('refuses while the day or the month is used up, and holds the last place', async () => {
    const f = fixture({ used: { threePosts: 30 } });
    expect(await status(f.start())).toBe(409);
    expect(f.crawler.crawl).not.toHaveBeenCalled();
    // two arrive together for the last one of the month
    const g = fixture({ claims: [true, false] });
    expect(await g.finished((await g.start()).token)).toMatchObject({ state: 'failed', problem: 'full', website: HOME });
  });

  it(`writes for ${AT_ONCE} at once, and makes room again`, async () => {
    const waiting: (() => void)[] = [];
    const f = fixture({ crawl: () => new Promise((_, reject) => waiting.push(() => reject(new CrawlError('no')))) });
    const all = await Promise.all(Array.from({ length: AT_ONCE + 2 }, () => status(f.start())));
    expect(all.filter((code) => code === 200)).toHaveLength(AT_ONCE);
    expect(all.filter((code) => code === 503)).toHaveLength(2);
    waiting.forEach((stop) => stop());
    await vi.waitFor(async () => expect(await status(f.start())).toBe(200));
  });

  it('gives its place back when a start is refused', async () => {
    const f = fixture();
    redis.eval.mockResolvedValue(0);
    for (let i = 0; i < AT_ONCE + 1; i++) expect(await status(f.start())).toBe(429);
  });

  it('asks Cloudflare about every visitor, and takes nothing but a clear yes', async () => {
    useAi();
    const f = fixture({ crawl: () => new Promise(() => {}) });
    const yes = { success: true, action: 'three-posts', hostname: 'app.example' };
    const fetch = vi.fn<(...args: any[]) => Promise<Response>>();
    vi.stubGlobal('fetch', fetch);
    expect(await status(f.start())).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
    // only the network's own count: a script can't use up what others share
    const counted = () => redis.eval.mock.calls.map((c) => c.slice(2, 2 + c[1]).map((k: string) => k.split(':')[3]));
    expect(counted()).toEqual([['network']]);
    for (const no of [{ ...yes, success: false }, { ...yes, action: 'other' }, { ...yes, hostname: 'elsewhere.example' }, null]) {
      fetch.mockResolvedValueOnce(new Response(JSON.stringify(no)));
      expect(await status(f.start({ check: 'x' }))).toBe(403);
    }
    fetch.mockRejectedValueOnce(new Error('down'));
    expect(await status(f.start({ check: 'x' }))).toBe(403);
    expect(counted().flat()).not.toContain('all');
    fetch.mockResolvedValueOnce(new Response(JSON.stringify(yes)));
    expect(await status(f.start({ check: 'x' }))).toBe(200);
    expect(counted().at(-1)).toEqual(['website', 'all']);
    const [url, options] = fetch.mock.calls.at(-1)!;
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    // the visitor's address isn't passed on
    expect([...options.body.keys()]).toEqual(['secret', 'response']);
  });

  it('starts nothing once it is switched off', async () => {
    const f = fixture();
    delete process.env.OURS_THREE_POSTS;
    expect(await status(f.start())).toBe(404);
  });
});

describe('keeping them', () => {
  it('gives them to the first business that signs up with them, once', async () => {
    const f = fixture();
    const { token } = await f.start();
    await f.finished(token);
    await f.repository.claim(token, 'first');
    await f.repository.claim(token, 'second');
    expect(f.rows[0]).toMatchObject({ organizationId: 'first', expiresAt: null });
    // the link in the address stops working
    expect(await f.service.status(token)).toEqual({ state: 'gone' });
    expect(await f.service.ofBusiness('first')).toMatchObject({ state: 'ready' });
    expect(await f.service.ofBusiness('second')).toEqual({ state: 'gone' });
    // the one they saved to their calendar says so, and only they can say it
    f.rows[0].posts = ['One', 'Two', 'Three'].map((text) => ({ date: '2027-01-04', text, from: [] }));
    await f.service.saved('second', 0);
    await f.service.saved('first', 2);
    await f.service.saved('first', 7);
    const { posts } = (await f.service.ofBusiness('first')) as { posts: ThreePost[] };
    expect(posts.map((p) => !!p.saved)).toEqual([false, false, true]);
    // and two at the same moment both do
    await Promise.all([f.service.saved('first', 0), f.service.saved('first', 1)]);
    expect(f.rows[0].posts.map((p: ThreePost) => p.saved)).toEqual([true, true, true]);
    f.rows[0].createdAt = new Date(0);
    await f.service.sweep();
    expect(f.rows).toHaveLength(1);
  });

  it('forgets the rest after a week, switched on or off', async () => {
    const f = fixture();
    const { token } = await f.start();
    await f.finished(token);
    const days = (f.rows[0].expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    f.rows[0].expiresAt = new Date(Date.now() - 1);
    expect(await f.service.status(token)).toEqual({ state: 'gone' });
    delete process.env.OURS_THREE_POSTS;
    await f.service.sweep();
    expect(f.rows).toEqual([]);
  });
});

// The page repeats two things kanosena.com says about paying.
describe('its words about the trial', () => {
  const read = (path: string) => readFileSync(new URL('../../../../../' + path, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const home = read('ours/site/public/index.html');
  const words = read('apps/frontend/src/ours/three-posts/three.posts.page.tsx');

  it('match the homepage', () => {
    const refund = /<dd>(Cancel within 14 days.*?It’s all in our )<a href="\/terms\/#fees">/.exec(home)?.[1];
    expect(refund).toBeTruthy();
    expect(words).toContain(refund!.trim());
    expect(home).toMatch(/Then from £29 a month(?: \(about £1 a day\))? unless you cancel\./);
    expect(home).toContain('Start a 7-day trial for £0');
    expect(words).toContain('7-day free trial, then from £29 a month');
  });
});
