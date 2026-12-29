// OURS: Milestone 8, learning from post performance. Results come from
// upstream's own post analytics (PostsService.checkPostAnalytics, the same
// call upstream's statistics window makes), so every platform that reports
// post analytics works without changes here. The Sandbox channel reports
// simulated results, which are labelled everywhere and never mixed with real
// ones.
import { Injectable, Logger } from '@nestjs/common';
import { State } from '@prisma/client';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { CAMPAIGN_FIELD } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import { isSandboxEnabled, SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import { PerformanceRepository } from '@gitroom/nestjs-libraries/ours/performance/performance.repository';
import {
  kindLabel,
  MeasuredPost,
  MIN_GROUP_POSTS,
  MIN_MEASURED_POSTS,
  postKind,
  preferencesFrom,
  readMetrics,
  summarise,
  WriterPreferences,
} from '@gitroom/nestjs-libraries/ours/performance/performance.insights';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// posts older than this are left out of the summary
const LOOK_BACK_MS = 90 * DAY;
// how far back upstream's analytics are asked for, in days
const ANALYTICS_DAYS = 30;
// ask again: soon while nothing is reported, less often once it is, and stop
// once a post's numbers have settled
const RECHECK_EMPTY_MS = HOUR;
const RECHECK_MEASURED_MS = 6 * HOUR;
export const SETTLED_AFTER_MS = 30 * DAY;
// platform calls per visit to the results screen; the rest wait for the next
const MAX_CHECKS_PER_VISIT = 10;
// how long the results screen waits for fresh numbers before showing what it
// has; the checks still running finish in the background for the next visit
const OVERVIEW_WAIT_MS = 4000;
// a platform that hasn't answered after this is asked again on a later
// visit (its late answer is ignored), and the round moves on to other
// platforms; a round starts no new check after ROUND_LIMIT_MS, so it ends
// within about 90 seconds, and one still running after ROUND_STALE_MS no
// longer blocks a new one
const CHECK_TIMEOUT_MS = 30 * 1000;
const ROUND_LIMIT_MS = 60 * 1000;
const ROUND_STALE_MS = 2 * ROUND_LIMIT_MS;

type ApprovedPost = Awaited<ReturnType<PerformanceRepository['approvedPosts']>>[number];

// What became of an approved caption's calendar post.
export interface CalendarPost {
  publishDate: Date;
  state: State;
  deleted: boolean;
  sandbox: boolean;
  // its wording now, as plain text with its line breaks
  text: string;
}

// The calendar editor stores HTML paragraphs; the screens show plain text.
// Upstream's helper breaks lines only after paragraphs, so every other
// closing block followed by another block gets a line break too (as
// calendar.card.text.ts does).
export const calendarText = (content: string | null | undefined) =>
  stripHtmlValidation('normal', (content || '').replace(/<\/(?:li|h[1-6]|div|blockquote)>(?=\s*<(?!\/))/gi, '$&\n'), false, true);

@Injectable()
export class PerformanceService {
  private _logger = new Logger(PerformanceService.name);

  // One round of checks per organisation at a time, shared by every visit.
  // Kept in this process: the backend runs as one process.
  private _collecting = new Map<string, { run: Promise<void>; startedAt: number }>();
  // Platform calls given up on but not yet ended, by organisation and
  // platform: that platform is left alone until they end.
  private _waiting = new Map<string, number>();

  constructor(
    private _performanceRepository: PerformanceRepository,
    private _postsService: PostsService
  ) {}

  // The results screen: fetch what is due, for up to a few seconds, then
  // summarise.
  async overview(orgId: string, waitMs = OVERVIEW_WAIT_MS) {
    await this.refresh(orgId, waitMs);
    return this.summary(orgId);
  }

  // Asks the platforms for what is due, and waits for up to a few seconds.
  // Never throws.
  async refresh(orgId: string, waitMs = OVERVIEW_WAIT_MS) {
    let round = this._collecting.get(orgId);
    if (!round || Date.now() - round.startedAt >= ROUND_STALE_MS) {
      const started = { startedAt: Date.now() } as { run: Promise<void>; startedAt: number };
      started.run = this.collect(orgId)
        .catch((e) => {
          this._logger.error(`Could not check post results for org=${orgId}: ${(e as Error)?.message}`);
        })
        .finally(() => {
          if (this._collecting.get(orgId) === started) {
            this._collecting.delete(orgId);
          }
        });
      this._collecting.set(orgId, started);
      round = started;
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([round.run, new Promise((resolve) => (timer = setTimeout(resolve, waitMs)))]);
    } finally {
      clearTimeout(timer);
    }
  }

  // What platforms have really reported for these calendar posts ("What this
  // brought you"), by post id. Only posts the owner approved from ours are
  // ever asked about, so any other post isn't in the answer at all. Simulated
  // results never are: one without real results has nulls.
  async reported(orgId: string, postIds: string[]) {
    const approved = postIds.length ? await this._performanceRepository.approvedAmong(orgId, postIds) : [];
    const results = new Map(
      (approved.length ? await this._performanceRepository.results(orgId, approved.map((p) => p.id)) : [])
        .filter((r) => !r.simulated)
        .map((r) => [r.draftId, r])
    );
    return new Map(
      approved.map((p) => {
        const r = results.get(p.id);
        return [p.postId!, { reach: r?.reach ?? null, interactions: r?.interactions ?? null }] as const;
      })
    );
  }

  // What the caption writer may lean on for the next week, or null. Simulated
  // results only count while the Sandbox is switched on, and real results
  // always win over simulated ones. Never throws: captions are written
  // without preferences if results can't be read.
  async writerPreferences(orgId: string): Promise<WriterPreferences | null> {
    try {
      const { preferences } = await this.summary(orgId);
      return preferences?.applied ? preferences : null;
    } catch (e) {
      this._logger.error(`Could not read post results for org=${orgId}: ${(e as Error)?.message}`);
      return null;
    }
  }

  // Approved captions' calendar posts by post id, as they are now. Never
  // throws: a screen falls back to the planned times if they can't be read.
  async calendarPosts(orgId: string, postIds: string[]): Promise<Map<string, CalendarPost>> {
    if (!postIds.length) {
      return new Map();
    }
    try {
      const rows = await this._performanceRepository.calendarPosts(orgId, postIds);
      return new Map(
        rows.map((p) => [
          p.id,
          {
            publishDate: p.publishDate,
            state: p.state,
            deleted: !!p.deletedAt,
            sandbox: p.integration?.providerIdentifier === SANDBOX_IDENTIFIER,
            text: calendarText(p.content),
          },
        ])
      );
    } catch (e) {
      this._logger.error(`Could not read calendar posts for org=${orgId}: ${(e as Error)?.message}`);
      return new Map();
    }
  }

  // When an approved post goes (or went) out: its calendar time, which the
  // owner may have changed since approving, or the planned time.
  private postedAt(p: ApprovedPost, calendar: Map<string, CalendarPost>) {
    return (p.postId && calendar.get(p.postId)?.publishDate) || p.scheduledFor;
  }

  async collect(orgId: string, now = Date.now()) {
    const started = Date.now();
    const posts = await this._performanceRepository.approvedPosts(orgId, new Date(now - LOOK_BACK_MS));
    if (!posts.length) {
      return;
    }
    const results = new Map(
      (await this._performanceRepository.results(orgId, posts.map((p) => p.id))).map((r) => [r.draftId, r])
    );
    const calendar = await this.calendarPosts(orgId, posts.flatMap((p) => (p.postId ? [p.postId] : [])));
    // A post's time comes from the calendar (the owner can move it there); a
    // post still planned for later is asked about too, after the ones whose
    // time has come.
    const isPast = (p: ApprovedPost) => this.postedAt(p, calendar).getTime() <= now;
    const due = posts
      .filter((p) => {
        // deleted, back in drafts or failed in the calendar: nothing to measure
        const c = p.postId ? calendar.get(p.postId) : undefined;
        if (c && (c.deleted || c.state === 'DRAFT' || c.state === 'ERROR')) return false;
        // numbers settle (or a post never reports anything): stop asking
        if (now - this.postedAt(p, calendar).getTime() >= SETTLED_AFTER_MS) return false;
        const r = results.get(p.id);
        if (!r) return true;
        const age = now - r.checkedAt.getTime();
        return age >= (r.measuredAt ? RECHECK_MEASURED_MS : RECHECK_EMPTY_MS);
      })
      // due ones first, then never asked, then the longest since asked
      .sort(
        (a, b) =>
          Number(isPast(b)) - Number(isPast(a)) ||
          (results.get(a.id)?.checkedAt.getTime() ?? 0) - (results.get(b.id)?.checkedAt.getTime() ?? 0)
      )
      .slice(0, MAX_CHECKS_PER_VISIT);

    // one at a time, to stay well inside platform rate limits (some channels
    // share one account's limits); what is left after the round's time is
    // up waits for the next visit
    const notAnswering = new Set<string>();
    for (const post of due) {
      if (Date.now() - started >= ROUND_LIMIT_MS) {
        break;
      }
      if (notAnswering.has(post.platform) || this._waiting.has(`${orgId}:${post.platform}`)) {
        continue;
      }
      if ((await this.check(orgId, post)) === 'timeout') {
        notAnswering.add(post.platform);
      }
    }
  }

  // Asks a platform about one post. Never throws.
  private async check(orgId: string, post: ApprovedPost): Promise<'timeout' | void> {
    const postId = post.postId!;
    let timer: NodeJS.Timeout | undefined;
    try {
      const asked = this._postsService.checkPostAnalytics(orgId, postId, ANALYTICS_DAYS);
      // a late failure is already logged below as a timeout
      asked.catch(() => undefined);
      const data = await Promise.race([
        asked,
        new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), CHECK_TIMEOUT_MS))),
      ]);
      if (data === 'timeout') {
        this._logger.warn(`No answer about results for post=${postId} org=${orgId} after ${CHECK_TIMEOUT_MS / 1000}s`);
        const key = `${orgId}:${post.platform}`;
        this._waiting.set(key, (this._waiting.get(key) || 0) + 1);
        asked
          .catch(() => undefined)
          .finally(() => {
            const left = (this._waiting.get(key) || 1) - 1;
            if (left) this._waiting.set(key, left);
            else this._waiting.delete(key);
          });
        try {
          await this._performanceRepository.markChecked(orgId, post.id, postId);
        } catch {
          // checked again on a later visit
        }
        return 'timeout';
      }
      const metrics = Array.isArray(data) ? readMetrics(data) : null;
      if (!metrics) {
        // not published yet, deleted, or nothing reported so far
        await this._performanceRepository.markChecked(orgId, post.id, postId);
        return;
      }
      await this._performanceRepository.saveResult(orgId, post.id, postId, metrics);
    } catch (e) {
      this._logger.warn(`Could not read results for post=${postId} org=${orgId}: ${(e as Error)?.message}`);
      try {
        await this._performanceRepository.markChecked(orgId, post.id, postId);
      } catch {
        // checked again on the next visit
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async summary(orgId: string, now = Date.now()) {
    const tz = captionTimezone();
    const posts = await this._performanceRepository.approvedPosts(orgId, new Date(now - LOOK_BACK_MS));
    const results = new Map(
      (posts.length ? await this._performanceRepository.results(orgId, posts.map((p) => p.id)) : []).map((r) => [
        r.draftId,
        r,
      ])
    );
    const calendar = await this.calendarPosts(orgId, posts.flatMap((p) => (p.postId ? [p.postId] : [])));
    const measured: MeasuredPost[] = posts.flatMap((p) => {
      const r = results.get(p.id);
      if (!r || r.interactions === null) return [];
      return [
        {
          draftId: p.id,
          platform: p.platform,
          // the day it really went out, which the owner may have moved
          scheduledFor: this.postedAt(p, calendar),
          theme: p.theme,
          facts: (p.facts || []) as { field?: string }[],
          graphicLayout: p.graphicLayout,
          hadGraphic: !!p.graphicPath,
          hadPhoto: !!p.graphicPath && !!p.photoId,
          reach: r.reach,
          interactions: r.interactions,
          simulated: r.simulated,
        },
      ];
    });

    // Real results only, as soon as there are any. Simulated results are only
    // used while nothing real exists, and are labelled as such.
    const real = measured.filter((p) => !p.simulated);
    const simulated = real.length === 0 && measured.length > 0;
    const used = real.length ? real : measured;
    const insights = summarise(used, tz);
    // a campaign's posts are listed, but an offer doing well says nothing about
    // which weekly ideas people like
    const weekly = used.filter((p) => !p.facts.some((f) => f.field === CAMPAIGN_FIELD));
    const preferences = preferencesFrom(
      weekly.length === used.length ? insights : summarise(weekly, tz), simulated, weekly.length
    );

    return {
      source: used.length ? (simulated ? 'simulated' : 'real') : null,
      timezone: tz,
      approvedPosts: posts.length,
      // approved posts on a Sandbox channel, whose results will be simulated
      sandboxPosts: posts.filter((p) => p.postId && calendar.get(p.postId)?.sandbox).length,
      measuredPosts: used.length,
      // simulated results left out because real ones exist
      simulatedLeftOut: real.length ? measured.length - real.length : 0,
      minPosts: MIN_MEASURED_POSTS,
      minGroupPosts: MIN_GROUP_POSTS,
      enough: insights.enough,
      dimensions: insights.dimensions,
      platforms: insights.platforms,
      preferences: preferences
        ? { ...preferences, applied: !preferences.simulated || isSandboxEnabled() }
        : null,
      recent: used.slice(0, 10).map((p) => ({
        draftId: p.draftId,
        scheduledFor: p.scheduledFor,
        platform: p.platform,
        theme: p.theme,
        kind: kindLabel(postKind(p.facts)),
        reach: p.reach,
        interactions: p.interactions,
        simulated: p.simulated,
      })),
    };
  }
}
