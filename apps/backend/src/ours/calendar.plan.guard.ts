// OURS: the signed-in calendar. Expiry stops new posts, while owners can
// still edit or cancel posts already waiting to go out.
import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { SchedulerUnavailable } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler';
import { calendarAttempts } from '@gitroom/nestjs-libraries/ours/plans/calendar.attempt';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { PLAN_LIMIT_STATUS, PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';

@Injectable()
export class CalendarPlanGuard implements CanActivate {
  constructor(
    private _reflector: Reflector,
    private _planService: PlanService,
    private _postsService: PostsService,
    private _calendar: CalendarRepository
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Match Nest's routes, independent of URL casing, prefixes and trailing
    // slashes. The public API has its own controller and posting policy.
    if (
      context.getType() !== 'http' ||
      this._reflector.get(PATH_METADATA, context.getClass()) !== '/posts'
    ) {
      return true;
    }
    const request: Request & { org?: { id: string } } = context.switchToHttp().getRequest();
    const path = this._reflector.get(PATH_METADATA, context.getHandler());
    const save = request.method === 'POST' && path === '/' && request.body?.type !== 'draft';
    const move =
      request.method === 'PUT' && path === '/:id/date' && request.body?.action === 'schedule';
    if (!save && !move) {
      return true;
    }
    const orgId = request.org?.id;
    if (!orgId) {
      return false;
    }

    try {
      await this._planService.assertActive(orgId);
    } catch (error) {
      const outage = error instanceof SchedulerUnavailable;
      if (!outage && (!(error instanceof HttpException) || error.getStatus() !== PLAN_LIMIT_STATUS)) {
        throw error;
      }
      if (move) {
        // Dragging a draft keeps it a draft. Only a failed or published
        // post would be put back in the queue.
        const id = request.params?.id;
        if (typeof id !== 'string' || !id) {
          throw error;
        }
        const [post] = await this._postsService.getPostsRecursively(id, false, orgId, true);
        if (post && !post.parentPostId && (post.state === 'DRAFT' || post.state === 'QUEUE')) {
          return true;
        }
        if (outage) throw error;
        // Tell the calendar why the requested date was refused.
        throw new HttpException(
          { statusCode: PLAN_LIMIT_STATUS, message: error.message, planLimit: 'calendar-retry' },
          PLAN_LIMIT_STATUS
        );
      }
      // This runs before DTO validation. A claimed ID never grants access.
      // Only a matching, committed workspace/channel receipt can return 409.
      const posts = request.body?.posts;
      if (Array.isArray(posts) && posts.every(p => typeof p?.integration?.id === 'string' && p.integration.id)) {
        const attempts = [...calendarAttempts(posts).values()];
        if (attempts.length) await this._calendar.assertUnsaved(orgId, attempts);
      }
      if (await this.onlyEdits(orgId, request.body)) {
        return true;
      }
      if (outage) throw error;
      if (request.body?.type === 'schedule' && Array.isArray(request.body.posts) && request.body.posts.length > 1) {
        throw new HttpException(
          `${error.message} If you’re editing scheduled posts, untick drafts and failed posts first.`,
          PLAN_LIMIT_STATUS
        );
      }
      throw error;
    }
    return true;
  }

  private async onlyEdits(orgId: string, body: CreatePostDto) {
    if (
      (body?.type !== 'schedule' && body?.type !== 'update') ||
      !Array.isArray(body.posts) ||
      !body.posts.length
    ) {
      return false;
    }
    const seen = new Set<string>();
    for (const post of body.posts) {
      const id = post?.value?.[0]?.id;
      if (!Array.isArray(post?.value) || typeof id !== 'string' || !id || seen.has(id)) {
        return false;
      }
      seen.add(id);
      // Even an "update" upserts every part of a thread. New rows default
      // to QUEUE, and the editor supplies ids even for unsaved posts.
      const thread = await this._postsService.getPostsRecursively(id, false, orgId, true);
      const [root] = thread;
      if (!root || root.parentPostId || root.integrationId !== post.integration?.id) {
        return false;
      }
      // A recurring post can still run after its first publication. Keep
      // its existing interval or stop it, but do not start a new repeat.
      if (body.inter && body.inter !== root.intervalInDays) {
        return false;
      }
      // The editor sends "schedule" even when editing a queued post.
      // "update" preserves each existing row's state.
      const existing = new Set(
        thread.filter((p) => body.type === 'update' || p.state === 'QUEUE').map((p) => p.id)
      );
      if (!post.value.every((part) => existing.delete(part?.id))) {
        return false;
      }
    }
    return true;
  }
}
