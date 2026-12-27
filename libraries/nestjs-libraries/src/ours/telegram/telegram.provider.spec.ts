// OURS: connecting Telegram, against a pretend bot and store. Nothing here
// contacts Telegram; the chats and people are made up.
import { inspect } from 'util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { bot, store, lists, redis } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const lists = new Map<string, string[]>();
  return {
    store,
    lists,
    redis: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: string, ...options: unknown[]) => {
        if (options.includes('NX') && store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      }),
      del: vi.fn(async (key: string) => Number(store.delete(key) || lists.delete(key))),
      rpush: vi.fn(async (key: string, value: string) => {
        lists.set(key, [...(lists.get(key) || []), value]);
      }),
      lrange: vi.fn(async (key: string) => [...(lists.get(key) || [])]),
      lrem: vi.fn(async (key: string, _: number, value: string) => {
        lists.set(key, (lists.get(key) || []).filter((saved) => saved !== value));
      }),
      expire: vi.fn(),
    },
    bot: {
      getUpdates: vi.fn(), getChatMember: vi.fn(), getMe: vi.fn(), getChat: vi.fn(),
      getFileLink: vi.fn(), sendMessage: vi.fn(), sendPhoto: vi.fn(), deleteMessage: vi.fn(),
    },
  };
});
vi.mock('node-telegram-bot-api', () => ({ default: class { constructor() { return bot; } } }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));

import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationManager, socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { OursTelegramProvider } from './telegram.provider';

const WORD = 'aB3dE6gH9j';
const OTHER = 'zY8xW5vU2t';
const BOT = 1;
const channel = { id: -1001, type: 'channel' };
const group = { id: -1002, type: 'supergroup' };
// as the library gives it: the whole answer, with the address that was asked
const refused = (error_code: number) =>
  Object.assign(new Error('refused'), {
    code: 'ETELEGRAM',
    response: { body: { error_code }, request: { path: '/botSECRET/method' } },
  });

describe('Telegram connect', () => {
  const provider = new OursTelegramProvider();
  const log = vi.spyOn(console, 'log');
  const error = vi.spyOn(console, 'error');
  // Telegram's side: messages wait until a later one is asked for
  let inbox: any[] = [];
  let next = 100;
  const post = (text: string, chat: any = channel, extra: any = {}) => {
    const body = { message_id: next, text, chat, ...extra };
    inbox.push({ update_id: next++, [chat.type === 'channel' ? 'channel_post' : 'message']: body });
  };
  const ask = (word = WORD, id?: number) => provider.getBotId({ word, id });

  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    lists.clear();
    inbox = [];
    log.mockImplementation(() => undefined);
    error.mockImplementation(() => undefined);
    bot.getUpdates.mockImplementation(async ({ offset = 0 }: { offset?: number }) => {
      inbox = inbox.filter((u) => u.update_id >= offset);
      return inbox.slice(0, 100);
    });
    bot.getMe.mockResolvedValue({ id: BOT });
    bot.getChatMember.mockImplementation(async (_: number, user: number) =>
      user === BOT || user === 7
        ? { status: 'administrator', can_delete_messages: true }
        : { status: 'member' }
    );
    bot.sendMessage.mockResolvedValue({ message_id: 900 });
    bot.deleteMessage.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("replaces upstream's Telegram in the provider list", () => {
    const list = socialIntegrationList.filter((p) => p.identifier === 'telegram');
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursTelegramProvider);
    expect(list[0]).toBeInstanceOf(TelegramProvider);
  });

  it('connects a channel, tidies up and posts its message once', async () => {
    vi.useFakeTimers();
    expect(await ask()).toEqual({});
    post(`/connect ${WORD}`);
    expect(await ask()).toEqual({ chatId: channel.id });
    // the phone missed the answer and asks again
    expect(await ask()).toEqual({ chatId: channel.id });
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
    expect(bot.deleteMessage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(bot.deleteMessage).toHaveBeenLastCalledWith(channel.id, 900);
  });

  it('carries on when its own message has gone already', async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    post(`/connect ${WORD}`);
    await ask();
    bot.deleteMessage.mockRejectedValue(refused(400));
    await vi.advanceTimersByTimeAsync(10000);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 5));
    process.off('unhandledRejection', unhandled);
    expect(bot.deleteMessage).toHaveBeenCalledTimes(2);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('connects even when the bot can say nothing in the chat', async () => {
    bot.deleteMessage.mockRejectedValue(refused(400));
    bot.sendMessage.mockRejectedValue(refused(403));
    post(`/connect ${WORD}`);
    expect(await ask()).toEqual({ chatId: channel.id });
  });

  it.each([
    ['an ordinary member', { from: { id: 5 } }, false],
    ['an administrator', { from: { id: 7 } }, true],
    ['an administrator posting as the group', { from: { id: 9 }, sender_chat: { id: group.id } }, true],
    ['another channel posting in the group', { from: { id: 9 }, sender_chat: { id: -1009 } }, false],
    ['nobody known', {}, false],
  ])('lets %s of a group connect it: %#', async (_, sender, allowed) => {
    post(`/connect@KanosenaBot ${WORD}`, group, sender);
    expect(await ask()).toEqual(allowed ? { chatId: group.id } : {});
    expect(bot.sendMessage).toHaveBeenCalledTimes(allowed ? 1 : 0);
  });

  it('refuses a private conversation with the bot, and a group it may not look into', async () => {
    post(`/connect ${WORD}`, { id: 5, type: 'private' }, { from: { id: 7 } });
    expect(await ask()).toEqual({});
    bot.getChatMember.mockRejectedValue(refused(403));
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual({});
  });

  it('keeps the code of an owner whose screen asks after another has read the inbox', async () => {
    post(`/connect ${OTHER}`, { id: -1003, type: 'channel' });
    post('Good morning');
    expect(await ask(WORD)).toEqual({});
    expect(await ask(WORD, 999999999)).toEqual({});
    expect(inbox).toEqual([]);
    expect(await ask(OTHER)).toEqual({ chatId: -1003 });
  });

  it('keeps its own place in the inbox', async () => {
    post(`/connect ${OTHER}`);
    await ask(WORD, 999999999);
    expect(bot.getUpdates.mock.calls[0][0].offset).toBeUndefined();
    expect(await ask(OTHER)).toEqual({ chatId: channel.id });
  });

  it('reads through a busy group to the code behind it', async () => {
    for (let i = 0; i < 250; i++) post(`Message ${i}`, group, { from: { id: 5 } });
    post(`/connect ${WORD}`);
    expect(await ask()).toEqual({ chatId: channel.id });
    expect(bot.getChatMember).toHaveBeenCalledTimes(1); // the bot itself
  });

  it('leaves the inbox to whoever is reading it', async () => {
    store.set('telegramInbox', '1');
    expect(await ask()).toEqual({});
    expect(bot.getUpdates).not.toHaveBeenCalled();
  });

  it('asks again about an administrator after Telegram fails', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    bot.getChatMember.mockRejectedValueOnce(refused(502));
    expect(await ask()).toEqual({});
    expect(await ask()).toEqual({ chatId: group.id });
  });

  it('keeps one chat that Telegram cannot answer for from holding up the others', async () => {
    bot.getChatMember.mockRejectedValue(refused(429));
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    post(`/connect ${OTHER}`);
    expect(await ask(WORD)).toEqual({});
    expect(await ask(OTHER)).toEqual({ chatId: channel.id });
  });

  it('lets an administrator post a code that a member tried first', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 5 } });
    expect(await ask()).toEqual({});
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual({ chatId: group.id });
  });

  it('connects when a member and an administrator post the same code at once', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 5 } });
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual({ chatId: group.id });
  });

  it("keeps an administrator's code that comes in while a member's is still being checked", async () => {
    post(`/connect ${WORD}`, group, { from: { id: 5 } });
    let answer: (member: any) => void = () => undefined;
    bot.getChatMember.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const slow = ask();
    await vi.waitFor(() => expect(bot.getChatMember).toHaveBeenCalledTimes(1));
    expect(await ask()).toEqual({});
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    await ask(OTHER); // another owner's screen reads the inbox
    answer({ status: 'member' });
    expect(await slow).toEqual({});
    expect(await ask()).toEqual({ chatId: group.id });
  });

  it('waits for an answer about the first message before it looks at a later one', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    post(`/connect ${WORD}`, { id: -1009, type: 'channel' });
    bot.getChatMember.mockRejectedValueOnce(refused(502));
    expect(await ask()).toEqual({});
    expect(await ask()).toEqual({ chatId: group.id });
  });

  it.each([
    ['refuses', async () => ({ status: 'member' })],
    ['cannot say', async () => { throw refused(429); }],
  ])('asks once about somebody who repeats a code, when Telegram %s', async (_, answer) => {
    for (let i = 0; i < 50; i++) post(`/connect ${WORD}`, group, { from: { id: 5 } });
    bot.getChatMember.mockImplementation(answer);
    expect(await ask()).toEqual({});
    expect(bot.getChatMember).toHaveBeenCalledTimes(1);
  });

  it('forgets a code after an hour', async () => {
    post(`/connect ${WORD}`);
    await ask();
    expect(redis.expire).toHaveBeenCalledWith(`telegramCodes:${WORD}`, 3600);
  });

  it('logs nothing from a chat', async () => {
    post('Private news', group, { from: { id: 5, username: 'someone' } });
    post(`/connect ${WORD}`);
    await ask();
    bot.getChat.mockResolvedValue({ ...channel, title: 'Bakery', invite_link: 'https://t.me/+secret' });
    await provider.authenticate({ code: 'x', codeVerifier: WORD });
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('logs only the code of a failure', async () => {
    for (const method of [bot.getUpdates, bot.getMe]) method.mockRejectedValueOnce(refused(502));
    await ask();
    const links = await provider.getBotLinks().catch((err) => err);
    post(`/connect ${WORD}`);
    bot.getChatMember.mockRejectedValue(refused(403));
    bot.getChat.mockRejectedValue(refused(403));
    expect(await ask()).toEqual({ chatId: channel.id });
    expect(await provider.authenticate({ code: 'x', codeVerifier: WORD })).toBe('No chat found');
    expect(links).toBeInstanceOf(Error);
    expect(log).toHaveBeenCalledTimes(2);
    expect(inspect([links, log.mock.calls, error.mock.calls], { depth: null })).not.toContain('SECRET');
  });

  it('hands over the saved chat once, with its picture', async () => {
    post(`/connect ${WORD}`);
    await ask();
    bot.getChat.mockResolvedValue({ ...channel, title: 'Bakery', photo: { big_file_id: 'file' } });
    bot.getFileLink.mockResolvedValue('https://api.telegram.org/file/bot/photo.jpg');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('picture')));
    expect(await provider.authenticate({ code: 'x', codeVerifier: WORD })).toMatchObject({
      id: '-1001', name: 'Bakery', accessToken: '-1001',
      picture: `data:image/jpeg;base64,${Buffer.from('picture').toString('base64')}`,
    });
    expect(await provider.authenticate({ code: 'x', codeVerifier: WORD })).toBe('No chat found');
  });

  it('connects without a picture when it cannot be fetched', async () => {
    post(`/connect ${WORD}`);
    await ask();
    bot.getChat.mockResolvedValue({ ...channel, title: 'Bakery', photo: { big_file_id: 'file' } });
    bot.getFileLink.mockRejectedValue(refused(400));
    expect(await provider.authenticate({ code: 'x', codeVerifier: WORD })).toMatchObject({ picture: '' });
  });
});

describe('Telegram limits, checked as a post is scheduled', () => {
  const provider = new OursTelegramProvider();
  const photo = { path: 'https://media.example/photo.jpeg' };
  const video = { path: 'https://media.example/video.mp4' };
  const check = (...parts: { content: string; image: { path: string }[] }[]) =>
    provider.checkValidity(parts.map((part) => part.image), {}, [], parts);
  const sizes = (bytes: Record<string, number | undefined>) =>
    vi.stubGlobal('fetch', vi.fn(async (path: string) =>
      bytes[path] ? new Response(null, { headers: { 'content-length': String(bytes[path]) } }) : new Response(null, { status: 404 })
    ));

  beforeEach(() => {
    vi.stubEnv('STORAGE_PROVIDER', 'cloudflare');
    sizes({ [photo.path]: 900_000, [video.path]: 4_000_000 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('takes 1,024 characters with a picture or video, and more without', async () => {
    expect(await check({ content: `<p>${'a'.repeat(1024)}</p>`, image: [photo] })).toBe(true);
    expect(await check({ content: `<p>${'a'.repeat(1025)}</p>`, image: [photo] })).toBe(
      'Telegram allows up to 1,024 characters with a picture or video, and this post has 1,025. Shorten it, or take the picture or video out.'
    );
    expect(await check({ content: `<p>${'a'.repeat(1025)}</p>`, image: [video, photo] })).toContain('this post has 1,025');
    expect(await check({ content: `<p>${'a'.repeat(4000)}</p>`, image: [] })).toBe(true);
  });

  // the check that the editor, the public API and the assistants all make
  it('is told the words by upstream’s own validation', async () => {
    const channel = { id: 'channel', name: 'Bakery', providerIdentifier: 'telegram' };
    const posts = new PostsService(
      null as never, new IntegrationManager(), { getIntegrationById: async () => channel } as never,
      null as never, null as never, null as never, null as never, null as never, null as never
    );
    const [found] = await posts.validatePosts('org', [
      { integration: { id: 'channel' }, value: [{ content: `<p>${'a'.repeat(1025)}</p>`, image: [photo] }] },
    ]);
    expect(found).toMatchObject({ tooLong: false, errors: expect.stringContaining('this post has 1,025') });
  });

  it('checks every reply that has a picture', async () => {
    const short = { content: '<p>Hello</p>', image: [photo] };
    const long = `<p>${'a'.repeat(1100)}</p>`;
    expect(await check(short, { content: long, image: [] })).toBe(true);
    expect(await check(short, { content: long, image: [] }, { content: long, image: [photo] })).toContain('reply 2 has 1,100');
  });

  // What upstream really hands to Telegram, less the tags that it reads.
  it.each([
    ['formatting', '<p>Fish &amp; <strong>chips</strong> <u>today</u></p><p></p><p>5 &lt; 6 &quot;now&quot;</p>'],
    ['breaks and lists', '<p>One<br>two</p><ul><li><p>three</p></li><li><p>four</p></li></ul><h1>Five</h1>'],
    ['a link', '<p>See <a href="https://example.com/a?b=1&amp;c=2">our menu</a> 🎉</p>'],
    ['plain words', 'No tags\nat all & a 5 > 4'],
  ])('counts what is sent, not the raw text: %s', async (_, part) => {
    const content = part + `<p>${'a'.repeat(1100)}</p>`.slice(part.includes('<p>') ? 0 : 3, part.includes('<p>') ? undefined : -4);
    bot.sendPhoto.mockResolvedValue({ message_id: 9 });
    const message = stripHtmlValidation(provider.editor, content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content));
    await provider.post('bakery', '-1001234', [{ id: 'post', message, settings: {}, media: [photo] }] as any);
    const { caption } = bot.sendPhoto.mock.lastCall![2];
    const length = caption.replace(/<\/?[bup]>/g, '').trim().length;
    expect(await check({ content, image: [photo] })).toContain(`this post has ${length.toLocaleString('en-GB')}.`);
  });

  it('counts an escaped character as the one that Telegram shows', async () => {
    expect(await check({ content: '&amp;'.repeat(1024), image: [photo] })).toBe(true);
    expect(await check({ content: '&#38;'.repeat(1025), image: [photo] })).toContain('this post has 1,025');
  });

  it('refuses a video or picture that Telegram would not fetch', async () => {
    sizes({ [photo.path]: 5_000_000, [video.path]: 20_000_000 });
    expect(await check({ content: '', image: [photo, video] })).toBe(true);
    sizes({ [photo.path]: 900_000, [video.path]: 34_200_000 });
    expect(await check({ content: '', image: [photo] }, { content: '', image: [video] })).toBe(
      'Telegram can’t take a video over 20 MB, and reply 1 has one of 34.2 MB. Choose a smaller one.'
    );
    sizes({ [photo.path]: 5_000_001 });
    expect(await check({ content: '', image: [photo] })).toBe(
      'Telegram can’t take a picture over 5 MB, and this post has one of 5.1 MB. Choose a smaller one.'
    );
  });

  it('leaves the size of a file on our own disk alone, but not of one from elsewhere', async () => {
    const own = { path: 'https://app.example/uploads/video.mp4' };
    vi.stubEnv('STORAGE_PROVIDER', 'local');
    vi.stubEnv('FRONTEND_URL', 'https://app.example');
    sizes({ [own.path]: 34_200_000, [video.path]: 34_200_000 });
    expect(await check({ content: '', image: [own, { path: '/uploads/video.mp4' }] })).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(await check({ content: '', image: [own, video] })).toContain('over 20 MB');
  });

  it('never stops a post because a size could not be read', async () => {
    sizes({});
    expect(await check({ content: 'Hello', image: [video] })).toBe(true);
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const stopped = vi.fn();
    vi.stubGlobal('fetch', vi.fn((_: string, { signal }: RequestInit) =>
      new Promise((_done, fail) => signal!.addEventListener('abort', () => fail(stopped())))
    ));
    const waiting = check({ content: 'Hello', image: [video] });
    deadline.abort();
    expect(await waiting).toBe(true);
    expect(timeout).toHaveBeenCalledWith(5000);
    expect(stopped).toHaveBeenCalledTimes(1);
    timeout.mockRestore();
  });
});

describe('Telegram links to posts', () => {
  const details = [{ id: 'post', message: 'Hello', settings: {}, media: [] }] as any;
  const provider = new OursTelegramProvider();

  it('opens a post in a private channel, and leaves a public one as it was', async () => {
    bot.sendMessage.mockResolvedValue({ message_id: 9 });
    const [hidden] = await provider.post('-1001234', '-1001234', details);
    expect(hidden).toMatchObject({ postId: '9', releaseURL: 'https://t.me/c/1234/9' });
    const [open] = await provider.post('bakery', '-1001234', details);
    expect(open.releaseURL).toBe('https://t.me/bakery/9');
    const [reply] = await provider.comment('-1001234', '9', undefined, '-1001234', details, {} as any);
    expect(reply.releaseURL).toBe('https://t.me/c/1234/9');
  });
});
