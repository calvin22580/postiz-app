// OURS: Telegram connect for a bot that every customer shares, @KanosenaBot,
// and so one inbox of messages. One reader at a time puts each connect code
// away for the screen that waits for it, and an administrator connects a group.
// The screen shows the chat it found (ours/channels/telegram.connect.tsx) and
// the owner connects it. Failures are logged by their code only. An owner is
// told while scheduling about a post that Telegram would refuse when it's due.
// A post's words are written the way Telegram reads them, and then sent by
// upstream's TelegramProvider, which also has the words the bot posts and the
// connect link. Used in place of upstream's by marked lines in
// integrations/integration.manager.ts and api/routes/integrations.controller.ts.
import TelegramBot from 'node-telegram-bot-api';
import dayjs from 'dayjs';
import { findLastIndex } from 'lodash';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { timer } from '@gitroom/helpers/utils/timer';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { PostDetails, PostResponse } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { ValidityMedia } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { currentSend } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { NotSentYet } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
import type { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { Integration } from '@prisma/client';

const telegramBot = new TelegramBot(process.env.TELEGRAM_TOKEN!);

// core.telegram.org/bots/api: the words with a picture or video (its caption,
// counted without the formatting), and files Telegram fetches by their address.
// Where it doesn't say, we take the stricter reading: an emoji counts as the
// editor counts it, often two, and a MB is a million bytes.
const CAPTION = 1024;
const MESSAGE = 4096;
const PICTURE_MB = 5;
const VIDEO_MB = 20;

const HOUR = 3600;
const INBOX = 'telegramInbox';
const codesKey = (word: string) => `telegramCodes:${word}`;
const chatKey = (word: string, chatId: number | string) => `telegramChat:${word}:${chatId}`;
const ownerKey = (word: string) => `telegramOwner:${word}`;
// The new number of a group that Telegram has upgraded, kept for good.
const movedKey = (chatId: number | string) => `telegramMoved:${chatId}`;
// A message that such a group has under its new number, for the replies to it.
const sentKey = (chatId: string, messageId: string) => `telegramSent:${chatId}:${messageId}`;
// An owner whose own chat isn't among these starts again, with a new code. The
// screen says so (telegram.connect.tsx has the same number).
const MOST_CHATS = 5;

type Code = Pick<TelegramBot.Message, 'chat' | 'message_id' | 'from' | 'sender_chat'>;
// what the owner is shown about a chat before it is connected
export type TelegramChat = {
  id: number;
  name: string;
  channel: boolean;
  username?: string;
  picture: string;
};
// kept until the owner has chosen: savedAs is the channel they have already
type Shown = { chat: TelegramChat; messageId: number; savedAs?: string };
type Channels = Pick<IntegrationService, 'getIntegrationsList' | 'getIntegrationById'>;

// The tags that stripHtmlValidation leaves in a post. It has unescaped the
// words around them, so any other "<" was typed by the owner. A quote mark
// inside an address is unescaped too: the address ends where the tag does, or
// where its next attribute starts.
const TAG = /<(\/?)(ul|li|h[1-3]|p|strong|u|a|br)(?=[\s/>])/gi;
const ATTRIBUTE = /\s+([\w:-]+)(?:="([\s\S]{0,8000}?)"(?=\s+[\w:-]+="|\s*\/?>))?/y;
const TAG_END = /\s*\/?>/y;
const LONGEST_TAG = 8500;
const readTag = (message: string, from: number) => {
  const at = new RegExp(TAG, 'gi');
  at.lastIndex = from;
  for (let found = at.exec(message); found; found = at.exec(message)) {
    let end = at.lastIndex;
    let href = '';
    ATTRIBUTE.lastIndex = end;
    for (let one = ATTRIBUTE.exec(message); one && end - found.index < LONGEST_TAG; one = ATTRIBUTE.exec(message)) {
      end = ATTRIBUTE.lastIndex;
      if (one[1].toLowerCase() === 'href') href = one[2] || '';
    }
    TAG_END.lastIndex = end;
    if (TAG_END.test(message)) {
      return { index: found.index, end: TAG_END.lastIndex, closes: !!found[1], tag: found[2].toLowerCase(), href };
    }
  }
  return undefined;
};
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const block = (tag: string) => tag === 'p' || /^h\d$/.test(tag);

// Upstream sends bold, underline and new lines, and Telegram refuses a tag that
// it doesn't know or that isn't closed. A list, a heading and the address of a
// link become words and new lines.
export const telegramWords = (message: string, addresses = true, dashes = true) => {
  if (!readTag(message, 0)) {
    // saved without any tag, and so still escaped
    return message
      .replace(/&nbsp;/gi, ' ')
      .replace(/&(?!(?:lt|gt|amp|quot|#\d+|#x[\da-f]+);)/gi, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .trim();
  }
  const out: string[] = [];
  const open: { tag: string; at: number; typed: string; href: string }[] = [];
  let last = '';
  const add = (part: string) => {
    out.push(part);
    last = part || last;
  };
  const newLine = () => {
    if (last && !/\n$|^- $/.test(last)) add('\n');
  };
  let from = 0;
  for (let found = readTag(message, 0); found; found = readTag(message, from)) {
    const { tag, closes, href } = found;
    const typed = message.slice(found.index, found.end);
    add(escaped(message.slice(from, found.index)));
    from = found.end;
    if (tag === 'br') {
      add('\n');
    } else if (!closes) {
      if (block(tag) && open.some((one) => block(one.tag))) {
        // the editor never puts a line inside a line
        add(escaped(typed));
        continue;
      }
      if (tag !== 'strong' && tag !== 'u' && tag !== 'a') newLine();
      open.push({ tag, at: out.length, typed, href });
      if (tag === 'li') add(dashes ? '- ' : '');
      else out.push(tag === 'strong' || tag === 'u' ? `<${tag}>` : '');
    } else {
      const i = findLastIndex(open, (one) => one.tag === tag);
      if (i < 0) {
        add(escaped(typed));
        continue;
      }
      // never closed, so the owner typed it
      const [{ at, href: to }, ...unclosed] = open.splice(i);
      for (const one of unclosed) out[one.at] = escaped(one.typed);
      if (tag === 'strong' || tag === 'u') {
        out.push(`</${tag}>`);
      } else if (tag === 'a') {
        const address = /^(?:https?|mailto):/i.test(to)
          ? escaped(to.replace(/^mailto:/i, '').replace(/"/g, '%22').replace(/\s/g, '%20'))
          : '';
        const same = (text: string) => text.replace(/^https?:\/\//i, '').replace(/\/$/, '').trim();
        const text = out.slice(at).join('').replace(/<\/?(?:strong|u)>/g, '');
        if (address && addresses && same(text) !== same(address)) add(text.trim() ? ` (${address})` : address);
      } else if (tag === 'li') {
        newLine();
      } else if (tag !== 'ul') {
        add('\n');
      }
    }
  }
  for (const one of open) out[one.at] = escaped(one.typed);
  out.push(escaped(message.slice(from)));
  return out.join('').trim();
};

// As Telegram counts: without the formatting, and an escaped character (its
// four names, or a number) as one.
const lengthOf = (words: string) =>
  words
    .replace(/<\/?(?:strong|u)>/g, '')
    .trim()
    .replace(/&(?:lt|gt|amp|quot|#\d+|#x[\da-f]+);/gi, ' ').length;

// The addresses of links are left out when only they make a post too long, and
// then the dashes of its lists.
const wordsToSend = (message: string, media: boolean) => {
  const fits = (words: string) => lengthOf(words) <= (media ? CAPTION : MESSAGE);
  const words = telegramWords(message);
  if (fits(words)) return words;
  const plain = telegramWords(message, false);
  return fits(plain) ? plain : telegramWords(message, false, false);
};

const failure = (err: any) => err?.response?.body?.error_code || err?.code;

export class OursTelegramProvider extends TelegramProvider {
  // The browser asks every few seconds. The place in the inbox is kept here,
  // so query.id isn't used. Nothing is connected or posted before the owner
  // has chosen one of these chats. The code belongs to the first business that
  // asks about it, the one whose screen shows it.
  override async getBotId(query: { id?: number; word: string }, organizationId = '', channels?: Channels) {
    await ioRedis.set(ownerKey(query.word), organizationId, 'EX', HOUR, 'NX');
    if ((await ioRedis.get(ownerKey(query.word))) !== organizationId) {
      return {};
    }
    await this.readInbox();
    const chats = (await this.chats(query.word, organizationId, channels)).map(({ chat }) => chat);
    return chats.length ? { chatId: chats[0].id, chats } : {};
  }

  // The chats where someone who may connect them posted the code, in order.
  private async chats(word: string, organizationId: string, channels?: Channels) {
    const found: Shown[] = [];
    // A member of a group may post the code before its administrator does.
    const asked = new Map<string, boolean | undefined>();
    for (const saved of await ioRedis.lrange(codesKey(word), 0, -1)) {
      const code: Code = JSON.parse(saved);
      if (found.length === MOST_CHATS) {
        break;
      }
      if (found.some(({ chat }) => chat.id === code.chat.id)) {
        continue;
      }
      const known = await ioRedis.get(chatKey(word, code.chat.id));
      if (known) {
        found.push(JSON.parse(known));
        continue;
      }
      const sender = JSON.stringify([code.chat.id, code.from?.id, code.sender_chat?.id]);
      if (!asked.has(sender)) {
        asked.set(sender, await this.mayConnect(code));
      }
      if (asked.get(sender) === false) {
        // only this message, as an administrator's may have come in since
        await ioRedis.lrem(codesKey(word), 0, saved);
      }
      const chat = asked.get(sender) && (await this.describe(code.chat));
      if (chat) {
        const shown = {
          chat,
          messageId: code.message_id,
          savedAs: channels && (await this.savedAs(chat.id, organizationId, channels)),
        };
        await ioRedis.set(chatKey(word, chat.id), JSON.stringify(shown), 'EX', HOUR);
        found.push(shown);
      } else if (asked.get(sender)) {
        // the next request asks again
        asked.set(sender, undefined);
      }
    }
    return found;
  }

  // The business may have this chat already, under the public name that
  // upstream saved it by, or under the number it had before it was upgraded.
  private async savedAs(chatId: number, organizationId: string, channels: Channels) {
    for (const { id, providerIdentifier } of await channels.getIntegrationsList(organizationId)) {
      if (providerIdentifier !== this.identifier) {
        continue;
      }
      const channel = await channels.getIntegrationById(organizationId, id);
      const saved = channel?.token;
      if (saved === String(chatId) || (saved && (await ioRedis.get(movedKey(saved))) === String(chatId))) {
        return channel!.internalId;
      }
    }
    return undefined;
  }

  // Undefined when Telegram can't say now, or while the bot may not post there.
  private async describe({ id, type }: Code['chat']): Promise<TelegramChat | undefined> {
    try {
      const bot = await telegramBot.getChatMember(id, (await telegramBot.getMe()).id);
      const { title, username, photo, permissions } = await telegramBot.getChat(id);
      const mayPost =
        type === 'channel'
          ? bot.status === 'administrator' && bot.can_post_messages
          : bot.status === 'administrator' ||
            (bot.status === 'member' && permissions?.can_send_messages !== false) ||
            (bot.status === 'restricted' && bot.can_send_messages);
      if (!mayPost) {
        return undefined;
      }
      return {
        id,
        name: title || '',
        channel: type === 'channel',
        username,
        picture: await this.picture(photo?.small_file_id),
      };
    } catch (err) {
      console.log('Telegram connect: could not look into the chat', failure(err));
      return undefined;
    }
  }

  override async authenticate(params: { code: string; codeVerifier: string; refresh?: string }) {
    // the chat that the owner chose, if it is one of those they were shown
    const shown = await ioRedis.get(chatKey(params.codeVerifier, params.code));
    await ioRedis.del(codesKey(params.codeVerifier));
    if (!shown) {
      return 'No chat found';
    }
    await ioRedis.del(chatKey(params.codeVerifier, params.code));
    const chosen: Shown = JSON.parse(shown);

    const chat = await telegramBot.getChat(chosen.chat.id).catch((err): undefined => {
      console.log('Telegram connect: could not open the chat', failure(err));
      return undefined;
    });
    if (!chat?.id) {
      return 'No chat found';
    }

    await this.greet(chat.id, chosen.messageId);
    return {
      // not its public name, as upstream does: that can change
      id: chosen.savedAs || String(chat.id),
      name: chat.title!,
      accessToken: String(chat.id),
      refreshToken: '',
      expiresIn: dayjs().add(200, 'year').unix() - dayjs().unix(),
      picture: await this.picture(chat.photo?.big_file_id),
      username: chat.username!,
    };
  }

  // Each reply is sent the same way as the post, with its own media and words.
  override async checkValidity(
    posts: Array<ValidityMedia[]>,
    settings: any,
    additionalSettings: any[],
    value: { content?: string }[] = []
  ): Promise<string | true> {
    for (const [i, media] of posts.entries()) {
      const words = this.sentLength(value[i]?.content || '', !!media?.length);
      const most = media?.length ? CAPTION : MESSAGE;
      if (words > most) {
        return `Telegram allows up to ${most.toLocaleString('en-GB')} characters${
          media?.length ? ' with a picture or video' : ''
        }, and ${this.entry(i)} has ${words.toLocaleString('en-GB')}. Shorten it${
          media?.length ? ', or take the picture or video out' : ''
        }.`;
      }
    }
    const large = await Promise.all(
      posts.flatMap((media, i) => (media || []).map(({ path }) => this.tooLarge(path, this.entry(i))))
    );
    return large.find(Boolean) || true;
  }

  private entry(i: number) {
    return i ? `reply ${i}` : 'this post';
  }

  // The words as they are sent, by the post activity and then by post below.
  private sentLength(content: string, media: boolean) {
    const html = stripHtmlValidation(this.editor, content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content));
    return lengthOf(wordsToSend(html, media));
  }

  // A file on our own disk is uploaded instead, which allows more. This is how
  // upstream's processMedia tells.
  private uploaded(path: string) {
    return (
      !path?.startsWith('http') ||
      ((process.env.STORAGE_PROVIDER || 'local') === 'local' &&
        path.startsWith(process.env.FRONTEND_URL || 'http://localhost:5000'))
    );
  }

  // When the size can't be read within five seconds, Telegram decides.
  private async tooLarge(path: string, entry: string) {
    const video = hasExtension(path, 'mp4');
    const most = video ? VIDEO_MB : PICTURE_MB;
    if (this.uploaded(path)) {
      return '';
    }
    // as upstream's mediaSize, which can't be stopped
    const size = await fetch(path, {
      method: 'HEAD',
      headers: { 'accept-encoding': 'identity' },
      dispatcher: getSsrfSafeDispatcher(),
      signal: AbortSignal.timeout(5000),
    } as any).then(
      (head) => (head.ok ? Number(head.headers.get('content-length')) : 0),
      () => 0
    );
    if (!size || size <= most * 1e6) {
      return '';
    }
    return `Telegram can’t take a ${video ? 'video' : 'picture'} over ${most} MB, and ${entry} has one of ${
      Math.ceil(size / 1e5) / 10
    } MB. Choose a smaller one.`;
  }

  override async post(id: string, accessToken: string, postDetails: PostDetails[], integration?: Integration) {
    return this.deliver(id, accessToken, postDetails, integration, (chatId, details) =>
      super.post(id, chatId, details)
    );
  }

  override async comment(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ) {
    // An upgraded group numbers its messages afresh, so there the number of a
    // post from before could be somebody else's message: the reply to it is sent
    // on its own, unless a post of ours has that number there.
    return this.deliver(id, accessToken, postDetails, integration, async (chatId, details) =>
      chatId === accessToken || (await this.sentTo(chatId, lastCommentId || postId))
        ? super.comment(id, postId, lastCommentId, chatId, details, integration)
        : super.comment(id, '', undefined, chatId, details, integration)
    );
  }

  // Without an answer in two seconds, the reply is sent on its own.
  private async sentTo(chatId: string, messageId: string) {
    return !!(await Promise.race([ioRedis.get(sentKey(chatId, messageId)).catch((): null => null), timer(2000)]));
  }

  private async deliver(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration | undefined,
    send: (chatId: string, details: PostDetails[]) => Promise<PostResponse[]>
  ) {
    const details = postDetails.map((post) => ({
      ...post,
      message: wordsToSend(post.message || '', !!post.media?.length),
    }));
    const link = (chatId: string, sent: PostResponse[]) =>
      sent.map((post) => ({ ...post, releaseURL: this.link(id, chatId, post, integration) }));
    try {
      return link(accessToken, await send(accessToken, details));
    } catch (err) {
      const moved = this.movedTo(err);
      if (!moved) {
        throw this.neverTaken(err) ? new NotSentYet(this.identifier) : err;
      }
      // for savedAs, when the owner connects the group again
      void this.keep(movedKey(accessToken), moved);
      try {
        const sent = await send(moved, details);
        for (const { postId } of sent) void this.keep(sentKey(moved, postId), '1', 30 * 24 * HOUR);
        return link(moved, sent);
      } catch (again) {
        throw this.neverTaken(again) ? new NotSentYet(this.identifier) : again;
      }
    }
  }

  // Never waited for, nor allowed to fail a post.
  private async keep(key: string, value: string, seconds?: number) {
    try {
      await (seconds ? ioRedis.set(key, value, 'EX', seconds) : ioRedis.set(key, value));
    } catch (err) {
      console.log('Telegram: could not keep what it said about an upgraded group', failure(err));
    }
  }

  // A small group that Telegram has turned into a supergroup refuses every post
  // and says its new number, each time. Not when a first album is out already.
  private movedTo(err: any) {
    if (err?.type !== 'bad_body' || currentSend()?.landed) {
      return undefined;
    }
    try {
      const moved = JSON.parse(err.details?.[0]?.json).parameters?.migrate_to_chat_id;
      return moved && String(moved);
    } catch {
      return undefined;
    }
  }

  // Telegram didn't know our bot, or no connection was made. The library keeps
  // only the words of what went wrong.
  private neverTaken(err: any) {
    return (
      (err?.code === 'ETELEGRAM' && [401, 404].includes(failure(err))) ||
      (err?.code === 'EFATAL' && /\b(?:connect E[A-Z]+|getaddrinfo E[A-Z_]+|AggregateError|before secure TLS connection)\b/.test(err.message))
    );
  }

  // A private chat has no name to link by, so upstream's link leads nowhere.
  private link(id: string, chatId: string, { postId }: PostResponse, integration?: Integration) {
    const name = integration?.profile || (/^-?\d+$/.test(id) ? '' : id);
    return `https://t.me/${name || `c/${chatId.replace('-100', '')}`}/${postId}`;
  }

  // Asking for the messages after the last one tells Telegram to forget those
  // before it, so that is done only once their codes are put away.
  private async readInbox() {
    if (!(await ioRedis.set(INBOX, '1', 'EX', 10, 'NX'))) {
      return;
    }
    try {
      let offset: number | undefined;
      for (let page = 0; page < 5; page++) {
        const updates = await telegramBot.getUpdates({
          ...(offset ? { offset } : {}),
          allowed_updates: ['message', 'channel_post'],
        });
        if (!updates.length) {
          return;
        }
        for (const update of updates) {
          await this.keepCode(update);
        }
        offset = updates[updates.length - 1].update_id + 1;
      }
    } catch (err: any) {
      // Nothing is lost: the next request reads the same messages again.
      console.log('Telegram connect: could not read messages', failure(err));
    } finally {
      await ioRedis.del(INBOX);
    }
  }

  private async keepCode(update: TelegramBot.Update) {
    const message = update.message || update.channel_post;
    if (message?.migrate_to_chat_id) {
      await ioRedis.set(movedKey(message.chat.id), String(message.migrate_to_chat_id));
    }
    const word = message?.text?.trim().match(/^\/connect(?:@\w+)? ([A-Za-z0-9]{10})$/)?.[1];
    if (!word) {
      return;
    }
    const { id, type } = message!.chat;
    const code = {
      chat: { id, type },
      message_id: message!.message_id,
      ...(message!.from ? { from: { id: message!.from.id } } : {}),
      ...(message!.sender_chat ? { sender_chat: { id: message!.sender_chat.id } } : {}),
    };
    await ioRedis.rpush(codesKey(word), JSON.stringify(code));
    await ioRedis.expire(codesKey(word), HOUR);
  }

  // Only its administrators can post in a channel. Anyone can write in a group.
  // Undefined when Telegram can't say now: the next request asks again.
  private async mayConnect({ chat, sender_chat, from }: Code): Promise<boolean | undefined> {
    if (chat.type === 'channel') {
      return true;
    }
    if (chat.type !== 'group' && chat.type !== 'supergroup') {
      return false;
    }
    // an administrator who posts as the group itself
    if (sender_chat) {
      return sender_chat.id === chat.id;
    }
    if (!from) {
      return false;
    }
    try {
      const { status } = await telegramBot.getChatMember(chat.id, from.id);
      return status === 'administrator' || status === 'creator';
    } catch (err) {
      // the bot has left, or may not see who the members are
      return [400, 403].includes(failure(err)) ? false : undefined;
    }
  }

  override async getBotLinks() {
    try {
      return await super.getBotLinks();
    } catch (err) {
      throw new Error(`Telegram connect: could not read the bot's name (${failure(err)})`);
    }
  }

  override async botIsAdmin(chatId: number, botId: number) {
    const member = await telegramBot.getChatMember(chatId, botId).catch((): undefined => undefined);
    return (
      (member?.status === 'administrator' || member?.status === 'creator') &&
      !!member.can_delete_messages
    );
  }

  // Upstream's two messages. The channel is connected whether or not they work.
  private async greet(chatId: number, messageId: number) {
    const quiet = (): undefined => undefined;
    const bot = await telegramBot.getMe().catch(quiet);
    if (!bot || !(await this.botIsAdmin(chatId, bot.id))) {
      await telegramBot
        .sendMessage(
          chatId,
          "Connection Successful. I don't have admin privileges to delete these messages, please go ahead and remove them yourself."
        )
        .catch(quiet);
      return;
    }

    await telegramBot.deleteMessage(chatId, messageId).catch(quiet);
    const success = await telegramBot
      .sendMessage(chatId, 'Connection Successful. Message will be deleted in 10 seconds.')
      .catch(quiet);
    if (success) {
      setTimeout(() => {
        telegramBot.deleteMessage(chatId, success.message_id).catch(quiet);
      }, 10000);
    }
  }

  // The picture itself, for our own storage.
  private async picture(fileId?: string) {
    if (!fileId) {
      return '';
    }
    try {
      const response = await fetch(await telegramBot.getFileLink(fileId), {
        signal: AbortSignal.timeout(10000),
      });
      return response.ok
        ? `data:image/jpeg;base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`
        : '';
    } catch {
      return '';
    }
  }
}
