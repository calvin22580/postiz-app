// OURS: "How your posts did": every post that went out and every channel, on
// every plan. The numbers come from upstream's own post analytics
// (PostsService.checkPostAnalytics, the call its Statistics window makes), so
// every platform that reports them works without changes here, and are stored
// so the page opens at once. A number we don't have is null, never 0. Off
// unless OURS_POST_RESULTS=true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { calendarText } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import type { PostResultsDto } from '@gitroom/nestjs-libraries/ours/post-results/dtos/post.results.dto';
import {
  COMPARABLE_FROM,
  Metric,
  METRICS,
  NOTHING_KNOWN,
  Numbers,
  POSTS_SHOWN,
  postResultsOn,
  rank,
  readNumbers,
  Sort,
  totalOf,
} from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';
import { PostResultsRepository, StoredResult } from '@gitroom/nestjs-libraries/ours/post-results/post.results.repository';

dayjs.extend(utc);
dayjs.extend(timezone);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// the same as PerformanceService asks for, so both share upstream's cache
const ANALYTICS_DAYS = 30;
// Ask again soon while nothing is reported and less often once it is. A post
// is asked about once more after it settles, and then left alone.
const RECHECK_EMPTY_MS = HOUR;
const RECHECK_MEASURED_MS = 6 * HOUR;
const RECHECK_OLD_EMPTY_MS = 3 * DAY;
const SETTLED_AFTER_MS = 30 * DAY;
// platform calls in one round, how long a round starts new ones, and how soon
// the next round may start, to stay well inside the platforms' limits (posting
// uses the same ones)
const MAX_CHECKS = 30;
const ROUND_LIMIT_MS = 45 * 1000;
const ROUND_GAP_MS = 60 * 1000;
const ROUND_STALE_MS = 2 * ROUND_GAP_MS;
const CHECK_TIMEOUT_MS = 20 * 1000;
const CHANNELS_AT_ONCE = 4;
// a channel that answers nothing this often in a row waits for another round
const EMPTY_IN_A_ROW = 3;
// upstream keeps a post's answer this long, whichever time it went out
const ANSWER_KEPT_MS = HOUR;
// how soon the page asks again while a round runs
const LOOK_AGAIN_SECONDS = 5;
const TEXT_MAX = 200;

type Post = Awaited<ReturnType<PostResultsRepository['posts']>>[number] & { at: Date };
type Channel = Awaited<ReturnType<PostResultsRepository['channels']>>[number];

const isVideo = (path: string) => /\.(mp4|mov|webm)(\?|$)/i.test(path);
// signed in and switched on, so the platform can be asked
const works = (channel: Channel) => !channel.disabled && !channel.refreshNeeded;

// upstream's marker for a post the platform never named: nobody can be asked
const askable = (post: Post) => !!post.releaseId && post.releaseId !== 'missing';

// a repeating post that just went out again would get the numbers of the time
// before from upstream's cache
const tooSoon = (post: Post, now: Date) => !!post.intervalInDays && now.getTime() - post.at.getTime() < ANSWER_KEPT_MS;

const shorten = (text: string) => {
  // by characters, so an emoji is never cut in half
  const all = Array.from(text.replace(/\s+/g, ' ').trim());
  return all.length > TEXT_MAX ? `${all.slice(0, TEXT_MAX - 1).join('').trimEnd()}…` : all.join('');
};

// a still picture with a full address, or null
const pictureOf = (image: string | null) => {
  try {
    const media: { path?: string; thumbnail?: string } | undefined = JSON.parse(image || '[]')?.[0];
    return [media?.thumbnail, media?.path].find((path) => !!path && /^https?:\/\//.test(path) && !isVideo(path)) || null;
  } catch {
    return null;
  }
};

@Injectable()
export class PostResultsService {
  private _logger = new Logger(PostResultsService.name);

  // One round of checks per organisation at a time, shared by every visit.
  // Kept in this process: the backend runs as one process.
  private _rounds = new Map<string, { startedAt: number; running: boolean }>();

  // Platform calls given up on but not yet ended, by channel: that channel is
  // left alone until they end.
  private _waiting = new Map<string, number>();

  constructor(
    private _postResultsRepository: PostResultsRepository,
    private _postsService: PostsService,
    private _integrationManager: IntegrationManager
  ) {}

  // The menu asks this on every page, so it reads nothing.
  status() {
    return { on: postResultsOn() };
  }

  async overview(orgId: string, { days = 30, sort = 'best', channel: asked, limit = POSTS_SHOWN, offset = 0 }: PostResultsDto, now = new Date(), ownTimezone?: string | null) {
    if (!postResultsOn()) {
      throw new HttpException('Not found', 404);
    }
    // the days the reader's calendar shows, so a late post has the same date on both
    const tz = ownTimezone || captionTimezone();
    // whole days, today included
    const startOf = (daysAgo: number) => dayjs.tz(dayjs(now).tz(tz).subtract(daysAgo, 'day').format('YYYY-MM-DD'), tz).toDate();
    const from = startOf(days - 1);
    const earlier = startOf(2 * days - 1);

    const [channels, rows] = await Promise.all([
      this._postResultsRepository.channels(orgId),
      this._postResultsRepository.posts(orgId, earlier, now),
    ]);
    const all: Post[] = rows.map((row) => ({ ...row, at: row.publishedAt ?? row.publishDate }));
    const results = new Map((await this._postResultsRepository.results(orgId, all.map((p) => p.id))).map((r) => [r.postId, r]));

    // Made-up Sandbox numbers never sit beside real ones: they show only
    // while no real channel is connected, and the whole answer says so.
    const isTest = (channelId: string) => channels.find((c) => c.id === channelId)?.providerIdentifier === SANDBOX_IDENTIFIER;
    const simulated = all.length > 0 && channels.every((c) => isTest(c.id));
    const shownChannels = channels.filter((c) => isTest(c.id) === simulated);
    const channel = shownChannels.find((c) => c.id === asked)?.id ?? null;
    const reasons = new Map(shownChannels.map((c) => [c.id, this.noNumbers(c)]));
    const known = all.filter((p) => reasons.has(p.integrationId));

    const canAsk = new Set(shownChannels.filter((c) => !reasons.get(c.id) && works(c)).map((c) => c.id));
    const checking = this.check(orgId, known.filter((p) => canAsk.has(p.integrationId)), results, from, now);

    const numbersOf = (post: Post): Numbers => {
      const result = results.get(post.id);
      return result && result.releaseId === post.releaseId ? result : NOTHING_KNOWN;
    };
    // a post that also went out in the period before: only its last time is
    // kept, so that period can't be compared with
    const repeated = (posts: Post[]) =>
      posts.some((p) => {
        if (!p.intervalInDays || p.at < from) return false;
        const first = Math.max(earlier.getTime(), p.publishDate.getTime());
        let time = p.at.getTime();
        while (time >= from.getTime()) time -= p.intervalInDays * DAY;
        return time >= first;
      });
    const totals = (posts: Post[]) => {
      // posts that can have numbers at all
      const counted = posts.filter((p) => !reasons.get(p.integrationId));
      const current = counted.filter((p) => p.at >= from);
      const previous = counted.filter((p) => p.at < from);
      const comparable = (metric: Metric) => {
        const has = (p: Post) => numbersOf(p)[metric] !== null;
        const giving = new Set(counted.filter(has).map((p) => p.integrationId));
        return (
          !repeated(posts) &&
          [...giving].every((id) =>
            [current, previous].every((period) => {
              // a post of the last day may have no numbers yet, and little to add
              const expected = period.filter((p) => p.integrationId === id && (has(p) || now.getTime() - p.at.getTime() >= DAY));
              return expected.filter(has).length >= expected.length * COMPARABLE_FROM;
            })
          )
        );
      };
      const viewsFrom = new Set(
        counted.filter((p) => numbersOf(p).views !== null).map((p) => shownChannels.find((c) => c.id === p.integrationId)!.providerIdentifier)
      );
      return Object.fromEntries(
        METRICS.map((metric) => [
          metric,
          // each platform counts views its own way, so they are never added up
          // across platforms
          metric === 'views' && viewsFrom.size > 1 ? null : totalOf(metric, current.map(numbersOf), previous.map(numbersOf), comparable(metric)),
        ])
      );
    };

    const picked = known.filter((p) => !channel || p.integrationId === channel);
    const list = this.sorted(picked.filter((p) => p.at >= from), numbersOf, sort);
    const shown = list.slice(offset, offset + limit);
    const contents = new Map(
      (shown.length ? await this._postResultsRepository.contents(orgId, shown.map((p) => p.id)) : []).map((c) => [c.id, c])
    );

    return {
      organizationId: orgId,
      timezone: tz,
      days,
      from: from.toISOString(),
      to: now.toISOString(),
      sort,
      channel,
      // every post here is a Sandbox post: nobody saw it, its numbers are made up
      simulated,
      channels: shownChannels.map((c) => {
        const posts = known.filter((p) => p.integrationId === c.id);
        return {
          id: c.id,
          name: c.customName || c.name,
          picture: c.picture && /^https?:\/\//.test(c.picture) ? c.picture : null,
          identifier: c.providerIdentifier,
          platform: this.platformName(c),
          posts: posts.filter((p) => p.at >= from).length,
          // why there are no numbers, in a sentence; null when there can be
          noNumbers: reasons.get(c.id) ?? null,
          // signed out: what we have stays, and nothing new comes in
          reconnect: !reasons.get(c.id) && c.refreshNeeded,
          totals: reasons.get(c.id) ? null : totals(posts),
        };
      }),
      posts: {
        value: list.length,
        before: picked.filter((p) => p.at < from).length,
        // a repeating post went out then too, so there is no comparison
        repeated: repeated(picked),
        // posts on channels that can report numbers
        counted: list.filter((p) => !reasons.get(p.integrationId)).length,
      },
      totals: totals(picked),
      list: shown.map((p) => ({
        id: p.id,
        group: p.group,
        channelId: p.integrationId,
        at: p.at.toISOString(),
        text: shorten(calendarText(contents.get(p.id)?.content)),
        picture: pictureOf(contents.get(p.id)?.image ?? null),
        url: /^https?:\/\//.test(p.releaseURL || '') ? p.releaseURL : null,
        // its numbers are for the last time it went out
        repeats: !!p.intervalInDays,
        ...(({ views, likes, comments, shares, clicks }) => ({ views, likes, comments, shares, clicks }))(numbersOf(p)),
      })),
      more: Math.max(0, list.length - offset - shown.length),
      checking,
    };
  }

  // "Instagram", not "Instagram (Facebook Business)": how it was connected
  // doesn't matter here
  private platformName(channel: Channel) {
    const name = this._integrationManager.getSocialIntegration(channel.providerIdentifier)?.name;
    return name?.replace(/\s*\([^)]*\)$/, '') || 'This channel';
  }

  // Why a channel's posts have no numbers, in words for the owner.
  private noNumbers(channel: Channel): string | undefined {
    const provider = this._integrationManager.getSocialIntegration(channel.providerIdentifier);
    if (!provider?.postAnalytics) {
      return `${this.platformName(channel)} doesn’t give us numbers for posts.`;
    }
    return provider.noPostNumbers?.();
  }

  private sorted(posts: Post[], numbersOf: (post: Post) => Numbers, sort: Sort) {
    const newest = (a: Post, b: Post) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? -1 : 1);
    if (sort === 'newest') return [...posts].sort(newest);
    const ranked = new Map(posts.map((p) => [p.id, rank(numbersOf(p), sort) ?? -1]));
    return [...posts].sort((a, b) => ranked.get(b.id)! - ranked.get(a.id)! || newest(a, b));
  }

  // Asks the platforms about posts whose numbers are missing or old, in the
  // background: the page shows what is stored and looks again. Says how many
  // posts were never asked about, and when to look again.
  private check(orgId: string, posts: Post[], results: Map<string, StoredResult>, from: Date, now: Date) {
    const resultOf = (p: Post) => {
      const result = results.get(p.id);
      return result?.releaseId === p.releaseId ? result : undefined;
    };
    const asked = posts.filter((p) => askable(p) && !tooSoon(p, now));
    const due = asked
      .filter((p) => {
        // a channel that isn't answering must not take the others' places
        if (this._waiting.has(p.integrationId)) return false;
        const result = resultOf(p);
        if (!result) return true;
        const age = now.getTime() - result.checkedAt.getTime();
        const settledAt = p.at.getTime() + SETTLED_AFTER_MS;
        if (result.checkedAt.getTime() >= settledAt) return !result.measuredAt && age >= RECHECK_OLD_EMPTY_MS;
        return age >= (result.measuredAt ? RECHECK_MEASURED_MS : RECHECK_EMPTY_MS);
      })
      .sort(
        (a, b) =>
          // never asked first, this period's before the earlier one's, the
          // newest first; then the longest since asked
          Number(!!resultOf(a)) - Number(!!resultOf(b)) ||
          Number(b.at >= from) - Number(a.at >= from) ||
          (resultOf(a)?.checkedAt.getTime() ?? 0) - (resultOf(b)?.checkedAt.getTime() ?? 0) ||
          b.at.getTime() - a.at.getTime()
      );
    // the channels take turns, so a busy one can't keep the others waiting
    const taken = new Map<string, number>();
    const turns = due.map((post) => {
      const turn = taken.get(post.integrationId) || 0;
      taken.set(post.integrationId, turn + 1);
      return { post, turn };
    });
    const next = turns.sort((a, b) => a.turn - b.turn).slice(0, MAX_CHECKS).map(({ post }) => post);
    const left = asked.filter((p) => !resultOf(p)).length;
    let round = this._rounds.get(orgId);
    const age = round ? now.getTime() - round.startedAt : Infinity;
    if (due.length && (round?.running ? age >= ROUND_STALE_MS : age >= ROUND_GAP_MS)) {
      const started = { startedAt: now.getTime(), running: true };
      this._rounds.set(orgId, started);
      round = started;
      this.collect(orgId, next)
        .catch((e) => {
          this._logger.error(`Could not check post numbers for org=${orgId}: ${(e as Error)?.message}`);
        })
        .finally(() => {
          started.running = false;
        });
    }
    if (round?.running) return { left, again: LOOK_AGAIN_SECONDS };
    // the rest waits for the next round, or for a channel that isn't answering
    const wait = round && round.startedAt + ROUND_GAP_MS - now.getTime();
    return { left, again: left && wait ? Math.max(LOOK_AGAIN_SECONDS, Math.ceil((wait > 0 ? wait : ROUND_GAP_MS) / 1000)) : null };
  }

  // A few channels at once, and each channel's posts one after another: a
  // token refresh made by the first is then reused by the next ones.
  private async collect(orgId: string, posts: Post[]) {
    const startedAt = Date.now();
    const channels = [...new Set(posts.map((p) => p.integrationId))];
    const next = async (): Promise<void> => {
      const channelId = channels.shift();
      if (!channelId) return;
      let empty = 0;
      for (const post of posts.filter((p) => p.integrationId === channelId)) {
        if (Date.now() - startedAt >= ROUND_LIMIT_MS) break;
        const answer = await this.ask(orgId, post);
        // upstream's providers answer nothing when the platform refuses, so a
        // few in a row can mean "too many requests"
        empty = answer === 'empty' ? empty + 1 : 0;
        if (answer === 'stop' || empty >= EMPTY_IN_A_ROW) break;
      }
      return next();
    };
    await Promise.all(Array.from({ length: CHANNELS_AT_ONCE }, next));
  }

  // One post. 'stop' when the rest of its channel should wait for another
  // round. Never throws.
  private async ask(orgId: string, post: Post): Promise<'measured' | 'empty' | 'stop'> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const asked = this._postsService.checkPostAnalytics(orgId, post.id, ANALYTICS_DAYS);
      // a late failure is logged below as no answer
      asked.catch(() => undefined);
      const data = await Promise.race([
        asked,
        new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), CHECK_TIMEOUT_MS))),
      ]);
      if (data === 'timeout') {
        const channelId = post.integrationId;
        this._waiting.set(channelId, (this._waiting.get(channelId) || 0) + 1);
        asked
          .catch(() => undefined)
          .finally(() => {
            const left = (this._waiting.get(channelId) || 1) - 1;
            if (left) this._waiting.set(channelId, left);
            else this._waiting.delete(channelId);
          });
        this._logger.warn(`No answer about numbers for post=${post.id} org=${orgId} after ${CHECK_TIMEOUT_MS / 1000}s`);
        await this._postResultsRepository.save(orgId, post.id, post.releaseId!, null);
        return 'stop';
      }
      const numbers = Array.isArray(data) ? readNumbers(data) : null;
      await this._postResultsRepository.save(orgId, post.id, post.releaseId!, numbers);
      // nothing can also mean the channel was signed out a moment ago
      if (numbers) return 'measured';
      return (await this._postResultsRepository.channelWorks(orgId, post.integrationId)) ? 'empty' : 'stop';
    } catch (e) {
      this._logger.warn(`Could not read numbers for post=${post.id} org=${orgId}: ${(e as Error)?.message}`);
      return 'stop';
    } finally {
      clearTimeout(timer);
    }
  }
}
