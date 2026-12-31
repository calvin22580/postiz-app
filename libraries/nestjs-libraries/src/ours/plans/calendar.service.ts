// OURS (2026-12-17): consume the scheduler hold in the same transaction as the post.
// OURS (2026-12-17): bind the reservation to its paid period through commit.
// OURS: only the signed-in calendar calls this service. Weekly approvals
// already claim their own place before calling PostsService directly.
import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { CreatePostDto, Post } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { prepareSubmission } from '../publishing/calendar.intent'; // OURS (2026-12-17): authenticated Calendar only
import { calendarAttempts } from './calendar.attempt';
import { assertFailedMoveLater, assertFailedRetryChosen } from './calendar.failed';
import { assertChannelAvailable } from '../publishing/channel.availability';
import { calendarGroup, checkedRoot, checkCalendarEdits, type CalendarSession } from './calendar.editor';
import { CalendarRepository, savedRootId } from './calendar.repository';
import { calendarStale, checkCardVersion, checkEditorVersion } from './calendar.version';
import type { CalendarCardDto } from './dtos/calendar.card.dto';
import { ChargedPostsService, stillFollows } from './charged.posts.service';
import { PLAN_LIMIT_STATUS, PlanService, UsageTicket } from './plan.service';

dayjs.extend(utc);

// A post put in the queue for a time that has already passed publishes at
// once (the workflow sleeps for zero, and the hourly sweep picks up queued
// rows it missed). Only "Post now" may do that, so the owner chooses it
// knowingly. A short grace covers a slow save of "now-ish".
export const PAST_SCHEDULE_GRACE_MS = 2 * 60 * 1000;
export const PAST_SCHEDULE_MESSAGE =
  'That time has already passed. Choose a later time, or use Post now to publish straight away.';
type SavedRoot = { state: string; integrationId: string; parentPostId: string | null; deletedAt: Date | null };

export function isPast(date: string | undefined, now = Date.now()) {
  // The editor sends UTC without an offset (manage.modal.tsx, calendar.tsx).
  const when = dayjs.utc(date);
  return !!date && when.isValid() && when.valueOf() < now - PAST_SCHEDULE_GRACE_MS;
}

// Refused before any write, so the editor may offer a retry at once even for
// several channels (calendar.save.ts).
export function pastScheduleRefusal() {
  return new BadRequestException({ statusCode: 400, message: PAST_SCHEDULE_MESSAGE, calendarRefused: true });
}

export function assertNotInPast(body: CreatePostDto, existing: Map<string, SavedRoot>, now = Date.now()) {
  if (body.type !== 'schedule' && body.type !== 'update') return;
  for (const post of body.posts) {
    const root = existing.get(post.value[0].id);
    const same = !!root && !root.deletedAt && !root.parentPostId && root.integrationId === post.integration.id;
    // An update keeps a stored root's state. Upstream asks "already passed,
    // post now?" only for queued and published roots, never for a draft or
    // a failed post (assistant drafts included).
    const kept = body.type === 'update' ? same : same && (root.state === 'QUEUE' || root.state === 'PUBLISHED');
    if (!kept && isPast(post.date || body.date, now)) throw pastScheduleRefusal();
  }
}

@Injectable()
export class CalendarService {
  constructor(
    private _posts: PostsService,
    private _calendar: CalendarRepository,
    private _plans: PlanService,
    private _charged?: ChargedPostsService
  ) {}

  async getPostsByGroup(orgId: string, group: string, session: CalendarSession) {
    const data = await this._posts.getPostsByGroup(orgId, group);
    const groups = [data, ...data.siblings];
    const checks = await this._calendar.pages(orgId, groups.flatMap(g => g.posts.map(p => p.integrationId)), session);
    const checked = groups.some(item => checkedRoot(item.posts[0], checks));
    const member = checked ? await this._calendar.member(orgId, session) : undefined;
    return calendarGroup(data, session, member, checks);
  }

  async createPost(orgId: string, body: CreatePostDto, session?: CalendarSession, raw?: CreatePostDto) {
    // The editor offers whole days only.
    if (body.inter && !(Number.isInteger(body.inter) && body.inter >= 1)) {
      throw new BadRequestException({ statusCode: 400, message: 'A post repeats after a whole number of days.', calendarRefused: true });
    }
    // The editor also assigns IDs to unsaved posts. Only a stored root
    // already queued on this channel is an edit of an existing schedule.
    const rootId = (post: Post) => post.value[0].id;
    const attempts = calendarAttempts(body.posts);
    const requested = [...attempts.values()];
    const existing = await this._calendar.existing(orgId, body.posts);
    // A committed retry may now have a stale assistant check or have used
    // the last place. Recognise it before either can mask the prior save.
    if (requested.length) await this._calendar.assertUnsaved(orgId, requested);
    // A stale editor copy, before anything else reads the request. Nothing
    // is written yet; the write transaction checks again (calendar.version.ts).
    for (const post of body.posts) checkEditorVersion(post, existing, true);
    await this._calendar.assertNotSending(orgId, [...existing.keys()]);
    const checks = await this._calendar.pages(orgId, [
      ...body.posts.map(p => p.integration.id), ...Array.from(existing.values(), row => row.integrationId),
    ], session);
    const pilot = prepareSubmission(checks, body, session, raw);
    const assistant = [...existing.values()].some(row => row.creationMethod === 'MCP');
    const member = assistant || pilot ? await this._calendar.member(orgId, session) : undefined;
    // Before any check or reservation reads the date. A pilot submission
    // must name a future time, which it has pinned.
    if (!pilot) keepQueuedDates(body, existing);
    checkCalendarEdits(body.posts, existing, session, member, checks);
    // After every check that recognises a committed retry or a stale edit,
    // and before any reservation or write.
    assertNotInPast(body, existing);
    const pending = new Map<Post, UsageTicket>();
    // After the retry and stale-edit checks, before any reservation or write.
    assertFailedRetryChosen(body, existing);
    // An update leaves a post that is out, or a draft, as it is. One that is
    // out and was already repeating goes out again with the new words.
    const kept = (post: Post) => {
      const root = existing.get(rootId(post));
      return body.type === 'update' && root && root.state !== 'QUEUE' ? root : undefined;
    };
    const again = (post: Post) => !!body.inter && !!kept(post)?.intervalInDays && kept(post).state !== 'DRAFT';
    // Of any other that is out, only the replies still to come are sent.
    const parts = (post: Post) => !kept(post) || again(post) ? post.value
      : post.value.filter(({ id }) => stillFollows(kept(post), existing.get(id)));
    await this._charged?.check(orgId, body.posts.filter((post) =>
      body.type !== 'draft' && parts(post).length
    ).map((post) => ({
      integrationId: post.integration.id, id: rootId(post), texts: parts(post).map((part) => part.content),
      date: body.type === 'now' ? new Date() : post.date || body.date, every: body.inter ? +body.inter : null, again: again(post),
      waiting: !!kept(post) && !again(post),
    }))).catch(async (error) => {
      // A retry may have waited for its own first copy, which is saved by now.
      if (requested.length) await this._calendar.assertUnsaved(orgId, requested);
      throw error;
    });
    try {
      // Reserve the entire request before starting any channel's workflow.
      for (const post of body.posts) {
        const root = existing.get(rootId(post));
        if (body.type === 'draft') continue;
        // An update preserves existing states, but inserts default to QUEUE.
        if (body.type === 'update' && root && root.state !== 'QUEUE') continue;
        const sameRoot = !!root && !root.parentPostId && root.integrationId === post.integration.id;
        if (sameRoot && root.state === 'QUEUE') continue;
        try {
          // A failed post on the same channel already used its place.
          const ticket = sameRoot && root.state === 'ERROR'
            ? await this._plans.retry(orgId)
            : await this._plans.claim(orgId, 'postsScheduled', undefined, pending.size);
          if (ticket) pending.set(post, ticket);
        } catch (error) {
          if (!(error instanceof HttpException) || error.getStatus() !== PLAN_LIMIT_STATUS) throw error;
          if (requested.length) await this._calendar.assertUnsaved(orgId, requested);
          // The earlier reservations will go back, so "you've used all"
          // would be misleading once the owner sees the message.
          const message = pending.size
            ? 'You don’t have enough scheduled posts left for all these channels. Choose fewer channels or check Plan and usage.'
            : error.message;
          // Refused before any channel's write, so the editor may offer a
          // retry at once even for several channels (calendar.save.ts).
          throw new HttpException({ statusCode: PLAN_LIMIT_STATUS, message, calendarRefused: true }, PLAN_LIMIT_STATUS);
        }
      }

      // Channels commit one at a time. Until one has, a refusal wrote nothing.
      let written = false;
      return await this._posts.createPost(orgId, body, 'WEB', false, async (post, write) => {
        const before = existing.get(rootId(post));
        const ticket = pending.get(post);
        const result = await this._calendar.save(
          orgId, before, write, pilot || before?.creationMethod === 'MCP' ? member : undefined,
          { post, existing, session, attempt: attempts.get(post), requested, refused: !written }, ticket?.standardReservation, ticket?.schedulerHold,
          ticket?.track
        );
        written = true;
        // The whole channel (root, replies, tags and sweep) committed. Later
        // failures, including another channel's, must not refund this one.
        if (ticket?.period === null && !savedRootId(result)) return result;
        pending.delete(post);
        if (ticket?.period === null) await this._plans.confirm(orgId, ticket);
        return result;
      });
    } finally {
      for (const ticket of pending.values()) await this._plans.giveBack(orgId, ticket);
    }
  }

  changeDate(orgId: string, id: string, date: string, action: 'schedule' | 'update', card?: CalendarCardDto) {
    return this._posts.changeDate(orgId, id, date, action, async (post, write) => {
      // A card the owner still sees for a post deleted since is stale, not missing.
      if (card && post.deletedAt && !post.parentPostId) throw calendarStale(true);
      if (post.parentPostId || post.deletedAt) throw new NotFoundException('Post not found');
      // The card that was dragged must still show this post. Every save below
      // then checks the row is unchanged through its write.
      checkCardVersion(post, card);
      // Old clients send no version, including date-only moves. Never infer
      // approval from the current state of an assistant post.
      if (post.creationMethod === 'MCP' || (await this._calendar.pages(orgId, [post.integrationId])).size) {
        throw new ConflictException('Open this post in the Calendar editor to change its date or time.');
      }
      // Rescheduling a queued, failed or published post into the past would
      // publish it at once. A draft stays a draft.
      if (action === 'schedule' && post.state !== 'DRAFT' && isPast(date)) throw pastScheduleRefusal();
      // A drag that puts the post in the queue again (upstream restarts its
      // workflow) on a channel disabled or removed since would only fail when
      // due, so it is refused with the editor's words (QA R13-003). A draft
      // sends nothing and still moves. Upstream's getPostById includes the channel.
      if (post.state !== 'DRAFT' && (action === 'schedule' || post.state === 'QUEUE')) {
        assertChannelAvailable((post as { integration?: Parameters<typeof assertChannelAvailable>[0] }).integration);
      }
      if (post.state !== 'DRAFT' && (action === 'schedule' || post.state === 'QUEUE')) {
        await this._charged?.check(orgId, [{
          integrationId: post.integrationId, id: post.id, moved: true, texts: [post.content], date, every: post.intervalInDays,
        }]);
      }
      // Dragging a draft leaves it a draft. Only a failed or published
      // post gets a new schedule here.
      if (action !== 'schedule' || post.state === 'DRAFT' || post.state === 'QUEUE') {
        return this._calendar.save(orgId, post, write, undefined, undefined, undefined, undefined, undefined, !!card);
      }
      // Before the reservation and the write, as for a save.
      assertFailedMoveLater(post, date, action);
      let ticket: UsageTicket | undefined;
      try {
        // A failed post already used its place when it was first scheduled.
        ticket = post.state === 'ERROR'
          ? await this._plans.retry(orgId)
          : await this._plans.claim(orgId, 'postsScheduled');
        const result = await this._calendar.save(
          orgId, post, write, undefined, undefined, ticket?.standardReservation, ticket?.schedulerHold, ticket?.track, !!card
        );
        if (ticket?.period === null) await this._plans.confirm(orgId, ticket);
        return result;
      } catch (error) {
        if (ticket) await this._plans.giveBack(orgId, ticket);
        if (error instanceof HttpException && error.getStatus() === PLAN_LIMIT_STATUS) {
          throw new HttpException(
            { statusCode: PLAN_LIMIT_STATUS, message: error.message, planLimit: 'calendar-retry' },
            PLAN_LIMIT_STATUS
          );
        }
        throw error;
      }
    });
  }
}

// "Just update the post details" saves a queued channel as an update, which
// never restarts its workflow (PostsService.createPost): the post still goes
// out at the stored time. A new date would only move it in the calendar, so
// a queued root keeps the time it will really be posted at. That includes a
// root moved to another channel: the upsert keeps its id and state, and the
// same workflow then posts it to the new channel at the stored time.
type QueuedRoot = { state: string; parentPostId: string | null; deletedAt: Date | null; publishDate: Date };
export function keepQueuedDates(body: CreatePostDto, existing: Map<string, QueuedRoot>) {
  if (body.type !== 'update') return;
  for (const post of body.posts) {
    const root = existing.get(post.value[0]?.id);
    if (root?.state === 'QUEUE' && !root.deletedAt && !root.parentPostId) {
      post.date = root.publishDate.toISOString();
    }
  }
}
