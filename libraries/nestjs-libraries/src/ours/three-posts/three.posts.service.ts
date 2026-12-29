// OURS (2026-12-27): three posts for a visitor's business, free and before
// they sign up. It reads a few pages of their website, writes three Facebook
// posts from what it says and keeps only the ones it can back up. Or, while
// the app turns photos into posts, it writes about one to three photos of their
// work. Both use the app's own readers, writers and checks. Nothing is posted
// anywhere, and a visitor's photos are never stored.
// How it works, what it can cost and how to switch it on: ours/docs/three-posts.md.
import {
  BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException,
  OnApplicationBootstrap, OnModuleDestroy, ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import dayjs from 'dayjs';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import {
  CAPTION_PLATFORMS, CaptionFact, captionTimezone, factsFromProfile, hasEnoughToWrite, longDate, nextWeekStart, toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { AnthropicCaptionChecker } from '@gitroom/nestjs-libraries/ours/captions/checkers/anthropic.caption.checker';
import { applyChecks, CaptionCheckResult, captionKey, captionsToCheck } from '@gitroom/nestjs-libraries/ours/captions/checkers/caption.checker';
import { DemoCaptionChecker } from '@gitroom/nestjs-libraries/ours/captions/checkers/demo.caption.checker';
import { AnthropicCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/anthropic.caption.writer';
import { RawCaptionPlan } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';
import { crawlerAllowsPrivate, normaliseWebsiteUrl, UnsafeUrlError } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { CrawlError, WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { AnthropicPhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/anthropic.photo.posts.maker';
import { DemoPhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/demo.photo.posts.maker';
import {
  FILE_REASON, freeDays, isPhotoPostsEnabled, postsFromPhotos, SMALL_REASON,
} from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';
import { smallCopy } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { AnthropicProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { DemoProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/demo.profile.extractor';
import { ExtractorPage } from '@gitroom/nestjs-libraries/ours/profile/extractors/profile.extractor';
import { groundExtraction } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';
import {
  NotUsed, ThreePost, ThreePosts, threePostsCaps, ThreePostsFrom, threePostsMode, ThreePostsMode, ThreePostsProblem, THREE_POSTS_PHOTO_PIXELS,
} from '@gitroom/helpers/ours/three.posts';
import {
  THREE_POSTS_MODEL, THREE_POSTS_PHOTO_MODEL, THREE_POSTS_PHOTO_STEPS, THREE_POSTS_STEPS, threePostsClient,
} from './three.posts.client';
import type { ThreePostsPhotosDto, ThreePostsStartDto } from './three.posts.dto';
import { ThreePostsRepository } from './three.posts.repository';

// Previews belong to no business, so their cost and counters sit here.
export const THREE_POSTS_ORG = 'ours:service:three-posts';
const METRIC = 'threePosts';

const HOUR = 60 * 60 * 1000;
const EXTRA_PAGES = 3;
const PAGE_BYTES = 6_000;
const READING_MS = 25_000;
const MOST_FACTS = 40;
// Reading and three calls can't take longer (three.posts.client.ts), so one
// still unfinished then was cut off, by a restart for example.
const STUCK_MS = 9 * 60 * 1000;
// The live app is one small container that also sends people's posts.
export const AT_ONCE = 3;

const POST_DAYS = [
  { name: 'Monday', after: 0 },
  { name: 'Wednesday', after: 2 },
  { name: 'Friday', after: 4 },
];

const POST_TIME = CAPTION_PLATFORMS.find(({ key }) => key === 'facebook')!.time;

class PreviewProblem extends Error {
  constructor(readonly problem: ThreePostsProblem, readonly notUsed?: NotUsed[]) {
    super(problem);
  }
}

// What the page itself sends. Anything else isn't opened at all.
const isJpeg = (file: Buffer) => file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));

// Cut by size, not characters, and never through the middle of one.
const cut = (text: string, bytes: number) =>
  Buffer.from(text).subarray(0, bytes).toString().replace(/\uFFFD$/, '');

// The app keeps a post the checker said nothing about, because the owner reads
// it next. Here it goes: no check, no post.
const onlyChecked = (raw: RawCaptionPlan, results: CaptionCheckResult[]) => {
  const checked = new Set(results.map(({ key }) => key));
  return {
    ...raw,
    posts: (raw?.posts || []).map((post) => ({
      ...post, captions: (post?.captions || []).filter((c) => checked.has(captionKey(post?.day, c?.platform))),
    })),
  } as RawCaptionPlan;
};

@Injectable()
export class ThreePostsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly _logger = new Logger('ThreePosts');
  private _timer?: NodeJS.Timeout;
  // previews being written, and photos on their way in
  private _running = 0;

  constructor(
    private _repository: ThreePostsRepository,
    private _plans: PlanRepository,
    private _crawler: WebsiteCrawler,
    private _aiUsage: AiUsageService
  ) {}

  // Whether or not the page is on, so what we said we would delete still goes.
  onApplicationBootstrap() {
    void this.sweep();
    this._timer = setInterval(() => void this.sweep(), HOUR);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
  }

  async sweep() {
    try {
      await this._repository.forgetExpired();
    } catch {
      this._logger.warn('Could not delete the previews that have run out. It tries again in an hour.');
    }
  }

  async start(body: ThreePostsStartDto, ip: string) {
    const mode = threePostsMode();
    if (!mode) throw new NotFoundException();
    const website = this.address(body.website);
    return this.begin(
      { website: website.toString() }, mode, body.check,
      (id) => this.write(id, website, mode), { ip, host: website.hostname.replace(/^www\./, '') }
    );
  }

  // Asked before a visitor's photos are read off the network. It counts the
  // try, so one network can't keep sending large uploads, and holds a place,
  // so only a few are ever in memory. What it returns gives the place back.
  async mayUpload(ip: string) {
    if (!threePostsMode() || !isPhotoPostsEnabled()) throw new NotFoundException();
    if (this._running >= AT_ONCE) throw new ServiceUnavailableException();
    this._running++;
    let held = true;
    const giveBack = () => {
      if (held) this._running--;
      held = false;
    };
    try {
      if (!(await this._repository.fromNetwork(ip))) throw new ThrottlerException();
      return giveBack;
    } catch (e) {
      giveBack();
      throw e instanceof HttpException ? e : new ServiceUnavailableException();
    }
  }

  // After mayUpload(), which has counted this network's try. Its place is
  // given back only as begin() takes it, with nothing waited for in between.
  async startPhotos(body: ThreePostsPhotosDto, files: Buffer[], giveBack: () => void) {
    const mode = threePostsMode();
    if (!mode || !isPhotoPostsEnabled()) throw new NotFoundException();
    const about = body.about.trim();
    if (!files.length || !files.every(isJpeg) || about.length < 3) throw new BadRequestException();
    giveBack();
    return this.begin({ about }, mode, body.check, (id) => this.writePhotos(id, about, files, mode));
  }

  // Answers straight away with the visitor's token; the page asks how it is
  // getting on. The cheapest checks come first, and nothing is paid for here.
  private async begin(
    from: ThreePostsFrom, mode: ThreePostsMode, check: string | undefined,
    write: (id: string) => Promise<void>, visit?: { ip: string; host: string }
  ) {
    if (this._running >= AT_ONCE) throw new ServiceUnavailableException();
    // held while the checks below wait, so a burst can't slip past
    this._running++;
    try {
      if (visit && !(await this._repository.fromNetwork(visit.ip))) throw new ThrottlerException();
      if (process.env.OURS_TURNSTILE_SECRET_KEY && !(await this.isPerson(check))) {
        throw new ForbiddenException();
      }
      if (!(await this._repository.forPerson(visit?.host))) throw new ThrottlerException();
      // said now when it can be; claim() is what holds the limit
      await this.assertRoom();
      const { id, token } = await this._repository.create(from, mode === 'demo');
      void write(id).finally(() => this._running--);
      return { id, token };
    } catch (e) {
      this._running--;
      throw e instanceof HttpException ? e : new ServiceUnavailableException();
    }
  }

  async status(token: string): Promise<ThreePosts> {
    return this.shown(await this._repository.byToken(token));
  }

  async ofBusiness(orgId: string): Promise<ThreePosts> {
    return this.shown(await this._repository.ofBusiness(orgId));
  }

  // So that a post already in their calendar isn't offered as if it were new.
  async saved(orgId: string, post: number) {
    // read again when another of them was saved at the same moment
    for (let i = 0; i < 3; i++) {
      const row = await this._repository.ofBusiness(orgId);
      const posts = (row?.posts || []) as unknown as ThreePost[];
      if (!row || !posts[post] || posts[post].saved) return;
      const { count } = await this._repository.saved(
        row.id, orgId, posts, posts.map((p, index) => (index === post ? { ...p, saved: true } : p))
      );
      if (count) return;
    }
  }

  private shown(row: Awaited<ReturnType<ThreePostsRepository['byToken']>>): ThreePosts {
    if (!row) return { state: 'gone' };
    const { id } = row;
    const notUsed = (row.notUsed || undefined) as unknown as NotUsed[] | undefined;
    const from = { website: row.website || undefined, about: row.about || undefined };
    switch (row.state) {
      case 'READY':
        return {
          state: 'ready', id, businessName: row.businessName || '', demo: row.demo,
          posts: row.posts as unknown as ThreePost[], notUsed, ...from,
        };
      case 'FAILED':
        return { state: 'failed', id, problem: (row.problem || 'failed') as ThreePostsProblem, notUsed, ...from };
      default:
        return row.createdAt.getTime() + STUCK_MS < Date.now()
          ? { state: 'failed', id, problem: 'failed', ...from }
          : { state: row.state === 'WRITING' ? 'writing' : 'reading', about: from.about };
    }
  }

  private address(raw: string) {
    try {
      const url = normaliseWebsiteUrl(raw);
      url.search = '';
      return url;
    } catch {
      throw new BadRequestException();
    }
  }

  // Cloudflare's robot check. Each answer works once, for five minutes. No
  // answer from Cloudflare counts as a no.
  private async isPerson(check: string | undefined) {
    if (!check) return false;
    try {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: process.env.OURS_TURNSTILE_SECRET_KEY!, response: check }),
        signal: AbortSignal.timeout(5000),
      });
      const answer = await res.json();
      return (
        answer?.success === true && answer.action === 'three-posts' &&
        answer.hostname === new URL(process.env.FRONTEND_URL!).hostname
      );
    } catch {
      return false;
    }
  }

  // The two hard limits, in our own database: a restart or a cleared Redis
  // never resets them.
  private counters() {
    const now = dayjs().tz(captionTimezone());
    const { day, month } = threePostsCaps();
    return [
      { period: `day:${now.format('YYYY-MM-DD')}`, limit: day },
      { period: `month:${now.format('YYYY-MM')}`, limit: month },
    ];
  }

  private async assertRoom() {
    for (const { period, limit } of this.counters()) {
      const used = (await this._plans.getUsage(THREE_POSTS_ORG, period))[METRIC] || 0;
      if (used >= limit) throw new HttpException({ problem: 'full' }, 409);
    }
  }

  // Just before the first paid call, and never given back.
  private async claim() {
    for (const { period, limit } of this.counters()) {
      if (!(await this._plans.claim(THREE_POSTS_ORG, period, METRIC, limit))) throw new PreviewProblem('full');
    }
  }

  // Never throws.
  private async trying(id: string, write: () => Promise<void>) {
    try {
      await write();
    } catch (e) {
      const known = e instanceof PreviewProblem;
      if (!known) this._logger.error(`Preview ${id} failed: ${(e as Error)?.message}`);
      await this._repository
        .failed(id, known ? e.problem : 'failed', known ? e.notUsed : undefined)
        // left as it is, it reads as failed in a few minutes
        .catch(() => {});
    }
  }

  // The calls one preview may make, their cost logged, or none for the stand-in.
  private client(mode: ThreePostsMode, steps: typeof THREE_POSTS_STEPS) {
    return mode === 'ai'
      ? threePostsClient(steps, (feature, usage) => this._aiUsage.logCall(THREE_POSTS_ORG, feature, usage))
      : undefined;
  }

  private write(id: string, website: URL, mode: ThreePostsMode) {
    return this.trying(id, async () => {
      const pages = await this.read(website);
      await this.claim();
      const client = this.client(mode, THREE_POSTS_STEPS);
      const extractor = client ? new AnthropicProfileExtractor(client, THREE_POSTS_MODEL) : new DemoProfileExtractor();
      const { fields } = groundExtraction((await extractor.extract(pages)).raw, pages);
      const facts = factsFromProfile(fields).slice(0, MOST_FACTS);
      if (!hasEnoughToWrite(facts)) throw new PreviewProblem('thin');
      await this._repository.writing(id);

      const weekStart = nextWeekStart(captionTimezone());
      const dates = POST_DAYS.map(({ after }) => dayjs(weekStart).add(after, 'day').format('YYYY-MM-DD'));
      const writer = client ? new AnthropicCaptionWriter(client, THREE_POSTS_MODEL) : new DemoCaptionWriter();
      const { raw } = await writer.write({
        facts, tone: toneFromProfile(fields), days: POST_DAYS.map(({ name }) => name), dates, platforms: ['facebook'],
      });
      const checker = client ? new AnthropicCaptionChecker(client, THREE_POSTS_MODEL) : new DemoCaptionChecker();
      const { results } = await checker.check({
        facts, captions: captionsToCheck(raw, (day) => dates[day] && `${longDate(dates[day])}, ${POST_TIME}`),
      });
      const { captions, dropped } = groundCaptions(applyChecks(onlyChecked(raw, results), results).raw, facts, POST_DAYS.length, ['facebook']);
      this._logger.log(`Preview ${id}: kept ${captions.length}, dropped ${dropped}`);
      if (!captions.length) throw new PreviewProblem('thin');
      // what the writer said each post rests on, and what the checker found
      const backing = (key: string, from: CaptionFact[]) => {
        const claims = results.find((r) => r.key === key)?.claims || [];
        const ids = new Set([...from.map((f) => f.id), ...claims.map((c) => c.factId)]);
        return facts.filter((f) => ids.has(f.id));
      };
      await this._repository.ready(
        id, facts.find((f) => f.field === 'businessName')!.value,
        captions.map((c) => ({ date: dates[c.day], text: c.text, from: this.sources(backing(captionKey(c.day, c.platform), c.facts), fields) }))
      );
    });
  }

  // Everything that decides whether a photo or its words can be shown is the
  // app's own (postsFromPhotos). askPeople is always on: nobody has told us
  // that the people in a visitor's photos said yes.
  private writePhotos(id: string, about: string, files: Buffer[], mode: ThreePostsMode) {
    return this.trying(id, async () => {
      // one at a time, so three previews at once open three photos and not nine
      const looked: { photo: Buffer | null; problem?: string }[] = [];
      for (const file of files) {
        const photo = await smallCopy(file, THREE_POSTS_PHOTO_PIXELS).catch(() => undefined);
        looked.push({ photo: photo || null, problem: photo ? undefined : photo === null ? SMALL_REASON : FILE_REASON });
      }
      if (looked.some(({ photo }) => photo)) await this.claim();
      const client = this.client(mode, THREE_POSTS_PHOTO_STEPS);
      const maker = client
        ? new AnthropicPhotoPostsMaker(client, THREE_POSTS_PHOTO_MODEL, THREE_POSTS_MODEL)
        : new DemoPhotoPostsMaker();
      const days = freeDays(files.length, 1, new Set(), captionTimezone());
      const made = await postsFromPhotos(
        {
          write: (...asked) => maker.write(...asked),
          check: async (...asked) => {
            await this._repository.writing(id);
            return maker.check(...asked);
          },
        },
        {
          photos: looked.map(({ photo }) => photo),
          facts: [{ id: 'about', field: 'whatTheyDo', value: about }],
          tone: toneFromProfile({} as ProfileFields),
          platforms: ['facebook'],
          goOut: { first: longDate(days[0]), last: longDate(days[days.length - 1]) },
        },
        { askPeople: true, problems: looked.map(({ problem }) => problem) }
      );
      const posts = made.posts.filter(({ guess }) => !guess);
      const notUsed = [
        ...made.posts.filter(({ guess }) => guess).flatMap(({ photos, reason }) => photos.map((photo) => ({ photo, reason: reason! }))),
        ...made.left,
      ].map(({ photo, reason }) => ({ photo: Number(photo), reason }));
      this._logger.log(`Preview ${id}: ${posts.length} posts from ${files.length} photos`);
      if (!posts.length) throw new PreviewProblem('photos', notUsed);
      await this._repository.ready(
        id, null,
        posts.map(({ texts, photos, reason }, i) => ({
          date: days[i], text: texts.facebook!, from: [], photos: photos.map(Number), ...(reason ? { ask: reason } : {}),
        })),
        notUsed
      );
    });
  }

  // A fact's id is its field and its place in it (factsFromProfile).
  private sources(facts: CaptionFact[], fields: ProfileFields) {
    return facts.flatMap(({ id, value }) => {
      const [field, index] = id.split('.');
      const source = fields[field as keyof ProfileFields]?.claims[Number(index)]?.sources[0];
      return source ? [{ value, url: source.url, quote: source.quote }] : [];
    });
  }

  private async read(website: URL): Promise<ExtractorPage[]> {
    // The crawler limits each page; this limits the whole visit.
    const deadline = AbortSignal.timeout(READING_MS);
    const dispatcher = crawlerAllowsPrivate() ? undefined : ssrfSafeDispatcher;
    try {
      const { pages } = await this._crawler.crawl(website, {
        maxExtraPages: EXTRA_PAGES,
        fetchImpl: (url, init) => fetch(url, {
          ...init, dispatcher, signal: AbortSignal.any([deadline, ...(init.signal ? [init.signal] : [])]),
        } as RequestInit),
      });
      return pages.map(({ url, title, text }) => ({ url, title: cut(title, 200), text: cut(text, PAGE_BYTES) }));
    } catch (e) {
      if (e instanceof CrawlError && e.message.includes('robots.txt')) throw new PreviewProblem('robots');
      if (e instanceof CrawlError || e instanceof UnsafeUrlError) throw new PreviewProblem('address');
      throw e;
    }
  }
}
