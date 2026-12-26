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
import { chargedMonth, chargedPlace, monthFull } from '../publishing/charged.posts';
import { ChargedPostsRepository } from './charged.posts.repository';

dayjs.extend(utc);

// a post about to be queued: its words, then its replies'
export type Wanted = {
  integrationId: string; date: string | Date; texts: string[];
  // the stored post it replaces, or moves
  id?: string; every?: number | null;
};
type Dated = { date: string | Date; every?: number | null; again?: boolean };

// How often it goes out in this month from now on. A post in the queue whose
// time has passed is about to go.
function times({ date, every, again }: Dated, month: string, now = dayjs.utc()) {
  const start = dayjs.utc(`${month}-01`);
  const end = start.add(1, 'month');
  let count = 0;
  let next = dayjs.utc(date);
  if (!again) {
    if (chargedMonth(next.isBefore(now) ? now.toDate() : next.toDate()) === month) count++;
    if (!every) return count;
    next = next.add(every, 'day');
  }
  if (!every) return count;
  const from = start.isAfter(now) ? start : now;
  if (next.isBefore(from)) next = next.add(Math.ceil(from.diff(next, 'day', true) / every) * every, 'day');
  for (; next.isBefore(end); next = next.add(every, 'day')) count++;
  return count;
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
      for (const text of posts.flatMap((post) => post.texts)) {
        const reason = rules.refuses?.(stripHtmlValidation('normal', text || '', true));
        if (reason) throw this.refusal(reason);
      }
      await this.checkMonths(orgId, identifier, rules.monthly, posts);
    }
  }

  private async checkMonths(orgId: string, identifier: string, monthly: number, posts: Wanted[]) {
    const rows = await this._repository.waiting(orgId, identifier);
    // A failed post leaves its replies in the queue, and they won't go out.
    const thread = (row: { group: string; integrationId: string }) => `${row.group} ${row.integrationId}`;
    const roots = new Set(rows.filter((row) => !row.parentPostId).map(thread));
    const waiting = rows.filter((row) => roots.has(thread(row)));
    // the replies of a stored post are in its group, on its channel
    const replaced = new Map(posts.map((post) => {
      const root = post.id && waiting.find((row) => row.id === post.id);
      return [post, root ? waiting.filter((row) => row.group === root.group && row.integrationId === root.integrationId) : []];
    }));
    const others = waiting.filter((row) => ![...replaced.values()].some((rows) => rows.includes(row)));
    const now = new Date();
    // A repeating post is held to its first month here, and to each later one
    // as it goes out.
    const months = new Set(posts.map(({ date }) => chargedMonth(dayjs.utc(date).isBefore(now) ? now : date)));
    for (const month of months) {
      const count = (stored: typeof waiting) => stored.reduce((sum, row) => sum + times({
        date: row.publishDate, every: row.intervalInDays, again: row.state === 'PUBLISHED',
      }, month), 0);
      // a drag names the post without its replies
      const asked = posts.reduce((sum, post) =>
        sum + times(post, month) * Math.max(post.texts.length, replaced.get(post)!.length), 0);
      // a change that asks for no more than it already had is always fine
      if (asked <= count([...replaced.values()].flat())) continue;
      const sent = await this._repository.sent(chargedPlace(orgId, identifier, month));
      if (sent + count(others) + asked > monthly) throw this.refusal(monthFull(identifier, monthly, month));
    }
  }

  // Refused before any write, so the editor may offer a retry at once
  // (calendar.save.ts).
  private refusal(message: string) {
    return new BadRequestException({ statusCode: 400, message, calendarRefused: true });
  }
}
