// OURS: only the signed-in calendar calls this service. Weekly approvals
// already claim their own place before calling PostsService directly.
import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { CreatePostDto, Post } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { checkCalendarEdits, type CalendarSession } from './calendar.editor';
import { CalendarRepository, savedRootId } from './calendar.repository';
import { PLAN_LIMIT_STATUS, PlanService, UsageTicket } from './plan.service';

@Injectable()
export class CalendarService {
  constructor(
    private _posts: PostsService,
    private _calendar: CalendarRepository,
    private _plans: PlanService
  ) {}

  async createPost(orgId: string, body: CreatePostDto, session?: CalendarSession) {
    // The editor also assigns IDs to unsaved posts. Only a stored root
    // already queued on this channel is an edit of an existing schedule.
    const rootId = (post: Post) => post.value[0].id;
    const existing = await this._calendar.existing(
      orgId, body.posts.flatMap(post => post.value.map(part => part.id)).filter(Boolean),
      body.posts.map(post => post.group).filter(Boolean)
    );
    checkCalendarEdits(body.posts, existing, session);
    const pending = new Map<Post, UsageTicket>();
    try {
      // Reserve the entire request before starting any channel's workflow.
      for (const post of body.posts) {
        const root = existing.get(rootId(post));
        if (root?.deletedAt) throw new NotFoundException('Post not found');
        if (body.type === 'draft') continue;
        // An update preserves existing states, but inserts default to QUEUE.
        if (body.type === 'update' && root && root.state !== 'QUEUE') continue;
        if (root?.state === 'QUEUE' && !root.parentPostId && root.integrationId === post.integration.id) continue;
        try {
          pending.set(post, await this._plans.claim(orgId, 'postsScheduled'));
        } catch (error) {
          if (pending.size && error instanceof HttpException && error.getStatus() === PLAN_LIMIT_STATUS) {
            // The earlier reservations will go back, so "you've used all"
            // would be misleading once the owner sees the message.
            throw new HttpException(
              'You don’t have enough scheduled posts left for all these channels. Choose fewer channels or check Plan and usage.',
              PLAN_LIMIT_STATUS
            );
          }
          throw error;
        }
      }

      return await this._posts.createPost(orgId, body, 'WEB', false, async (post, write) => {
        const before = existing.get(rootId(post));
        const result = await this._calendar.save(orgId, before, write, before?.creationMethod === 'MCP' ? session : undefined);
        // The whole channel (root, replies, tags and sweep) committed. Later
        // failures, including another channel's, must not refund this one.
        const ticket = pending.get(post);
        if (ticket?.period === null && !savedRootId(result)) return result;
        pending.delete(post);
        if (ticket?.period === null) await this._plans.confirm(orgId, ticket);
        return result;
      });
    } finally {
      for (const ticket of pending.values()) await this._plans.giveBack(orgId, ticket);
    }
  }

  changeDate(orgId: string, id: string, date: string, action: 'schedule' | 'update') {
    if (action !== 'schedule') return this._posts.changeDate(orgId, id, date, action);

    return this._posts.changeDate(orgId, id, date, action, async (post, write) => {
      if (post.parentPostId || post.deletedAt) throw new NotFoundException('Post not found');
      // Dragging a draft leaves it a draft. Only a failed or published
      // post gets a new schedule here.
      if (post.state === 'DRAFT' || post.state === 'QUEUE') {
        return this._calendar.save(orgId, post, write);
      }
      let ticket: UsageTicket;
      try {
        ticket = await this._plans.claim(orgId, 'postsScheduled');
        const result = await this._calendar.save(orgId, post, write);
        if (ticket.period === null) await this._plans.confirm(orgId, ticket);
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
