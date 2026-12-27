// OURS: Telegram connect for a bot that every customer shares, @KanosenaBot,
// and so one inbox of messages. One reader at a time puts each connect code
// away for the screen that waits for it, and an administrator connects a group.
// Failures are logged by their code only. An owner is told while scheduling
// about a post that Telegram would refuse when it's due. The words the bot
// posts, the connect link and how posts are sent are upstream's
// TelegramProvider, unchanged. Used
// in place of upstream's by marked lines in integrations/integration.manager.ts
// and api/routes/integrations.controller.ts.
import TelegramBot from 'node-telegram-bot-api';
import dayjs from 'dayjs';
import striptags from 'striptags';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { PostDetails, PostResponse } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { ValidityMedia } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { Integration } from '@prisma/client';

const telegramBot = new TelegramBot(process.env.TELEGRAM_TOKEN!);

// core.telegram.org/bots/api: the words with a picture or video (its caption,
// counted without the formatting), and files Telegram fetches by their address.
// Where it doesn't say, we take the stricter reading: an emoji counts as the
// editor counts it, often two, and a MB is a million bytes.
const CAPTION = 1024;
const PICTURE_MB = 5;
const VIDEO_MB = 20;

const HOUR = 3600;
const INBOX = 'telegramInbox';
const codesKey = (word: string) => `telegramCodes:${word}`;
// read by authenticate, under upstream's name
const pairKey = (word: string) => `telegramPair:${word}`;

type Code = Pick<TelegramBot.Message, 'chat' | 'message_id' | 'from' | 'sender_chat'>;

const failure = (err: any) => err?.response?.body?.error_code || err?.code;

export class OursTelegramProvider extends TelegramProvider {
  // The browser asks every two seconds. The place in the inbox is kept here,
  // so query.id isn't used.
  override async getBotId(query: { id?: number; word: string }) {
    await this.readInbox();
    const paired = await ioRedis.get(pairKey(query.word));
    if (paired) {
      return { chatId: Number(paired) };
    }
    // A member of a group may post the code before its administrator does.
    const refused = new Set<string>();
    for (const saved of await ioRedis.lrange(codesKey(query.word), 0, -1)) {
      const code: Code = JSON.parse(saved);
      const sender = JSON.stringify([code.chat.id, code.from?.id, code.sender_chat?.id]);
      const allowed = refused.has(sender) ? false : await this.mayConnect(code);
      if (allowed === undefined) {
        // its turn stays before any message that came after it
        return {};
      }
      if (allowed === false) {
        refused.add(sender);
        // only this message, as an administrator's may have come in since
        await ioRedis.lrem(codesKey(query.word), 0, saved);
      }
      if (allowed) {
        // Only the first answer posts in the chat. A phone that missed it asks again.
        if (await ioRedis.set(pairKey(query.word), String(code.chat.id), 'EX', HOUR, 'NX')) {
          await this.greet(code.chat.id, code.message_id);
        }
        return { chatId: code.chat.id };
      }
    }
    return {};
  }

  override async authenticate(params: { code: string; codeVerifier: string; refresh?: string }) {
    const chatId = await ioRedis.get(pairKey(params.codeVerifier));
    if (!chatId) {
      return 'No chat found';
    }
    await ioRedis.del(pairKey(params.codeVerifier));
    await ioRedis.del(codesKey(params.codeVerifier));

    const chat = await telegramBot.getChat(chatId).catch((err): undefined => {
      console.log('Telegram connect: could not open the chat', failure(err));
      return undefined;
    });
    if (!chat?.id) {
      return 'No chat found';
    }

    return {
      id: String(chat.username ? chat.username : chat.id),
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
      const words = media?.length ? this.sentLength(value[i]?.content || '') : 0;
      if (words > CAPTION) {
        return `Telegram allows up to ${CAPTION.toLocaleString('en-GB')} characters with a picture or video, and ${
          this.entry(i)
        } has ${words.toLocaleString('en-GB')}. Shorten it, or take the picture or video out.`;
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

  // The words as they are sent, by the post activity and then upstream's
  // sendMessageInternal. Telegram trims both ends, and reads an escaped
  // character (its four names, or a number) as one.
  private sentLength(content: string) {
    const html = stripHtmlValidation(this.editor, content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content));
    return striptags(html.replace(/<\/p>|<br[^>]*>/gi, '\n'))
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

  override async post(id: string, accessToken: string, postDetails: PostDetails[]) {
    return this.linked(accessToken, await super.post(id, accessToken, postDetails));
  }

  override async comment(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ) {
    return this.linked(
      accessToken,
      await super.comment(id, postId, lastCommentId, accessToken, postDetails, integration)
    );
  }

  // A private chat has no name to link by, so upstream's link leads nowhere.
  private linked(chatId: string, sent: PostResponse[]) {
    return sent.map((post) => ({
      ...post,
      releaseURL: post.releaseURL.replace(`https://t.me/${chatId}/`, `https://t.me/c/${chatId.replace('-100', '')}/`),
    }));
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
