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
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { PostDetails, PostResponse } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { ValidityMedia } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { currentSend } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { NotSentYet } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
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
const chatKey = (word: string, chatId: number) => `telegramChat:${word}:${chatId}`;
// An owner whose own chat isn't among these starts again, with a new code.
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

// The tags that stripHtmlValidation leaves in a post. It has unescaped the
// words around them, so any other "<" was typed by the owner.
const TAG = /<(\/?)(ul|li|h[1-3]|p|strong|u|a|br)((?:\s(?:"[^"]*"|[^"<>])*)?)\/?>/gi;
// Words without any tag arrive as they were saved, already escaped.
const escaped = (text: string) =>
  text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&(?!(?:lt|gt|amp|quot|#\d+|#x[\da-f]+);)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

// Upstream sends bold, underline and new lines, and Telegram refuses a tag that
// it doesn't know or that isn't closed. A list, a heading and the address of a
// link become words and new lines.
export const telegramWords = (message: string) => {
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
  for (const found of message.matchAll(TAG)) {
    const [typed, closes, name, attributes] = found;
    const tag = name.toLowerCase();
    add(escaped(message.slice(from, found.index)));
    from = found.index! + typed.length;
    if (tag === 'br') {
      add('\n');
    } else if (!closes) {
      if (tag !== 'strong' && tag !== 'u' && tag !== 'a') newLine();
      const href = /\shref="((?:https?:|mailto:)[^"]*)"/i.exec(attributes)?.[1] || '';
      open.push({ tag, at: out.length, typed, href });
      if (tag === 'li') add('- ');
      else out.push(tag === 'strong' || tag === 'u' ? `<${tag}>` : '');
    } else {
      const i = findLastIndex(open, (one) => one.tag === tag);
      if (i < 0) {
        add(escaped(typed));
        continue;
      }
      // never closed, so the owner typed it
      const [{ at, href }, ...unclosed] = open.splice(i);
      for (const one of unclosed) out[one.at] = escaped(one.typed);
      if (tag === 'strong' || tag === 'u') {
        out.push(`</${tag}>`);
      } else if (tag === 'a') {
        const address = escaped(href.replace(/^mailto:/i, ''));
        const same = (text: string) => text.replace(/^https?:\/\//i, '').replace(/\/$/, '').trim();
        const text = out.slice(at).join('').replace(/<\/?(?:strong|u)>/g, '');
        if (address && same(text) !== same(address)) add(text.trim() ? ` (${address})` : address);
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

const failure = (err: any) => err?.response?.body?.error_code || err?.code;

export class OursTelegramProvider extends TelegramProvider {
  // The browser asks every few seconds. The place in the inbox is kept here,
  // so query.id isn't used. Nothing is connected or posted before the owner
  // has chosen one of these chats.
  override async getBotId(query: { id?: number; word: string }) {
    await this.readInbox();
    const chats = (await this.chats(query.word)).map(({ chat }) => chat);
    return chats.length ? { chatId: chats[0].id, chats } : {};
  }

  // The chats where someone who may connect them posted the code, in order.
  private async chats(word: string) {
    const found: { chat: TelegramChat; messageId: number }[] = [];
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
        found.push({ chat: JSON.parse(known), messageId: code.message_id });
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
        await ioRedis.set(chatKey(word, chat.id), JSON.stringify(chat), 'EX', HOUR);
        found.push({ chat, messageId: code.message_id });
      } else if (asked.get(sender)) {
        // the next request asks again
        asked.set(sender, undefined);
      }
    }
    return found;
  }

  // Undefined when Telegram can't say now, or while the bot may not post there.
  private async describe({ id, type }: Code['chat']): Promise<TelegramChat | undefined> {
    try {
      if (type === 'channel') {
        const bot = await telegramBot.getMe();
        const { status, can_post_messages } = await telegramBot.getChatMember(id, bot.id);
        if (status !== 'administrator' || !can_post_messages) {
          return undefined;
        }
      }
      const { title, username, photo } = await telegramBot.getChat(id);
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
    const chosen = (await this.chats(params.codeVerifier)).find(({ chat }) => String(chat.id) === params.code);
    await ioRedis.del(codesKey(params.codeVerifier));
    if (!chosen) {
      return 'No chat found';
    }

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
      id: String(chat.id),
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
      const words = this.sentLength(value[i]?.content || '');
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
  // Telegram reads an escaped character (its four names, or a number) as one.
  private sentLength(content: string) {
    const html = stripHtmlValidation(this.editor, content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content));
    return telegramWords(html)
      .replace(/<\/?(?:strong|u)>/g, '')
      .trim()
      .replace(/&(?:lt|gt|amp|quot|#\d+|#x[\da-f]+);/gi, ' ').length;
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
    return this.deliver(id, accessToken, postDetails, integration, (chatId, details) =>
      super.comment(id, postId, lastCommentId, chatId, details, integration)
    );
  }

  private async deliver(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration | undefined,
    send: (chatId: string, details: PostDetails[]) => Promise<PostResponse[]>
  ) {
    const details = postDetails.map((post) => ({ ...post, message: telegramWords(post.message || '') }));
    const link = (chatId: string, sent: PostResponse[]) =>
      sent.map((post) => ({ ...post, releaseURL: this.link(id, chatId, post, integration) }));
    try {
      return link(accessToken, await send(accessToken, details));
    } catch (err) {
      const moved = this.movedTo(err);
      if (!moved) {
        throw this.neverTaken(err) ? new NotSentYet(this.identifier) : err;
      }
      try {
        return link(moved, await send(moved, details));
      } catch (again) {
        throw this.neverTaken(again) ? new NotSentYet(this.identifier) : again;
      }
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
    const name = /^-?\d+$/.test(id) ? integration?.profile : id;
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
