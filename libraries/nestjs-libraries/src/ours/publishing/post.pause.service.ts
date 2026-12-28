// OURS (2026-12-27): an owner pauses their posts and starts them again. What a
// pause means for a post is in paused.posts.ts, which the sending code reads.
//
// Starting again never sends anything whose time has passed. Those posts wait
// for the owner: new times, back to drafts, or one by one in the calendar.
import { ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { groupBy } from 'lodash';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import type { PostPauseDto, WaitingPostsDto } from './dtos/post.pause.dto';
import { pauseHolding } from './paused.posts';
import { PostPauseRepository } from './post.pause.repository';

type Pauses = Awaited<ReturnType<PostPauseRepository['pauses']>>;
type Held = Awaited<ReturnType<PostPauseRepository['overdue']>>[number];

// Whether it is offered. A business with a pause, or with posts one left
// waiting, keeps its screens when this is off, so it can always start again.
const pausePostsOn = () => (process.env.OURS_PAUSE_POSTS || '').trim().toLowerCase() === 'true';

// Posts settled by one request. The screen asks again while some are left.
const AT_ONCE = 20;
const LISTED = 50;

@Injectable()
export class PostPauseService {
  constructor(
    private _pauses: PostPauseRepository,
    private _posts: PostsService,
    private _calendar: CalendarService
  ) {}

  async overview(orgId: string, canManage: boolean) {
    const pauses = await this._pauses.pauses(orgId);
    const open = pauses.filter(({ endedAt }) => !endedAt);
    const { waiting, stillPaused } = await this.held(orgId, pauses);
    const offered = pausePostsOn();
    if (!offered && !open.length && !waiting.length) return { on: false as const };
    return {
      on: true as const,
      organizationId: orgId,
      offered,
      canManage,
      all: open.some(({ channelId }) => !channelId),
      channels: [...new Set(open.flatMap(({ channelId }) => channelId ?? []))],
      // their time passed, and their pause is still on
      passed: stillPaused.length,
      // the pause is over: the owner chooses
      waiting: waiting.length,
      posts: waiting.slice(0, LISTED).map(({ id, integrationId, publishDate, content }) => ({
        id, channelId: integrationId, publishDate, content,
      })),
      ids: [...waiting, ...stillPaused].map(({ id }) => id),
    };
  }

  async pause(orgId: string, canManage: boolean, body: PostPauseDto) {
    this.assertMayManage(orgId, canManage, body.organizationId);
    if (!pausePostsOn()) throw new NotFoundException();
    const channelId = body.channelId || null;
    if (channelId && !await this._pauses.hasChannel(orgId, channelId)) throw new NotFoundException('Channel not found');
    const pauses = await this._pauses.pauses(orgId);
    if (!pauses.some((pause) => !pause.endedAt && pause.channelId === channelId)) await this._pauses.start(orgId, channelId);
    return this.overview(orgId, canManage);
  }

  // Starting everything again leaves a channel paused on its own as it is.
  async start(orgId: string, canManage: boolean, body: PostPauseDto) {
    this.assertMayManage(orgId, canManage, body.organizationId);
    await this._pauses.end(orgId, body.channelId || null);
    return this.overview(orgId, canManage);
  }

  // The next few posts. `skipped`: only the editor may change those (an
  // assistant wrote them, a Page needs its own approval), or their channel is off.
  async settle(orgId: string, canManage: boolean, body: WaitingPostsDto) {
    this.assertMayManage(orgId, canManage, body.organizationId);
    const { waiting } = await this.held(orgId, await this._pauses.pauses(orgId));
    // One post for several channels is saved once for each, and stays together.
    const together = Object.values(groupBy(waiting, (post) => `${post.batchId || post.group} ${+post.publishDate}`));
    let done = 0;
    const skipped = new Set<string>();
    for (const posts of together) {
      if (done >= AT_ONCE) break;
      let date: string | undefined;
      for (const post of posts) {
        // The owner, or someone else in the business, may have just changed it.
        if (!await this.stillWaiting(orgId, post)) continue;
        try {
          if (body.choice === 'draft') await this._posts.changePostStatus(orgId, post.id, 'draft');
          else {
            date ??= await this._posts.findFreeDateTime(orgId, post.integrationId);
            await this._calendar.changeDate(orgId, post.id, date, 'schedule');
          }
          done++;
        } catch (err) {
          // refused for this post, which stays as it is; anything else is ours
          if (!(err instanceof HttpException)) throw err;
          skipped.add(post.id);
        }
      }
    }
    return { ...await this.overview(orgId, canManage), done, skipped: [...skipped] };
  }

  private async held(orgId: string, pauses: Pauses, id?: string) {
    if (!pauses.length) return { waiting: [] as Held[], stillPaused: [] as Held[] };
    const since = new Date(Math.min(...pauses.map(({ startedAt }) => +startedAt)));
    const held = (await this._pauses.overdue(orgId, since, id))
      .flatMap((post) => ({ post, pause: pauseHolding(post, pauses) })).filter(({ pause }) => pause);
    return {
      waiting: held.filter(({ pause }) => pause!.endedAt).map(({ post }) => post),
      stillPaused: held.filter(({ pause }) => !pause!.endedAt).map(({ post }) => post),
    };
  }

  private async stillWaiting(orgId: string, { id }: Held) {
    return (await this.held(orgId, await this._pauses.pauses(orgId), id)).waiting.length > 0;
  }

  private assertMayManage(orgId: string, canManage: boolean, shown: string) {
    if (shown !== orgId) throw new ConflictException('You’ve switched to another business. Refresh this page and try again.');
    if (!canManage) throw new ForbiddenException('Only the owner or an admin can pause posts or start them again.');
  }
}
