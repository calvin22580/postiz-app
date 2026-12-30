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
import { OursTelegramProvider, telegramWords } from './telegram.provider';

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
  // the chats that the owner is shown
  const ask = async (word = WORD, id?: number) => {
    const { chatId, chats = [] }: any = await provider.getBotId({ word, id });
    expect(chatId).toBe(chats[0]?.id);
    return chats.map((chat: any) => chat.id);
  };
  const connect = (code: number, codeVerifier = WORD) => provider.authenticate({ code: String(code), codeVerifier });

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
        ? { status: 'administrator', can_delete_messages: true, can_post_messages: true }
        : { status: 'member' }
    );
    bot.getChat.mockImplementation(async (id: number) => ({ id, title: 'Bakery' }));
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

  it('shows the owner the chat, and connects and posts in it only once they choose it', async () => {
    vi.useFakeTimers();
    bot.getChat.mockResolvedValue({ ...channel, title: 'Bakery', username: 'bakery', photo: { small_file_id: 'small' } });
    bot.getFileLink.mockRejectedValue(refused(400));
    expect(await provider.getBotId({ word: WORD })).toEqual({});
    post(`/connect ${WORD}`);
    const shown = { id: channel.id, name: 'Bakery', channel: true, username: 'bakery', picture: '' };
    expect(await provider.getBotId({ word: WORD })).toEqual({ chatId: channel.id, chats: [shown] });
    expect(bot.getFileLink).toHaveBeenCalledWith('small');
    // the screen keeps asking
    expect(await ask()).toEqual([channel.id]);
    expect(bot.getChat).toHaveBeenCalledTimes(1);
    expect(bot.sendMessage).not.toHaveBeenCalled();
    expect(bot.deleteMessage).not.toHaveBeenCalled();
    expect(await connect(channel.id)).toMatchObject({ id: '-1001', name: 'Bakery', username: 'bakery', accessToken: '-1001' });
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
    expect(bot.deleteMessage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(bot.deleteMessage).toHaveBeenLastCalledWith(channel.id, 900);
  });

  it('shows every chat that has the code, and connects the chosen one', async () => {
    post(`/connect ${WORD}`, { id: -1009, type: 'channel' });
    expect(await ask()).toEqual([-1009]);
    post(`/connect ${WORD}`);
    post(`/connect ${WORD}`);
    expect(await ask()).toEqual([-1009, channel.id]);
    expect(await connect(channel.id)).toMatchObject({ accessToken: '-1001' });
    expect(bot.sendMessage.mock.calls.map(([chat]) => chat)).toEqual([channel.id]);
  });

  it('connects no chat but one that the owner was shown', async () => {
    post(`/connect ${WORD}`);
    post(`/connect ${OTHER}`, { id: -1003, type: 'channel' });
    await ask();
    expect(await connect(-1003)).toBe('No chat found');
    expect(bot.sendMessage).not.toHaveBeenCalled();
    expect(await ask(OTHER)).toEqual([-1003]);
    expect(await connect(-1003, OTHER)).toMatchObject({ accessToken: '-1003' });
  });

  it('shows five chats at most, and connects one that has left the list since', async () => {
    const may = { status: 'administrator', can_post_messages: true };
    bot.getChatMember.mockImplementation(async (chat: number) => ({ ...may, can_post_messages: chat !== -2000 }));
    for (let i = 0; i < 9; i++) post(`/connect ${WORD}`, { id: -2000 - i, type: 'channel' });
    expect(await ask()).toEqual([-2001, -2002, -2003, -2004, -2005]);
    bot.getChatMember.mockResolvedValue(may);
    expect(await ask()).toEqual([-2000, -2001, -2002, -2003, -2004]);
    expect(await connect(-2005)).toMatchObject({ accessToken: '-2005' });
  });

  it('answers only the business whose screen shows the code', async () => {
    expect(await provider.getBotId({ word: WORD }, 'bakery')).toEqual({});
    post(`/connect ${WORD}`);
    expect(await provider.getBotId({ word: WORD }, 'stranger')).toEqual({});
    expect(await provider.getBotId({ word: WORD }, 'bakery')).toMatchObject({ chatId: channel.id });
  });

  it.each([
    ['by its public name', '-1001', 'bakery'],
    ['by the number it had before it was upgraded', '-4001', '-4001'],
  ])('keeps the channel that the business has already, saved %s', async (_, token, internalId) => {
    const saved: any = {
      other: { id: 'other', providerIdentifier: 'discord', token: '-1001', internalId: 'discord' },
      mine: { id: 'mine', providerIdentifier: 'telegram', token, internalId },
    };
    const channels: any = {
      getIntegrationsList: async (org: string) => (org === 'org' ? Object.values(saved) : []),
      getIntegrationById: async (_: string, id: string) => saved[id],
    };
    post('', { id: -4001, type: 'group' }, { migrate_to_chat_id: -1001 });
    post(`/connect ${WORD}`);
    await provider.getBotId({ word: WORD }, 'org', channels);
    expect(await connect(channel.id)).toMatchObject({ id: internalId, accessToken: '-1001' });
  });

  it.each([
    ['is an administrator', { status: 'administrator' }, false, true],
    ['is a member', { status: 'member' }, true, true],
    ['is a member of a group where only administrators write', { status: 'member' }, false, false],
    ['is not allowed to write', { status: 'restricted', can_send_messages: false }, true, false],
    ['has left', { status: 'left' }, true, false],
  ])('offers a group, or not, when the bot %s', async (_, me, everyone, offered) => {
    bot.getChatMember.mockImplementation(async (_: number, user: number) => (user === BOT ? me : { status: 'creator' }));
    bot.getChat.mockResolvedValue({ ...group, title: 'Run club', permissions: { can_send_messages: everyone } });
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual(offered ? [group.id] : []);
  });

  it('waits until the bot may post in the channel', async () => {
    const may = { status: 'administrator', can_delete_messages: true, can_post_messages: true };
    bot.getChatMember.mockResolvedValue({ ...may, can_post_messages: false });
    post(`/connect ${WORD}`);
    expect(await ask()).toEqual([]);
    bot.getChatMember.mockResolvedValue(may);
    expect(await ask()).toEqual([channel.id]);
  });

  it('carries on when its own message has gone already', async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    post(`/connect ${WORD}`);
    await ask();
    await connect(channel.id);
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
    await ask();
    expect(await connect(channel.id)).toMatchObject({ accessToken: '-1001' });
  });

  it.each([
    ['an ordinary member', { from: { id: 5 } }, false],
    ['an administrator', { from: { id: 7 } }, true],
    ['an administrator posting as the group', { from: { id: 9 }, sender_chat: { id: group.id } }, true],
    ['another channel posting in the group', { from: { id: 9 }, sender_chat: { id: -1009 } }, false],
    ['nobody known', {}, false],
  ])('lets %s of a group connect it: %#', async (_, sender, allowed) => {
    post(`/connect@KanosenaBot ${WORD}`, group, sender);
    expect(await ask()).toEqual(allowed ? [group.id] : []);
  });

  it('refuses a private conversation with the bot, and a group it may not look into', async () => {
    post(`/connect ${WORD}`, { id: 5, type: 'private' }, { from: { id: 7 } });
    expect(await ask()).toEqual([]);
    bot.getChatMember.mockRejectedValue(refused(403));
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual([]);
  });

  it('keeps the code of an owner whose screen asks after another has read the inbox', async () => {
    post(`/connect ${OTHER}`, { id: -1003, type: 'channel' });
    post('Good morning');
    expect(await ask(WORD)).toEqual([]);
    expect(await ask(WORD, 999999999)).toEqual([]);
    expect(inbox).toEqual([]);
    expect(await ask(OTHER)).toEqual([-1003]);
  });

  it('keeps its own place in the inbox', async () => {
    post(`/connect ${OTHER}`);
    await ask(WORD, 999999999);
    expect(bot.getUpdates.mock.calls[0][0].offset).toBeUndefined();
    expect(await ask(OTHER)).toEqual([channel.id]);
  });

  it('reads through a busy group to the code behind it', async () => {
    for (let i = 0; i < 250; i++) post(`Message ${i}`, group, { from: { id: 5 } });
    post(`/connect ${WORD}`);
    expect(await ask()).toEqual([channel.id]);
    expect(bot.getChatMember).toHaveBeenCalledTimes(1); // the bot itself
  });

  it('leaves the inbox to whoever is reading it', async () => {
    store.set('telegramInbox', '1');
    expect(await ask()).toEqual([]);
    expect(bot.getUpdates).not.toHaveBeenCalled();
  });

  it('asks again about an administrator after Telegram fails', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    bot.getChatMember.mockRejectedValueOnce(refused(502));
    expect(await ask()).toEqual([]);
    expect(await ask()).toEqual([group.id]);
  });

  it('keeps one chat that Telegram cannot answer for from holding up the others', async () => {
    bot.getChatMember.mockRejectedValueOnce(refused(429));
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    post(`/connect ${OTHER}`);
    expect(await ask(WORD)).toEqual([]);
    expect(await ask(OTHER)).toEqual([channel.id]);
  });

  it('lets an administrator post a code that a member tried first', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 5 } });
    expect(await ask()).toEqual([]);
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual([group.id]);
  });

  it('connects when a member and an administrator post the same code at once', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 5 } });
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    expect(await ask()).toEqual([group.id]);
  });

  it("keeps an administrator's code that comes in while a member's is still being checked", async () => {
    post(`/connect ${WORD}`, group, { from: { id: 5 } });
    let answer: (member: any) => void = () => undefined;
    bot.getChatMember.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const slow = ask();
    await vi.waitFor(() => expect(bot.getChatMember).toHaveBeenCalledTimes(1));
    expect(await ask()).toEqual([]);
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    await ask(OTHER); // another owner's screen reads the inbox
    answer({ status: 'member' });
    expect(await slow).toEqual([]);
    expect(await ask()).toEqual([group.id]);
  });

  it('shows a later chat while Telegram cannot say about the first', async () => {
    post(`/connect ${WORD}`, group, { from: { id: 7 } });
    post(`/connect ${WORD}`, { id: -1009, type: 'channel' });
    bot.getChatMember.mockRejectedValueOnce(refused(502));
    expect(await ask()).toEqual([-1009]);
    expect(await ask()).toEqual([group.id, -1009]);
  });

  it.each([
    ['refuses', async () => ({ status: 'member' })],
    ['cannot say', async () => { throw refused(429); }],
  ])('asks once about somebody who repeats a code, when Telegram %s', async (_, answer) => {
    for (let i = 0; i < 50; i++) post(`/connect ${WORD}`, group, { from: { id: 5 } });
    bot.getChatMember.mockImplementation(answer);
    expect(await ask()).toEqual([]);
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
    await connect(channel.id);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('logs only the code of a failure', async () => {
    for (const method of [bot.getUpdates, bot.getMe]) method.mockRejectedValueOnce(refused(502));
    await ask();
    const links = await provider.getBotLinks().catch((err) => err);
    post(`/connect ${WORD}`);
    bot.getChatMember.mockRejectedValueOnce(refused(403));
    expect(await ask()).toEqual([]);
    expect(await ask()).toEqual([channel.id]);
    bot.getChat.mockRejectedValue(refused(403));
    expect(await connect(channel.id)).toBe('No chat found');
    expect(links).toBeInstanceOf(Error);
    expect(log).toHaveBeenCalledTimes(3);
    expect(inspect([links, log.mock.calls, error.mock.calls], { depth: null })).not.toContain('SECRET');
  });

  it('hands over the saved chat once, with its picture', async () => {
    post(`/connect ${WORD}`);
    await ask();
    bot.getChat.mockResolvedValue({ ...channel, title: 'Bakery', photo: { big_file_id: 'file' } });
    bot.getFileLink.mockResolvedValue('https://api.telegram.org/file/bot/photo.jpg');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('picture')));
    expect(await connect(channel.id)).toMatchObject({
      id: '-1001', name: 'Bakery', accessToken: '-1001',
      picture: `data:image/jpeg;base64,${Buffer.from('picture').toString('base64')}`,
    });
    expect(await connect(channel.id)).toBe('No chat found');
  });

  it('connects without a picture when it cannot be fetched', async () => {
    post(`/connect ${WORD}`);
    await ask();
    bot.getChat.mockResolvedValue({ ...channel, title: 'Bakery', photo: { big_file_id: 'file' } });
    bot.getFileLink.mockRejectedValue(refused(400));
    expect(await connect(channel.id)).toMatchObject({ picture: '' });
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
    expect(await check({ content: `<p>${'a'.repeat(4096)}</p>`, image: [] })).toBe(true);
    expect(await check({ content: `<p>${'a'.repeat(4097)}</p>`, image: [] })).toBe(
      'Telegram allows up to 4,096 characters, and this post has 4,097. Shorten it.'
    );
  });

  it('leaves out the addresses of links, and then the dashes of lists, when only they make a post too long', async () => {
    const post = (letters: number) => `<p>${'a'.repeat(letters)} <a href="https://example.com">menu</a></p>`;
    const list = (letters: number) => `<p>${'a'.repeat(letters)}</p><ul><li><p>Rye</p></li><li><p>Bun</p></li></ul>`;
    bot.sendPhoto.mockResolvedValue({ message_id: 9 });
    const caption = async (content: string) => {
      const message = stripHtmlValidation(provider.editor, content, true);
      await provider.post('bakery', '-1001234', [{ id: 'post', message, settings: {}, media: [photo] }] as any);
      return bot.sendPhoto.mock.lastCall![2].caption;
    };
    expect(await caption(post(997))).toMatch(/a menu \(https:\/\/example\.com\)$/);
    expect(await caption(post(1019))).toMatch(/a menu$/);
    expect(await check({ content: post(1019), image: [photo] })).toBe(true);
    expect(await check({ content: post(1020), image: [photo] })).toContain('this post has 1,025');
    expect(await caption(list(1012))).toMatch(/a\n- Rye\n- Bun$/);
    expect(await caption(list(1016))).toMatch(/a\nRye\nBun$/);
    expect(await check({ content: list(1016), image: [photo] })).toBe(true);
    expect(await check({ content: list(1017), image: [photo] })).toContain('this post has 1,025');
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

  // What Telegram is really given, less the tags that it reads.
  it.each([
    ['formatting', '<p>Fish &amp; <strong>chips</strong> <u>today</u></p><p></p><p>5 &lt; 6 &quot;now&quot;</p>'],
    ['breaks and lists', '<p>One<br>two</p><ul><li><p>three</p></li><li><p>four</p></li></ul><h1>Five</h1>'],
    ['a "<"', '<p>We &lt;3 our customers &amp; Sam &lt;sam@bakery.example&gt;</p>'],
    ['a link', '<p>See <a href="https://example.com/a?b=1&amp;c=2">our menu</a> 🎉</p>'],
    ['plain words', 'No tags\nat all & a 5 > 4'],
  ])('counts what is sent, not the raw text: %s', async (_, part) => {
    const content = part + `<p>${'a'.repeat(1100)}</p>`.slice(part.includes('<p>') ? 0 : 3, part.includes('<p>') ? undefined : -4);
    bot.sendPhoto.mockResolvedValue({ message_id: 9 });
    const message = stripHtmlValidation(provider.editor, content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content));
    await provider.post('bakery', '-1001234', [{ id: 'post', message, settings: {}, media: [photo] }] as any);
    const { caption } = bot.sendPhoto.mock.lastCall![2];
    const length = caption.replace(/<\/?[bup]>/g, '').replace(/&\w+;/g, ' ').trim().length;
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

describe('The words of a post, as Telegram reads them', () => {
  const words = (content: string) =>
    telegramWords(stripHtmlValidation('html', content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content)));

  it.each([
    ['<p>Email Sam &lt;sam@bakery.example&gt; to book</p>', 'Email Sam &lt;sam@bakery.example&gt; to book'],
    ['<p>Children &lt;5 eat free, tables &gt;8 get 10% off</p>', 'Children &lt;5 eat free, tables &gt;8 get 10% off'],
    ['<p>We &lt;3 you</p><p>Fish &amp; chips</p>', 'We &lt;3 you\nFish &amp; chips'],
    // typed by the owner, not the editor's
    ['<p>Press &lt;u&gt; or &lt;b&gt;</p><p>Now</p>', 'Press &lt;u&gt; or &lt;b&gt;\nNow'],
    ['<p><strong>Now &lt;u&gt; open</strong></p>', '<strong>Now &lt;u&gt; open</strong>'],
    ['<p>Wrap it in &lt;strong&gt; or &lt;p&gt; to start</p>', 'Wrap it in &lt;strong&gt; or &lt;p&gt; to start'],
    ['<p>Type &amp;lt; and &amp;amp;</p>', 'Type &amp;lt; and &amp;amp;'],
    // saved without any tag, and so still escaped
    ['Fish &amp; chips&nbsp;&lt; £10 & tea', 'Fish &amp; chips &lt; £10 &amp; tea'],
  ])('keeps a "<" and an "&": %s', (content, sent) => {
    expect(words(content)).toBe(sent);
  });

  it.each([
    ['a list', '<p>Today</p><ul><li><p>One</p></li><li>Two</li></ul><p>End</p>', 'Today\n- One\n- Two\nEnd'],
    ['a list in a list', '<ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul>', '- One\n- Two'],
    ['a heading', '<h1>Big sale</h1><p><strong>Today</strong> <u>only</u></p>', 'Big sale\n<strong>Today</strong> <u>only</u>'],
    ['breaks', '<p>One<br>two\nthree</p><p></p><p>four</p>', 'One\ntwo\nthree\n\nfour'],
    ['a link', '<p>Book <a target="_blank" href="https://bakery.example/b?a=1&amp;c=2">here</a> now</p>', 'Book here (https://bakery.example/b?a=1&amp;c=2) now'],
    ['a link that shows its address', '<p><a href="https://bakery.example/">bakery.example</a></p>', 'bakery.example'],
    ['a bold link', '<p><a href="https://bakery.example"><strong>Book</strong></a></p>', '<strong>Book</strong> (https://bakery.example)'],
    ['an email address', '<p><a href="mailto:sam@bakery.example">sam@bakery.example</a></p>', 'sam@bakery.example'],
    ['quote marks in an address', '<p><a href="https://b.example/?q=&quot;rye&quot;" target="_blank">Rye</a> &amp; <a target="_blank" href="https://b.example/?a=&quot;b">more</a></p>', 'Rye (https://b.example/?q=%22rye%22) &amp; more (https://b.example/?a=%22b)'],
    ['a very long address', `<p><a href="https://b.example/?${'x'.repeat(4000)}">Rye</a></p>`, `Rye (https://b.example/?${'x'.repeat(4000)})`],
    ['a link within a page', '<p><a href="#top">Top</a></p>', 'Top'],
  ])('writes out %s', (_, content, sent) => {
    expect(words(content)).toBe(sent);
  });
});

describe('Telegram, when it does not take a post', () => {
  const provider = new OursTelegramProvider();
  const details = [{ id: 'post', message: '<p>Hello</p>', settings: {}, media: [] }] as any;
  const answer = (error_code: number, more: object = {}) => {
    const err = refused(error_code);
    Object.assign(err.response.body, more);
    return err;
  };
  const fatal = (message: string) => Object.assign(new Error(`EFATAL: ${message}`), { code: 'EFATAL' });
  beforeEach(() => {
    bot.sendMessage.mockReset();
  });

  it.each([
    'Error: connect ECONNREFUSED 149.154.167.220:443',
    'Error: connect ETIMEDOUT 149.154.167.220:443',
    'Error: getaddrinfo EAI_AGAIN api.telegram.org',
    'AggregateError',
  ])('tries again later when no connection was made: %s', async (message) => {
    bot.sendMessage.mockRejectedValue(fatal(message));
    await expect(provider.post('-1001', '-1001', details)).rejects.toMatchObject({ type: 'platform_busy' });
  });

  it('tries again later when Telegram does not know our bot', async () => {
    bot.sendMessage.mockRejectedValue(answer(401));
    await expect(provider.post('-1001', '-1001', details)).rejects.toMatchObject({ type: 'platform_busy' });
  });

  it.each([
    ['lost its answer', fatal('Error: read ECONNRESET')],
    ['waited too long', fatal('Error: ETIMEDOUT')],
    ['failed', answer(502)],
  ])('leaves it to the owner when it %s', async (_, err) => {
    bot.sendMessage.mockRejectedValue(err);
    await expect(provider.post('-1001', '-1001', details)).rejects.toBe(err);
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
  });

  const upgraded = answer(400, {
    description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -1007 },
  });
  it('follows a group that became a supergroup, once', async () => {
    bot.sendMessage.mockRejectedValueOnce(upgraded).mockResolvedValue({ message_id: 9 });
    const [sent] = await provider.post('-4001', '-4001', details);
    expect(sent).toMatchObject({ postId: '9', releaseURL: 'https://t.me/c/7/9' });
    expect(bot.sendMessage.mock.calls.map(([chat, text]) => [chat, text])).toEqual([['-4001', 'Hello'], ['-1007', 'Hello']]);
    bot.sendMessage.mockReset().mockRejectedValue(upgraded);
    await expect(provider.comment('-4001', '8', undefined, '-4001', details, {} as any)).rejects.toMatchObject({ type: 'bad_body' });
    expect(bot.sendMessage).toHaveBeenCalledTimes(2);
    // the new group may have another message with that number
    expect(bot.sendMessage.mock.calls.map(([, , options]) => options.reply_to_message_id)).toEqual([8, undefined]);
    expect(store.get('telegramMoved:-4001')).toBe('-1007');
  });

  it('puts a reply under a post that the new group has', async () => {
    const replies = () => bot.sendMessage.mock.calls.map(([chat, , options]) => [chat, options.reply_to_message_id]);
    bot.sendMessage.mockImplementation(async (chat: string) => {
      if (chat === '-4002') throw upgraded;
      return { message_id: 20 + bot.sendMessage.mock.calls.length };
    });
    const [post] = await provider.post('-4002', '-4002', details);
    const [first] = await provider.comment('-4002', post.postId, undefined, '-4002', details, {} as any);
    await provider.comment('-4002', post.postId, first.postId, '-4002', details, {} as any);
    expect([post.postId, first.postId]).toEqual(['22', '24']);
    expect(replies().filter(([chat]) => chat === '-1007')).toEqual([['-1007', undefined], ['-1007', 22], ['-1007', 24]]);
    // and still goes out, on its own, when nobody can say
    bot.sendMessage.mockClear();
    redis.get.mockRejectedValueOnce(new Error('down'));
    await provider.comment('-4002', post.postId, undefined, '-4002', details, {} as any);
    expect(replies()).toEqual([['-4002', 22], ['-1007', undefined]]);
  });
});

describe('Telegram links to posts', () => {
  const details = [{ id: 'post', message: 'Hello', settings: {}, media: [] }] as any;
  const provider = new OursTelegramProvider();

  it('opens a post in a private channel, and leaves a public one as it was', async () => {
    bot.sendMessage.mockResolvedValue({ message_id: 9 });
    const [hidden] = await provider.post('-1001234', '-1001234', details);
    expect(hidden).toMatchObject({ postId: '9', releaseURL: 'https://t.me/c/1234/9' });
    const [open] = await provider.post('-1001234', '-1001234', details, { profile: 'bakery' } as any);
    expect(open.releaseURL).toBe('https://t.me/bakery/9');
    const [reply] = await provider.comment('-1001234', '9', undefined, '-1001234', details, {} as any);
    expect(reply.releaseURL).toBe('https://t.me/c/1234/9');
  });
});
