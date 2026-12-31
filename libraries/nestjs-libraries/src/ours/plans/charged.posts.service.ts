// OURS: tells the owner while they schedule, and not when the post is due,
// that it can't go out on a platform that charges us for each post: its month
// is full, or its words hold something that costs extra. The rules are the
// provider's own (SendRules), and hold again as the post is sent, which is
// what keeps to them when two are saved at once or a post repeats.
import { BadRequestException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import type { SendRules } from '../publishing/send.rules';
import { chargedMonth, chargedPlace, monthShort, repeatShort, repeatTooOften } from '../publishing/charged.posts';
import { LATE_MS } from '../publishing/send.outcome';
import { ChargedPostsRepository } from './charged.posts.repository';

dayjs.extend(utc);
const DAY = 24 * 60 * 60 * 1000;

// a post about to be queued: its words, then its replies'
export type Wanted = {
  integrationId: string; date: string | Date; texts: string[];
  // the stored post it replaces, or moves: a drag names it without its replies
  id?: string; moved?: boolean; every?: number | null;
  // it repeats and has gone out already, so only its later dates are left
  again?: boolean;
  // only the replies still to come under a post that is out, which are counted
  // already: `left`
  waiting?: boolean;
};
type Stored = Awaited<ReturnType<ChargedPostsRepository['threads']>>;
type Dated = { date: string | Date; every?: number | null; again?: boolean };

// How often it goes out in this month from now on. A post in the queue whose
// time has passed is about to go, unless it repeats and is too late: that one
// waits for its next date (reanchorInterval). Under a day isn't a repeat, as
// in upstream's calendar.
function times({ date, every, again }: Dated, month: string, now = dayjs.utc()) {
  const start = dayjs.utc(`${month}-01`);
  const first = dayjs.utc(date);
  const step = every && every >= 1 ? every * DAY : 0;
  const late = step && now.diff(first) > LATE_MS;
  const once = !again && !late && chargedMonth(first.isBefore(now) ? now.toDate() : first.toDate()) === month ? 1 : 0;
  if (!step) return once;
  // The later dates from now on in this month, worked out and not walked
  // through: this runs while everybody else waits.
  const before = (moment: dayjs.Dayjs) => Math.max(again ? 0 : 1, Math.ceil(moment.diff(first) / step));
  return once + before(start.add(1, 'month')) - before(start.isAfter(now) ? start : now);
}

const replaces = (thread: Stored, { id }: Wanted) => thread.some((row) => row.id === id);
const rootOf = (thread?: Stored) => thread?.find((row) => !row.parentPostId);

// A repeating post goes out again after one that failed, until it has failed
// too often. Then nothing writes to it any more.
const stopped = (root: Stored[number]) => root.state === 'ERROR' &&
  dayjs.utc(root.updatedAt).add((root.intervalInDays || 0) + 1, 'day').isBefore(dayjs.utc());

// The most dates a repeat has in one month.
const most = (every?: number | null) => (every && every >= 1 ? Math.ceil(31 / every) : 0);

// Under a post that is out, the replies still waiting usually follow within
// hours. Those of one that failed stay in the queue, and don't go out, nor
// does one that was added since (Post now is saved just after its own date).
type Sent = { state: string; publishDate: Date; createdAt: Date };
export const stillFollows = (root: Sent, reply?: Sent) =>
  root.state === 'PUBLISHED' && dayjs.utc(root.publishDate).add(2, 'day').isAfter(dayjs.utc()) &&
  reply?.state === 'QUEUE' && dayjs.utc(reply.createdAt).isBefore(dayjs.utc(root.publishDate).add(2, 'minute'));

const replies = (thread: Stored, month: string) =>
  month === chargedMonth() ? thread.filter((row) => stillFollows(rootOf(thread)!, row)).length : 0;

// What a stored thread still sends in this month.
function left(thread: Stored, month: string) {
  const root = rootOf(thread);
  if (!root || !['QUEUE', 'PUBLISHED', 'ERROR'].includes(root.state)) return 0;
  const { publishDate: date, intervalInDays: every, state } = root;
  const again = state !== 'QUEUE';
  const dates = again && (!every || stopped(root)) ? 0 : times({ date, every, again }, month);
  return thread.length * dates + replies(thread, month);
}

@Injectable()
export class ChargedPostsService {
  constructor(private _repository: ChargedPostsRepository, private _integrationManager: IntegrationManager) {}

  async check(orgId: string, wanted: Wanted[]) {
    if (!wanted.length) return;
    const channels = await this._repository.platforms(orgId, wanted.map((post) => post.integrationId));
    for (const identifier of new Set(channels.map((channel) => channel.providerIdentifier))) {
      const provider = this._integrationManager.getSocialIntegration(identifier) as { sending?: SendRules } | undefined;
      const rules = provider?.sending;
      if (!rules?.monthly) continue;
      const posts = wanted.filter(({ integrationId }) =>
        channels.some((channel) => channel.id === integrationId && channel.providerIdentifier === identifier));
      const threads = await this.threads(orgId, identifier, posts);
      // a drag names the post without its replies, which move along with it
      const words = (post: Wanted) =>
        (post.moved && threads.find((thread) => replaces(thread, post))?.map(({ content }) => content)) || post.texts;
      for (const text of posts.flatMap(words)) {
        const reason = rules.refuses?.(stripHtmlValidation('normal', text || '', true));
        if (reason) throw this.refusal(reason);
      }
      await this.checkMonths(orgId, identifier, rules.monthly, posts.filter(({ waiting }) => !waiting), threads);
    }
  }

  private async threads(orgId: string, identifier: string, posts: Wanted[]) {
    const rows = await this._repository.threads(orgId, identifier, posts.flatMap(({ id }) => id ?? []));
    const stored = new Map<string, Stored>();
    for (const row of rows) {
      const key = `${row.group} ${row.integrationId}`;
      stored.set(key, [...(stored.get(key) ?? []), row]);
    }
    return [...stored.values()];
  }

  private async checkMonths(orgId: string, identifier: string, monthly: number, posts: Wanted[], threads: Stored[]) {
    const [replaced, others] = [true, false].map((mine) =>
      threads.filter((thread) => posts.some((post) => replaces(thread, post)) === mine));
    const now = new Date();
    const monthOf = (date?: string | Date) => chargedMonth(dayjs.utc(date).isBefore(now) ? now : date);
    // Those that don't repeat, by the one month they are for.
    const once = new Map<string, Stored[]>();
    for (const thread of others) {
      const root = rootOf(thread);
      if (most(root?.intervalInDays)) continue;
      const month = monthOf(root?.publishDate);
      once.set(month, [...(once.get(month) ?? []), thread]);
    }
    const repeating = others.filter((thread) => most(rootOf(thread)?.intervalInDays));
    const wanted = posts.map((post) => {
      const thread = threads.find((one) => replaces(one, post));
      const root = rootOf(thread);
      return {
        post, thread, root, over: !!post.again && !!root && stopped(root),
        size: (post.moved && thread?.length) || post.texts.length,
      };
    });
    const threaded = wanted.some(({ size }) => size > 1);
    const repeats = wanted.filter(({ post, over }) => !over && most(post.every));
    // Five refused dates in a row end a repeat, so one that no month has room
    // for isn't taken, nor one that a later month has no room for: the next
    // twelve, any other with posts waiting, and the first twelve of a repeat
    // that starts later. The nearest sixty, which is a look-up each.
    const often = repeats.reduce((sum, { post, size }) => sum + most(post.every) * size, 0);
    if (often > monthly) throw this.refusal(repeatTooOften(identifier, monthly, often, threaded));
    const first = new Set(posts.map(({ date }) => monthOf(date)));
    const year = (month: string) =>
      Array.from({ length: 13 }, (_, i) => dayjs.utc(`${month}-01`).add(i, 'month').format('YYYY-MM'));
    const starts = repeating.map((thread) => monthOf(rootOf(thread)?.publishDate));
    const later = repeats.flatMap(({ post }) => [
      ...year(monthOf(post.date)),
      ...[...once.keys()].filter((month) => month > monthOf(post.date)),
      ...starts.filter((month) => month > monthOf(post.date)).flatMap(year),
    ]);
    for (const month of new Set([...first, ...[...new Set(later)].sort().slice(0, 60)])) {
      const count = (some: Stored[]) => some.reduce((sum, thread) => sum + left(thread, month), 0);
      const asked = wanted.reduce((sum, { post, thread, root, over, size }) => {
        if (over) return sum;
        const still = post.again && root ? replies(thread!, month) : 0;
        return sum + times(post, month) * size + still;
      }, 0);
      // A change that asks for no more than it already had is always fine. One
      // that failed and is scheduled again asks anew.
      const had = replaced.filter((thread) =>
        rootOf(thread)?.state !== 'ERROR' || posts.some((post) => post.again && replaces(thread, post)));
      if (asked <= count(had)) continue;
      const sent = await this._repository.sent(chargedPlace(orgId, identifier, month));
      const free = monthly - sent - count([...repeating, ...(once.get(month) ?? [])]);
      if (asked > free) {
        throw this.refusal(first.has(month)
          ? monthShort(identifier, monthly, month, asked, free, threaded) : repeatShort(identifier, monthly, month, asked, free));
      }
    }
  }

  // Refused before any write, so the editor may offer a retry at once
  // (calendar.save.ts).
  private refusal(message: string) {
    return new BadRequestException({ statusCode: 400, message, calendarRefused: true });
  }
}
