// OURS: photos into scheduled posts, one call for the website, the phone apps
// and, later, assistants. start() answers at once and the work goes on here:
// look at the photos and write, check, then schedule through the calendar's
// own service, so plan limits and channel rules are the same as for any post.
// Everything a run needs is in the database, so a restart half way is picked
// up again and never schedules a post twice.
import { HttpException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { OursPhotoBatchState } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import sharp from 'sharp';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { timer } from '@gitroom/helpers/utils/timer';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage, AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  factsFromProfile,
  hasEnoughToWrite,
  isLearnedFact,
  longDate,
  toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { captionToHtml } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { BusinessFactService } from '@gitroom/nestjs-libraries/ours/learning/business.fact.service';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { MonthService } from '@gitroom/nestjs-libraries/ours/month/month.service';
import { cleanUpload, fitForPost } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PHOTO_MAX_PIXELS, PHOTO_MIN_SIDE } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { PLAN_LIMIT_STATUS, PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { isSandboxEnabled, SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import type { PhotoPostsDto } from '@gitroom/nestjs-libraries/ours/photo-posts/dtos/photo.posts.dto';
import { AnthropicPhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/anthropic.photo.posts.maker';
import { DemoPhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/demo.photo.posts.maker';
import { PhotoPostsInput, PhotoPostsMaker, PhotoPostsMakerError } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/photo.posts.maker';
import { PhotoPostsRepository, StoredBatch } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.repository';
import {
  ABOUT_MAX,
  ASKED_REASON,
  AGAIN_REASON,
  alsoSeen,
  BATCH_USD,
  BatchPhoto,
  BatchPost,
  customerMaxUsd,
  dayIn,
  FILE_REASON,
  freeDays,
  goesOutAt,
  FACE_REASON,
  GUESS_REASON,
  holdFor,
  isPhotoPostsEnabled,
  isTimezone,
  outDays,
  MAX_BATCH_PHOTOS,
  NOTE_MAX,
  photoPostsCheckModel,
  photoPostsModel,
  platformOfChannel,
  readPosts,
  SeenPhoto,
  SMALL_REASON,
  USE_REASONS,
  USED_REASON,
  SPEND_DAYS,
  textProblem,
  toldIn,
  unsaid,
} from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';

export const PHOTO_POSTS_FEATURE = 'photo-posts';
export const PHOTO_POSTS_CHECK_FEATURE = 'photo-posts-check';

const MINUTE = 60 * 1000;
// a run says it is alive every minute, so one this quiet has stopped
const STOPPED_AFTER_MS = 3 * MINUTE;
// each try at writing is a billed call
const MAX_TRIES = 3;
const MAX_RUNNING = 3;
// and an answer to a question, which is one post, may cost at most this
const ANSWER_USD = 0.1;
// photos nobody finished in a day are no longer what the owner is waiting for
const TOO_OLD_MS = 24 * 60 * MINUTE;
// longer than an answer of the AI may take, with its second try
const WRITING_MS = 10 * MINUTE;
// how long the sweep makes sure that what was undone is off the calendar
const UNDO_AGAIN_MS = 15 * MINUTE;
// within this long of a post being made, a change to it is still our own save
const OUR_SAVE_MS = 10 * 1000;
const RECENT = 6;
// how many piles back one that still waits for the owner, or to go out, is shown
const OPEN_BACK = 50;
// the photos cleanUpload can prepare for a post
const PICTURE = /\.(?:jpe?g|png|webp)$/i;
// how many batches back a slower pace is kept
const LOOK_BACK = 50;
// posts that repeat may put these off by this many days, and no longer
const MOST_WAIT = 28;
// large enough to read a number plate by, small enough to cost little: a 4:3
// photo is 972 tokens
const LOOK_SIDE = 1008;
const LOOK_TOGETHER = 3;
// batches written at once, all businesses together: the photos are in memory
export const MOST_WRITING = 6;
// a busy database refuses a save it would take a moment later
const SAVE_TRIES = 3;
const SAVE_AGAIN_MS = 500;

const NO_TOKENS = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

// A channel's name goes in when it is shown: once it is disconnected we keep
// its name nowhere.
const ITS_NAME = '{channel}';
const NO_WORDS = 'We couldn’t write the words for it.';
const HELD_AGAIN = 'We couldn’t schedule this one. Please try again.';
const FAILED = 'We couldn’t write your posts, so nothing was scheduled. Please try again.';
const STILL_ON = 'We couldn’t take everything off your calendar. Please try again.';
const OTHER_PHOTOS = 'You’ve changed the photos of this post in your calendar. Add it to this channel there.';
const TOUCHED = 'Some posts from your first try have been changed or have gone out since, so we left them as they are.';
const CHANGED = 'These posts changed a moment ago. Please check them and try again.';

export const photoPostsMakerName = (): PhotoPostsMaker['name'] => (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo');
export const createPhotoPostsMaker = (): PhotoPostsMaker =>
  photoPostsMakerName() === 'anthropic' ? new AnthropicPhotoPostsMaker() : new DemoPhotoPostsMaker();

// The run was undone, or another worker has it: stop, and say nothing.
class NotOurs extends Error {}

// By the file itself
type UsedPhotos = Map<string, { on: string[]; words: string[] }>;

// "We fitted" needs to know the work: a learned fact such as "Dogs are welcome"
// doesn't say what it is.
const knowsTheirWork = (facts: CaptionFact[]) => hasEnoughToWrite(facts.filter((f) => !isLearnedFact(f)));

// A channel of the owner's, and in `why` what keeps it from being used
interface OwnChannel {
  id: string;
  name: string;
  identifier: string;
  picture: string | null;
  platform: ReturnType<typeof platformOfChannel>;
  why: string | null;
}

const plain = (html: string) => stripHtmlValidation('normal', html || '', false, true).trim();

// as the calendar keeps it: it may change a space or a tag
const sameWords = (a: string, b: string) => plain(a).replace(/\s+/g, ' ') === plain(b).replace(/\s+/g, ' ');

const picturesOf = ({ image }: { image: string | null }) => (JSON.parse(image || '[]') as { id: string }[]).map((p) => p.id);

// The owner made it repeat, so it isn't over once it has gone out.
const goesOutAgain = (post: { state: string; intervalInDays: number | null }) => ['PUBLISHED', 'ERROR'].includes(post.state) && !!post.intervalInDays;

// The calendar said no, in words for the owner. It answers 409 when a save
// ran into another one or took too long, which says nothing about the post.
const isRefusal = (e: unknown): e is HttpException =>
  e instanceof HttpException && e.getStatus() < 500 && e.getStatus() !== 409;

const idsOf = (posts: BatchPost[]) => posts.flatMap((p) => p.channels.flatMap((c) => (c.postId ? [c.postId] : [])));

const requestOf = (body: PhotoPostsDto) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        body.media.map((m) => m.id), (body.note || '').trim(), (body.about || '').trim(), body.timezone,
        body.channels ? [...body.channels].sort() : null, body.everyDays ?? null, body.askPeople ?? null, body.askAll ?? null,
        body.replaces ? [body.replaces.batch, body.replaces.post] : null, body.instead ?? null,
      ])
    )
    .digest('hex');

@Injectable()
export class PhotoPostsService implements OnApplicationBootstrap, OnModuleDestroy {
  private _logger = new Logger(PhotoPostsService.name);
  private _timer?: NodeJS.Timeout;
  private _turns = new Map<string, Promise<unknown>>();
  private _writing = 0;
  private _toWrite: (() => void)[] = [];

  constructor(
    private _repository: PhotoPostsRepository,
    private _integrationService: IntegrationService,
    private _businessProfileService: BusinessProfileService,
    private _brandMemoryService: BrandMemoryService,
    private _planService: PlanService,
    private _aiUsageService: AiUsageService,
    private _photoStorage: PhotoStorage,
    private _graphicService: GraphicService,
    private _calendarService: CalendarService,
    private _postsService: PostsService,
    private _notificationService: NotificationService,
    private _monthService: MonthService,
    private _businessFactService?: BusinessFactService
  ) {}

  onApplicationBootstrap() {
    if (!isPhotoPostsEnabled()) return;
    this._timer = setInterval(() => void this.sweep(), MINUTE);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
  }

  // One at a time for each key, in the order they came: a business's posts are
  // put in its calendar in turn, so each sees the days the last one took.
  private inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const turn = (this._turns.get(key) || Promise.resolve()).then(work, work);
    this._turns.set(key, turn);
    const done = () => {
      if (this._turns.get(key) === turn) this._turns.delete(key);
    };
    void turn.then(done, done);
    return turn;
  }

  // At most MOST_WRITING at once, the others in the order they came.
  private async whenFree<T>(work: () => Promise<T>): Promise<T> {
    if (this._writing < MOST_WRITING) this._writing++;
    else await new Promise<void>((free) => this._toWrite.push(free));
    try {
      return await work();
    } finally {
      const next = this._toWrite.shift();
      if (next) next();
      else this._writing--;
    }
  }

  private assertOn() {
    if (!isPhotoPostsEnabled()) {
      throw new HttpException('Not found', 404);
    }
  }

  async overview(orgId: string) {
    if (!isPhotoPostsEnabled()) {
      return { on: false as const };
    }
    const [piles, last, channels, { facts }] = await Promise.all([
      this._repository.latest(orgId, OPEN_BACK, true),
      this._repository.lastPile(orgId),
      this.channels(orgId),
      this.business(orgId),
    ]);
    const about = piles.find((b) => b.about)?.about;
    const chosen = this.usual(channels, last?.channels);
    const works = channels.some((c) => !c.why && chosen.includes(c.id));
    // each with the answers to its questions, and to theirs
    let known = piles;
    for (let found = 0; found < known.length; ) {
      found = known.length;
      known = await this._repository.together(orgId, known.map((b) => b.id));
    }
    const pileOf = (b: StoredBatch): string => {
      const first = known.find((x) => x.id === b.replaces);
      return first ? pileOf(first) : b.id;
    };
    const toCome = new Set(
      (await this._repository.calendarPosts(orgId, idsOf(known.flatMap((b) => b.posts))))
        .filter((p) => !p.deletedAt && p.state === 'QUEUE' && p.publishDate > new Date())
        .map((p) => p.id)
    );
    const open = new Set(
      known
        .filter((b) => b.state !== OursPhotoBatchState.UNDONE)
        .filter((b) => b.posts.some((p) => (p.held && !p.left && !p.held.unused) || p.channels.some((c) => toCome.has(c.postId!))))
        .map(pileOf)
    );
    const batches = piles.filter((b, i) => i < RECENT || open.has(b.id));
    return {
      on: true as const,
      // the business these are for, so a screen showing another never keeps them
      organizationId: orgId,
      demo: photoPostsMakerName() === 'demo',
      most: MAX_BATCH_PHOTOS,
      noteMax: NOTE_MAX,
      about: knowsTheirWork(facts) || about ? null : { question: 'What does your business do?', max: ABOUT_MAX },
      channels: channels.map(({ id, name, identifier, picture, why }) => ({
        id, name, identifier, picture, why, chosen: chosen.includes(id),
        // their last posts were for it, and these can't go there now
        missing: !!why && chosen.includes(id),
      })),
      // the day the first of these posts would go out, chosen as before
      next: last && works ? (await this.days({ ...last, channels: chosen }, 1, channels))[0] : null,
      everyDays: last?.everyDays ?? 1,
      askPeople: last?.askPeople ?? true,
      askAll: last?.askAll ?? false,
      batches: await Promise.all(batches.map(async (batch) => {
        const { photos, state, finishedAt } = await this.present(batch, channels);
        const all = await Promise.all((await this.withAnswers(batch)).map((b) => this.present(b, channels)));
        const posts = all.flatMap((b) => b.posts);
        return {
          id: batch.id,
          // still at work on the answer to one of its questions
          state: all.some((b) => b.state === 'writing') ? ('writing' as const) : state,
          startedAt: batch.createdAt,
          finishedAt,
          photos,
          posts: posts.filter((p) => !p.held).length,
          needsYou: posts.filter((p) => p.held && !p.held.unused).length,
          first: all.flatMap((b) => b.first || []).sort()[0] || null,
          replaces: batch.replaces,
        };
      })),
    };
  }

  // In turn, so the limits count a batch sent a moment before this one.
  async start(orgId: string, userId: string, body: PhotoPostsDto) {
    this.assertOn();
    return this.inTurn(`start:${orgId}`, () => this.startOne(orgId, userId, body));
  }

  private async startOne(orgId: string, userId: string, body: PhotoPostsDto) {
    const request = requestOf(body);
    const before = await this.sameBatch(orgId, body, request);
    if (before) return before;

    if (!isTimezone(body.timezone)) {
      throw new HttpException('We couldn’t tell your time zone. Check your device’s clock settings and try again.', 400);
    }
    await this._planService.assertActive(orgId);
    // photos sent again go where, and as often as, the first time
    const first = body.replaces ? await this.batch(orgId, body.replaces.batch) : null;
    const asked = first && this.held(first, body.replaces!.post);
    // its own photos, not another pile at the price of an answer
    if (asked && body.media.some((m) => !asked.photos.includes(m.id))) {
      throw new HttpException('Send only the photos we asked about.', 400);
    }
    if (first) await this.takeBack(first, [asked!]);
    const last = first || (await this._repository.lastPile(orgId));
    const channels = await this.channels(orgId);
    // with one that can't be used now, so each post says so and can be tried
    // there again
    const chosen = body.channels || this.usual(channels, last?.channels);
    if (chosen.some((id) => !channels.some((c) => c.id === id && c.platform))) {
      throw new HttpException('One of your channels can’t take these posts now. Check your channels and try again.', 400);
    }
    if (!channels.some((c) => !c.why && chosen.includes(c.id))) {
      const off = channels.filter((c) => chosen.includes(c.id)).map((c) => c.name);
      throw new HttpException(
        !channels.length
          ? 'Connect a channel first, then your photos have somewhere to go.'
          : off.length
          ? `We can’t post to ${off.join(' or ')} now. Connect it again, or choose another channel.`
          : 'Choose at least one channel for these posts.',
        400
      );
    }
    const about = (body.about || '').trim() || null;
    const [{ facts }, recent] = await Promise.all([this.business(orgId), this._repository.latest(orgId, RECENT)]);
    // said once, and then remembered
    const known = about || recent.find((b) => b.about)?.about || null;
    if (!known && !knowsTheirWork(facts)) {
      throw new HttpException('Tell us what your business does first, in a few words.', 400);
    }
    const ids = [...new Set(body.media.map((m) => m.id))];
    const found = new Map((await this._repository.photos(orgId, ids)).map((m) => [m.id, m]));
    if (ids.some((id) => !found.has(id))) {
      throw new HttpException('One of your photos didn’t arrive. Please add it again.', 400);
    }
    if ([...found.values()].some((m) => !PICTURE.test(m.path))) {
      throw new HttpException('We can only make posts from JPEG, PNG and WebP photos. Leave out anything else and try again.', 400);
    }
    await this.assertCanSpend(orgId, !!first);
    if (body.instead) {
      if (await this.isTouched(await this.batch(orgId, body.instead))) throw new HttpException(TOUCHED, 409);
      await this.undo(orgId, body.instead);
    }

    const runId = randomUUID();
    const batch = await this._repository.create(orgId, {
      id: body.id,
      approvedBy: userId,
      request,
      timezone: body.timezone,
      // a photo used after all, with nothing more to say about it
      note: (body.note || '').trim() || first?.note || null,
      about: known,
      everyDays: body.everyDays ?? first?.everyDays ?? 1,
      askPeople: body.askPeople ?? first?.askPeople ?? true,
      // an app that doesn't know this choice must not undo it
      askAll: body.askAll ?? last?.askAll ?? false,
      channels: chosen,
      media: ids.map((id) => found.get(id)!),
      replaces: first?.id || null,
      runId,
    });
    // the same request twice at once: the other one is making it
    if (!batch) return (await this.sameBatch(orgId, body, request))!;
    // the first batch was undone meanwhile, and this one with it
    if (await this.firstUndone(batch, body.replaces?.post)) return this.undo(orgId, batch.id);
    void this.run(orgId, batch.id, runId);
    return this.present(batch, channels);
  }

  async get(orgId: string, id: string) {
    this.assertOn();
    return this.present(await this.batch(orgId, id));
  }

  // Every post of the batch that hasn't gone out comes off the calendar, and
  // a batch still being written stops, with those that answered a question of
  // its own. Pressed again, it takes off what was left on.
  async undo(orgId: string, id: string) {
    this.assertOn();
    const batch = await this.change(orgId, id, (b) => (b.state === OursPhotoBatchState.UNDONE ? null : { state: OursPhotoBatchState.UNDONE, finishedAt: new Date() }));
    const stopped = await Promise.allSettled([
      this.takeBack(batch, batch.posts),
      // not awaited in this list: a failure of the one above would be nobody's
      this.answersTo(batch).then((answers) => Promise.all(answers.map((b) => this.undo(orgId, b.id)))),
    ]);
    const failed = stopped.find((s) => s.status === 'rejected');
    if (failed) {
      if (failed.reason instanceof HttpException) throw failed.reason;
      this._logger.warn(`Photo posts batch=${id} org=${orgId} not undone yet: ${(failed.reason as Error)?.message}`);
      throw new HttpException(STILL_ON, 503);
    }
    return this.present(batch);
  }

  // The batches with which the owner answered a question of this one.
  private async answersTo({ id, organizationId }: StoredBatch) {
    return (await this._repository.together(organizationId, [id])).filter((b) => b.replaces === id);
  }

  // This batch, the answers to its questions, and the answers to theirs.
  private async withAnswers(batch: StoredBatch): Promise<StoredBatch[]> {
    const answers = (await this.answersTo(batch)).filter((b) => b.state !== OursPhotoBatchState.UNDONE);
    return [batch, ...(await Promise.all(answers.map((b) => this.withAnswers(b)))).flat()];
  }

  // Has the owner changed this post in the calendar since then? Our own save,
  // still going on when they undid it, is no change of theirs.
  private isTheirs({ createdAt, updatedAt }: { createdAt: Date; updatedAt: Date }, since: Date) {
    return createdAt < since && updatedAt > since && updatedAt.getTime() - createdAt.getTime() > OUR_SAVE_MS;
  }

  // Has the owner approved, answered, left out or changed any of these posts?
  private async isTouched({ organizationId, state, posts, finishedAt }: StoredBatch) {
    if (state !== OursPhotoBatchState.DONE) return false;
    if (posts.some((p) => p.agreed || p.left)) return true;
    return (await this._repository.calendarPosts(organizationId, idsOf(posts))).some((p) => this.isTheirs(p, finishedAt!));
  }

  // Throws when one that is still to go out wouldn't come off. With `since` it
  // leaves those the owner has changed after that.
  private async takeBack(batch: StoredBatch, posts: BatchPost[], since?: Date) {
    const orgId = batch.organizationId;
    const inCalendar = new Map<string, string>();
    for (const post of posts) {
      for (const channel of post.channels) {
        // a restart may have kept us from noting it
        const id = channel.postId || (await this.savedPost(batch, post, channel, [...inCalendar.values()]))?.id;
        if (id) inCalendar.set(channel.saveId, id);
      }
    }
    let all = true;
    const on = (await this._repository.calendarPosts(orgId, [...inCalendar.values()])).filter(
      (p) => !p.deletedAt && (p.state === 'QUEUE' || goesOutAgain(p)) && !(since && this.isTheirs(p, since))
    );
    // together, as each waits for the job runner once it is off the calendar
    await Promise.all(
      on.map((post) =>
        this._postsService.deletePost(orgId, post.group).catch((e) => {
          // refused while it is being sent: that one has gone
          if (post.publishDate > new Date() || goesOutAgain(post)) all = false;
          this._logger.warn(`Photo post ${post.id} could not be undone: ${(e as Error)?.message}`);
        })
      )
    );
    if (all) return;
    // noted, so the screen counts it and the next press finds it
    await this.change(orgId, batch.id, (b) => ({
      posts: b.posts.map((p) => ({
        ...p,
        channels: p.channels.map((c) =>
          inCalendar.has(c.saveId) ? { ...c, postId: inCalendar.get(c.saveId)!, scheduled: true } : c
        ),
      })),
    }));
    throw new HttpException(STILL_ON, 503);
  }

  // A post the calendar took although we never heard back, by its words, or by
  // its photos once the owner has corrected those. One deleted since is gone:
  // the same words after it are the owner's own.
  private async savedPost(batch: StoredBatch, post: BatchPost, channel: BatchPost['channels'][number], not: string[] = []) {
    const text = post.texts[channel.platform];
    if (!text) return null;
    const saved = await this._repository.savedPosts(
      batch.organizationId, channel.id, channel.saveId, batch.createdAt, [...idsOf(batch.posts), ...not]
    );
    const photos = batch.media.filter((m) => post.photos.includes(m.id)).map((m) => m.copy?.id || m.id);
    const found =
      saved.find((p) => sameWords(p.content, captionToHtml(text))) ||
      saved.find((p) => picturesOf(p).some((id) => photos.includes(id)));
    return found && !found.deletedAt ? found : null;
  }

  // The owner is happy with a post that waited for them, or tries one again
  // that the calendar refused.
  async schedule(orgId: string, id: string, key: string) {
    this.assertOn();
    return this.inTurn(orgId, () => this.scheduleOne(orgId, id, key));
  }

  private async scheduleOne(orgId: string, id: string, key: string) {
    const batch = await this.batch(orgId, id);
    const post = this.waiting(batch, key);
    if (post.held?.question) {
      throw new HttpException('Add a few words about this one first.', 400);
    }
    await this._planService.assertActive(orgId);
    post.agreed = true;
    // used in another post since it was asked about: said once
    const again = post.held?.reason !== USED_REASON && (await this.isRepeat(batch, post, true));
    if (!again) await this.takeEdits(batch, post);
    const media = again ? batch.media : await this.schedulePosts(batch, [post]);
    const isOut = post.channels.some((c) => c.scheduled);
    // on the channel it was tried on again it is there already
    if (again && isOut) this.toGo(post).forEach((c) => (c.problem = USED_REASON));
    else if (again) post.held = { reason: USED_REASON, question: false };
    else post.held = isOut ? null : this.refused(post);
    // only this post, whatever happened to the others meanwhile
    const leftOut = (b: StoredBatch) => !!b.posts.find((p) => p.key === key)?.left;
    const saved = await this.change(orgId, id, (b) =>
      b.state === OursPhotoBatchState.DONE && !leftOut(b)
        ? { posts: b.posts.map((p) => (p.key === key ? post : p)), media: b.media.map((m) => ({ ...media.find((x) => x.id === m.id), ...m })) }
        : null
    );
    // undone or left out meanwhile
    if (saved.state !== OursPhotoBatchState.DONE || leftOut(saved)) await this.takeBack(batch, [post]);
    if (saved.state !== OursPhotoBatchState.DONE) return this.undo(orgId, id);
    return this.present(saved);
  }

  // Where a post is on another channel already, it goes out in the words it has
  // there now and without a photo the owner took out. One they put in is only
  // in the calendar. Noted first, as an undo may have to find it by its words.
  private async takeEdits(batch: StoredBatch, post: BatchPost) {
    const there = await this._repository.calendarPosts(batch.organizationId, idsOf([post]));
    const corrected = post.channels.flatMap((c) => {
      const words = plain(there.find((p) => p.id === c.postId)?.content || '');
      return words && !sameWords(words, post.texts[c.platform] || '') ? [[c.platform, words]] : [];
    });
    const photos = this.photosNow(batch, post, there);
    const isTheirOwn = (row: (typeof there)[number]) => {
      // a channel that shows only the first may show one taken out elsewhere
      const isFew = this.showsFew(post.channels.find((c) => c.postId === row.id));
      const ours = batch.media.filter((m) => isFew || post.photos.includes(m.id)).map((m) => m.copy?.id);
      return picturesOf(row).some((id) => !ours.includes(id));
    };
    if (!photos.length || there.some(isTheirOwn)) throw new HttpException(OTHER_PHOTOS, 400);
    if (!corrected.length && photos.length === post.photos.length) return;
    Object.assign(post, { photos, texts: { ...post.texts, ...Object.fromEntries(corrected) } });
    await this.change(batch.organizationId, batch.id, (b) => ({
      posts: b.posts.map((p) => (p.key === post.key && !p.left ? { ...p, photos, texts: post.texts } : p)),
    }));
  }

  // The post's photos without those the owner took out of a copy in the
  // calendar. A channel that shows only the first never had the others, so it
  // tells of that one, or of all when it shows none any more.
  private photosNow(batch: StoredBatch, post: BatchPost, there: { id: string; image: string | null }[]) {
    const copyOf = (id: string) => batch.media.find((m) => m.id === id)?.copy?.id;
    return post.photos.filter((id, i) => {
      const copy = copyOf(id);
      return post.channels.every((c) => {
        const row = there.find((p) => p.id === c.postId);
        if (!row) return true;
        const shown = picturesOf(row);
        if (!this.showsFew(c)) return !copy || shown.includes(copy);
        // it may still show one that was taken out elsewhere
        return shown.length > 0 && (i > 0 || shown.includes(copy!) || !post.photos.some((p) => shown.includes(copyOf(p)!)));
      });
    });
  }

  private showsFew(channel?: BatchPost['channels'][number]) {
    return !!CAPTION_PLATFORMS.find((p) => p.key === channel?.platform)?.maxPictures;
  }

  async leave(orgId: string, id: string, key: string) {
    this.assertOn();
    return this.inTurn(orgId, async () => {
      const batch = await this.batch(orgId, id);
      await this.takeBack(batch, [this.held(batch, key)]);
      await this.putAside(orgId, id, key);
      return this.get(orgId, id);
    });
  }

  // Never throws. Takes over the batches a restart left half done, and takes
  // off the calendar what an "Undo all" cut short left on it.
  async sweep() {
    try {
      for (const { id, organizationId, runId } of await this._repository.stopped(new Date(Date.now() - STOPPED_AFTER_MS))) {
        const mine = randomUUID();
        if (await this._repository.takeOver(organizationId, id, runId, mine)) void this.run(organizationId, id, mine);
      }
      for (const batch of await this._repository.undone(new Date(Date.now() - UNDO_AGAIN_MS))) {
        await this.takeBack(batch, batch.posts, batch.finishedAt!).catch(() => {});
        for (const answer of await this.answersTo(batch)) {
          if (answer.state !== OursPhotoBatchState.UNDONE) await this.undo(answer.organizationId, answer.id).catch(() => {});
        }
      }
    } catch (e) {
      this._logger.error(`Could not look for unfinished photo posts: ${(e as Error)?.message}`);
    }
  }

  // Never throws.
  private async run(orgId: string, id: string, runId: string) {
    const alive = setInterval(() => void this._repository.beat(orgId, id, runId).catch(() => {}), MINUTE);
    alive.unref();
    let batch: StoredBatch | undefined;
    try {
      if (!(await this._repository.beat(orgId, id, runId))) throw new NotOurs();
      batch = await this.batch(orgId, id);
      if (await this.firstUndone(batch)) {
        await this.undo(orgId, id);
        throw new NotOurs();
      }
      const tooOld = batch.createdAt.getTime() < Date.now() - TOO_OLD_MS;
      if (batch.state === OursPhotoBatchState.WRITING) {
        if (tooOld) throw new Error('it was left for too long');
        if (batch.attempts > MAX_TRIES) throw new Error('it stopped too many times');
        const { posts, writer } = await this.whenFree(async () => {
          // taken back while it waited: nothing to write, or to pay for
          if (!(await this._repository.beat(orgId, id, runId))) throw new NotOurs();
          return this.write(batch!);
        });
        await this.saveRun(batch, runId, { state: OursPhotoBatchState.SCHEDULING, posts, media: batch.media, writer });
      }
      const ready = batch.posts.filter((p) => !p.held);
      if (!tooOld) {
        await this.inTurn(orgId, async () => {
          await this.holdRepeats(batch!, ready);
          await this.schedulePosts(batch!, ready.filter((p) => !p.held), () => this.saveRun(batch!, runId, { posts: batch!.posts, media: batch!.media }));
        });
      }
      for (const post of ready) {
        if (!post.held && !post.channels.some((c) => c.scheduled)) {
          post.held = this.refused(post);
        }
      }
      // what waits for a yes is shown as it would go out
      for (const post of batch.posts.filter((p) => p.held && !p.held.question)) {
        await this.images(batch, post).catch((e) => {
          if (e instanceof NotOurs) throw e;
        });
      }
      await this.saveRun(batch, runId, { state: OursPhotoBatchState.DONE, posts: batch.posts, media: batch.media, finishedAt: new Date() });
      await this.tell(batch);
    } catch (e) {
      const now = await this._repository.get(orgId, id).catch((): null => null);
      // the AI is done with it, which running() counts
      if (now?.state === OursPhotoBatchState.UNDONE && !now.writer) {
        await this._repository.save(orgId, now, { writer: photoPostsMakerName() }).catch(() => {});
      }
      // undone while a post was on its way into the calendar
      if (batch && now?.state === OursPhotoBatchState.UNDONE) await this.takeBack(batch, batch.posts).catch(() => {});
      if (e instanceof NotOurs) return;
      this._logger.error(`Photo posts batch=${id} org=${orgId} failed: ${(e as Error)?.message}`);
      // once anything may be in the calendar, the sweep carries on with it
      if (now?.state !== OursPhotoBatchState.WRITING) return;
      const finishedAt = new Date();
      if (now.replaces) {
        // the question it answered is gone, so it is asked again
        const held = { reason: AGAIN_REASON, question: true };
        const posts: BatchPost[] = [{ key: 'p1', photos: now.media.map((m) => m.id), texts: {}, channels: [], held }];
        await this.saveRun(now, runId, { state: OursPhotoBatchState.DONE, posts, finishedAt })
          .then(() => this.tell(now))
          .catch(() => {});
        return;
      }
      const failed = await this._repository
        .saveRun(orgId, id, runId, { state: OursPhotoBatchState.FAILED, finishedAt })
        .catch(() => false);
      if (failed) await this.notify(orgId, 'Your photos', FAILED);
    } finally {
      clearInterval(alive);
    }
  }

  private async saveRun(batch: StoredBatch, runId: string, change: Parameters<PhotoPostsRepository['saveRun']>[3]) {
    if (!(await this._repository.saveRun(batch.organizationId, batch.id, runId, change))) throw new NotOurs();
    Object.assign(batch, change);
  }

  private async write(batch: StoredBatch): Promise<{ posts: BatchPost[]; writer: string }> {
    const orgId = batch.organizationId;
    const [{ facts, tone }, brief, channels] = await Promise.all([
      this.business(orgId),
      this._brandMemoryService.brief(orgId),
      this.channels(orgId),
    ]);
    // a few at a time: a small file can open into hundreds of megabytes
    const looked: Awaited<ReturnType<PhotoPostsService['look']>>[] = [];
    for (let i = 0; i < batch.media.length; i += LOOK_TOGETHER) {
      looked.push(...(await Promise.all(batch.media.slice(i, i + LOOK_TOGETHER).map((m) => this.look(m)))));
    }
    looked.forEach(({ sum }, i) => sum && (batch.media[i].sum = sum));
    const used = await this.usedBefore(batch);
    // or in a post of the owner's month, which counts for every channel
    const inMonths = await this.inMonths(orgId, looked.map((l) => l.whole || null));
    inMonths.forEach((words, i) => {
      const sum = batch.media[i].sum;
      if (sum && words.length) used.set(sum, { on: batch.channels, words: [...(used.get(sum)?.words || []), ...words] });
    });
    // photos sent again are ones the owner wants to use
    const isUsed = (i: number) => !batch.replaces && this.isOn(batch.channels, used, batch.media[i].sum);
    // the same file twice, under two names
    const isTwin = (i: number) => !!batch.media[i].sum && batch.media.findIndex((m) => m.sum === batch.media[i].sum) < i;
    // what it answers, back to the pile the owner sent
    const earlier: StoredBatch[] = [];
    for (let id = batch.replaces; id; id = earlier[earlier.length - 1].replaces) {
      const one = await this._repository.get(orgId, id);
      if (!one) break;
      earlier.push(one);
    }
    const pile = earlier[earlier.length - 1];
    const photos = looked.map((l, i) => (isUsed(i) || isTwin(i) ? null : l.jpeg));
    const days = await this.days(batch, photos.length, channels);
    const going = channels.filter((c) => batch.channels.includes(c.id) && c.platform);
    const asked = batch.replaces ? this.asked(earlier, batch) : undefined;
    const waited = batch.replaces ? new Map<string, string[]>() : await this.waitedBefore(batch);
    const waitedFor = (these: string[]) => [...new Set(these.flatMap((photo) => waited.get(batch.media[Number(photo) - 1].sum!) || []))];
    const input: PhotoPostsInput = {
      photos,
      facts: [
        ...facts,
        ...(batch.about ? [{ id: 'about', field: 'whatTheyDo' as const, value: batch.about }] : []),
        ...(batch.note ? [{ id: 'note', field: 'whatTheyDo' as const, value: `The owner’s note about these photos: ${batch.note}` }] : []),
        // an answer doesn't take back what they wrote about the whole pile
        ...(pile?.note && pile.note !== batch.note
          ? [{ id: 'first-note', field: 'whatTheyDo' as const, value: `The owner’s note about all the photos they sent with these: ${pile.note}` }]
          : []),
      ],
      tone,
      platforms: [...new Set(going.map((c) => c.platform!.key))],
      goOut: { first: longDate(days[0]), last: longDate(days[days.length - 1]) },
      ...(brief ? { brief } : {}),
      ...(batch.replaces
        ? {
            again: true,
            asked: asked![0],
            before: [...new Set(batch.media.flatMap((m) => used.get(m.sum!)?.words || []))],
          }
        : {}),
    };
    const maker = createPhotoPostsMaker();
    // with no photo it could open there is nothing to ask, or pay, for
    const { raw, usages } = photos.some(Boolean)
      ? await this.billed(orgId, PHOTO_POSTS_FEATURE, () => maker.write(input))
      : { raw: {}, usages: [] };
    await this.logUsages(orgId, PHOTO_POSTS_FEATURE, usages);
    const { written, left } = readPosts(
      raw, photos.length, input.platforms, photos.flatMap((photo, i) => (photo ? [] : [String(i + 1)]))
    );
    // a post doesn't say which learned fact it uses, so a price or claim that
    // only one of those has could be about something else
    const backing = input.facts.filter((f) => !isLearnedFact(f));
    const problemsIn = (texts: typeof written) =>
      texts.flatMap((post) =>
        input.platforms.flatMap((platform) => {
          const problem = textProblem(platform, post.texts[platform] || '', backing);
          return problem ? [{ key: post.key, platform, problem }] : [];
        })
      );
    const looks: SeenPhoto[][] = [raw.photos || []];
    if (written.length) {
      // taken back meanwhile: the check would be paid for and thrown away
      if (!(await this._repository.beat(orgId, batch.id, batch.runId))) throw new NotOurs();
      const check = await this.billed(orgId, PHOTO_POSTS_CHECK_FEATURE, () => maker.check(input, written, problemsIn(written)));
      await this.logUsages(orgId, PHOTO_POSTS_CHECK_FEATURE, check.usages);
      looks.push(check.checked.photos || []);
      // only words the checker passed go out: one it left out isn't passed
      for (const post of written) {
        for (const platform of input.platforms) {
          const answers = (check.checked.texts || []).filter((t) => t.key === post.key && t.platform === platform);
          post.texts[platform] = answers.every((t) => t.ok) ? String(answers[0]?.text || '').trim() : '';
        }
      }
      for (const { key, platform, problem } of problemsIn(written)) {
        delete written.find((p) => p.key === key)!.texts[platform];
        this._logger.warn(`Photo posts batch=${batch.id} ${key} ${platform} left out: ${problem}`);
      }
    }
    const idOf = (photo: string) => batch.media[Number(photo) - 1].id;
    const posts: BatchPost[] = written.map((post) => {
      const enough = Object.keys(post.texts).length > 0;
      const reason = enough
        ? holdFor(post.photos, looks, batch.askPeople, asked, waitedFor(post.photos)) || (batch.askAll ? ASKED_REASON : null)
        : [alsoSeen(post.photos, looks, batch.askPeople, waitedFor(post.photos)), GUESS_REASON].filter(Boolean).join(' ');
      return {
        key: post.key,
        photos: post.photos.map(idOf),
        texts: post.texts,
        channels: (enough ? going : []).map((c) => ({
          id: c.id,
          platform: c.platform!.key,
          saveId: randomUUID(),
          postId: null,
          scheduled: false,
          ...(post.texts[c.platform!.key] ? {} : { problem: NO_WORDS }),
        })),
        held: reason ? { reason, question: !enough } : null,
      };
    });
    left.forEach(({ photo, reason, unused }, i) => {
      const { problem } = looked[Number(photo) - 1];
      const again = (isUsed(Number(photo) - 1) && USED_REASON) || (isTwin(Number(photo) - 1) && USE_REASONS.duplicate);
      const quiet = (unused || again) && !problem && !batch.replaces;
      const also = problem ? '' : alsoSeen([photo], looks, batch.askPeople, waitedFor([photo]));
      posts.push({
        key: `p${written.length + i + 1}`,
        photos: [idOf(photo)],
        texts: {},
        channels: [],
        held: { reason: problem || again || [also, reason].filter(Boolean).join(' '), question: true, ...(quiet ? { unused: true } : {}) },
      });
    });
    return { posts, writer: maker.name };
  }

  // The other batches with a photo of this one, by the file itself.
  private async sameFiles({ id, organizationId, media }: StoredBatch) {
    const sums = [...new Set(media.flatMap((m) => m.sum || []))];
    return (await this._repository.withFiles(organizationId, sums)).filter((b) => b.id !== id);
  }

  // The photos already in a post from here, sent, waiting or a draft, where
  // those posts are and what they say. One that failed counts: it may have gone
  // out all the same.
  private async usedBefore(batch: StoredBatch) {
    const { organizationId } = batch;
    const before = await this.sameFiles(batch);
    const inCalendar = new Map(
      (await this._repository.calendarPosts(organizationId, idsOf(before.flatMap((b) => b.posts))))
        .filter((p) => !p.deletedAt)
        .map((p) => [p.id, plain(p.content)])
    );
    // a restart may have kept some from noting what the calendar took
    const unnoted = before.flatMap((b) => b.posts).flatMap((p) => this.toGo(p).filter((c) => !c.postId));
    const taken = new Set(await this._repository.savedAlready(organizationId, unnoted.map((c) => c.saveId)));
    const used: UsedPhotos = new Map();
    for (const b of before) {
      for (const post of b.posts) {
        const there = post.channels.filter((c) => inCalendar.has(c.postId!)).map((c) => ({ on: c.id, text: inCalendar.get(c.postId!)! }));
        for (const c of post.channels.filter((c) => !c.postId && taken.has(c.saveId))) {
          const saved = await this.savedPost(b, post, c);
          if (saved) there.push({ on: c.id, text: plain(saved.content) });
        }
        if (!there.length) continue;
        for (const photo of post.photos) {
          const sum = b.media.find((m) => m.id === photo)?.sum;
          const { on, words } = used.get(sum!) || { on: [], words: [] };
          if (sum) used.set(sum, { on: [...on, ...there.map((t) => t.on)], words: [...words, ...there.map((t) => t.text)] });
        }
      }
    }
    return used;
  }

  // Why photos waited for the owner in earlier piles, by the file itself, as
  // long as they never said yes: sent again with others, they still wait. What
  // was only about our words, the calendar, seeing every post, or faces when
  // they no longer want to be asked, doesn't count.
  private async waitedBefore(batch: StoredBatch) {
    const { askPeople } = batch;
    const settled = [ASKED_REASON, GUESS_REASON, AGAIN_REASON, HELD_AGAIN, ...(askPeople ? [] : [FACE_REASON])];
    const before = await this.sameFiles(batch);
    const waited = new Map<string, string[]>();
    const agreed = new Set<string>();
    for (const b of before) {
      for (const post of b.posts) {
        const reason = post.held?.reason || '';
        const isAboutUs = settled.includes(reason) || post.channels.some((c) => c.problem === reason);
        if (!post.left && !post.agreed && (!reason || isAboutUs || (post.held!.unused && !toldIn([reason], askPeople).length))) continue;
        for (const photo of post.photos) {
          const sum = b.media.find((m) => m.id === photo)?.sum;
          if (!sum || agreed.has(sum)) continue;
          if (post.agreed && !post.left) agreed.add(sum);
          else waited.set(sum, [...(waited.get(sum) || []), reason]);
        }
      }
    }
    return waited;
  }

  // What the owner's month says with each of these photos. The photos carry on
  // without it when that can't be read.
  private inMonths(orgId: string, photos: (Buffer | string | null)[]): Promise<string[][]> {
    return this._monthService.wordsWith(orgId, photos).catch((e) => {
      this._logger.warn(`Could not look for photos in the month org=${orgId}: ${(e as Error)?.message}`);
      return photos.map(() => []);
    });
  }

  // Has a channel these are for had this photo? Another Page never showed it.
  private isOn(channels: string[], used: UsedPhotos, sum?: string) {
    return !!used.get(sum || '')?.on.some((id) => channels.includes(id));
  }

  // What the owner was asked about these photos, the last question first, not
  // that we asked them again.
  private asked(earlier: StoredBatch[], batch: StoredBatch) {
    return earlier.flatMap((b) => this.questionAbout(b, batch)?.held?.reason || []).filter((reason) => reason !== AGAIN_REASON);
  }

  // The next free days for this many posts, after the photo posts already in
  // the calendar when the owner wants fewer than one a day. A day one of their
  // month's posts is waiting to go out on isn't free either.
  private async days({ organizationId, channels, timezone, everyDays }: StoredBatch, count: number, known: OwnChannel[]) {
    if (!count) return [];
    const inMonth = await this.monthDays(organizationId, channels, timezone, known);
    const queued = await this._repository.queued(organizationId, channels, new Date());
    const before = everyDays > 1 ? await this._repository.latest(organizationId, LOOK_BACK) : [];
    const here = before.flatMap((b) => b.posts).map((p) => ({ ...p, channels: p.channels.filter((c) => channels.includes(c.id)) }));
    const taken = (await this._repository.calendarPosts(organizationId, idsOf(here)))
      .filter((p) => !p.deletedAt)
      .map((p) => dayIn(p.publishDate, timezone));
    const next = (posts: typeof queued) =>
      freeDays(count, everyDays, new Set([...inMonth, ...posts.flatMap((p) => outDays(p.publishDate, p.intervalInDays, timezone))]), timezone, new Date(), taken);
    const days = next(queued);
    // posts that repeat every day would leave no day for months
    const soonest = next(queued.filter((p) => !p.intervalInDays));
    return dayjs(days.at(-1)).diff(soonest.at(-1), 'day') > MOST_WAIT ? soonest : days;
  }

  // The days the owner's month is waiting to use on these channels.
  private async monthDays(orgId: string, channels: string[], timezone: string, known: OwnChannel[]) {
    const due = await this._monthService.dueOn(orgId, known.filter((c) => channels.includes(c.id)));
    return due.map((date) => dayIn(date, timezone));
  }

  // The calendar's own words for a post it took on no channel.
  private refused(post: BatchPost) {
    return { reason: this.toGo(post).find((c) => c.problem)?.problem || HELD_AGAIN, question: false };
  }

  // The channels a post still has to go to: one we have no words for never does.
  private toGo(post: BatchPost) {
    return post.channels.filter((c) => !c.scheduled && post.texts[c.platform]);
  }

  // Photos may have been put in a post since these were written or asked
  // about, from a pile sent in another tab, or been left out there.
  private async holdRepeats(batch: StoredBatch, posts: BatchPost[]) {
    const waited = await this.waitedBefore(batch);
    for (const post of posts) {
      const reasons = post.photos.flatMap((id) => waited.get(batch.media.find((m) => m.id === id)?.sum!) || []);
      if (reasons.length && !post.channels.some((c) => c.scheduled)) {
        post.held = { reason: holdFor([], [], batch.askPeople, undefined, reasons)!, question: false };
      }
      // why it waits comes first: a press says then that it was used
      if (!post.held && !post.channels.some((c) => c.scheduled) && (await this.isRepeat(batch, post))) post.held = { reason: USED_REASON, question: false, unused: true };
      if (!post.held) continue;
      // a restart may have kept us from noting that the calendar has it: off it
      // comes, and a yes later is a new save
      await this.takeBack(batch, [post]);
      post.channels.forEach((c) => (c.saveId = randomUUID()));
    }
  }

  // `months`: also in a post of the owner's month, for one that isn't out yet
  private async isRepeat(batch: StoredBatch, post: BatchPost, months = false) {
    const used = await this.usedBefore(batch);
    const to = this.toGo(post).map((c) => c.id);
    const photos = batch.media.filter((m) => post.photos.includes(m.id));
    const isInMonth = async () =>
      months && !post.channels.some((c) => c.scheduled) && (await this.inMonths(batch.organizationId, photos.map((m) => m.path))).some((words) => words.length);
    if (!photos.some((m) => this.isOn(to, used, m.sum)) && !(await isInMonth())) return false;
    // the owner knew, and wants it all the same
    for (let answer = batch; answer.replaces; ) {
      const first = await this._repository.get(batch.organizationId, answer.replaces);
      const asked = first && this.questionAbout(first, answer)?.held?.reason;
      if (!first || asked === USED_REASON || asked?.endsWith(USE_REASONS.duplicate)) return false;
      answer = first;
    }
    return true;
  }

  // A post already on one channel goes out on the others the same day, when
  // that is still to come and they have it free.
  private async sameDay({ organizationId, timezone }: StoredBatch, post: BatchPost, known: OwnChannel[]) {
    const there = (await this._repository.calendarPosts(organizationId, idsOf([post]))).filter((p) => !p.deletedAt);
    if (!there.length) return;
    const to = this.toGo(post).map((c) => c.id);
    const queued = await this._repository.queued(organizationId, to, new Date());
    const today = dayIn(new Date(), timezone);
    const taken = [
      ...queued.flatMap((p) => outDays(p.publishDate, p.intervalInDays, timezone)),
      ...(await this.monthDays(organizationId, to, timezone, known)),
    ];
    return there.map((p) => dayIn(p.publishDate, timezone)).filter((day) => day > today && !taken.includes(day)).sort()[0];
  }

  // Puts posts in the calendar, a day each, on the next days their channels
  // have free. Marks each channel as it goes and never throws for one the
  // calendar refuses.
  private async schedulePosts(batch: StoredBatch, posts: BatchPost[], saved?: () => Promise<void>): Promise<BatchPhoto[]> {
    const orgId = batch.organizationId;
    const waiting = posts.filter((p) => this.toGo(p).length);
    if (!waiting.length) return batch.media;
    const channels = await this.channels(orgId);
    const sameDays = new Map<string, string>();
    for (const post of waiting) {
      const day = await this.sameDay(batch, post, channels);
      if (day) sameDays.set(post.key, day);
    }
    const days = await this.days(batch, waiting.length - sameDays.size, channels);
    for (const post of waiting) {
      const day = sameDays.get(post.key) || days.shift()!;
      for (const channel of this.toGo(post)) {
        delete channel.problem;
        const info = channels.find((c) => c.id === channel.id);
        // a restart, or a save of ours that failed, may have kept us from
        // noting that the calendar has it, whatever became of the channel since.
        // Not sure is no answer: it stops here, for the sweep or another press
        const before = await this.savedPost(batch, post, channel);
        try {
          if (before) Object.assign(channel, { postId: before.id, scheduled: true });
          else if (!info || info.why) {
            throw new HttpException(info ? `${ITS_NAME}: ${info.why}` : 'This channel was removed.', 400);
          }
          const image = before ? [] : await this.images(batch, post, info!.platform?.maxPictures);
          const date = goesOutAt(day, channel.platform, batch.timezone);
          for (let tries = 1; !channel.scheduled; tries++) {
            try {
              channel.postId = await this.toCalendar(batch, post, channel, info!.identifier, image, date);
              channel.scheduled = true;
            } catch (e) {
              // the save id is the same each time, so it is never there twice
              if (isRefusal(e) || tries === SAVE_TRIES) throw e;
              await timer(tries * SAVE_AGAIN_MS);
            }
          }
          await this._repository.joinCopies(orgId, [channel.postId!], post.channels[0].saveId).catch((e) => {
            this._logger.warn(`Photo post ${channel.postId} is not joined to its copies: ${(e as Error)?.message}`);
          });
        } catch (e) {
          channel.problem = isRefusal(e) ? e.message : HELD_AGAIN;
          this._logger.warn(`Photo posts batch=${batch.id} ${post.key} channel=${channel.id} not scheduled: ${(e as Error)?.message}`);
        }
        await saved?.();
      }
      // the calendar has the words now
      if (!this.toGo(post).length) post.texts = {};
    }
    return batch.media;
  }

  private async toCalendar(
    batch: StoredBatch, post: BatchPost, channel: BatchPost['channels'][number], identifier: string,
    image: { id: string; path: string }[], date: Date
  ) {
    const orgId = batch.organizationId;
    const content = captionToHtml(post.texts[channel.platform]!);
    const settings = identifier === SANDBOX_IDENTIFIER ? {} : CAPTION_PLATFORMS.find((p) => p.key === channel.platform)?.postSettings;
    const body = await this._postsService.mapTypeToPost(
      {
        type: 'schedule',
        shortLink: false,
        date: dayjs.utc(date).format('YYYY-MM-DDTHH:mm:ss'),
        tags: [],
        posts: [
          {
            integration: { id: channel.id },
            group: makeId(10),
            calendarSaveId: channel.saveId,
            settings: { __type: identifier, ...settings },
            value: [{ content, delay: 0, image }],
          },
        ],
      } as unknown as CreatePostDto,
      orgId
    );
    const [validation] = await this._postsService.validatePosts(orgId, body.posts);
    if (!validation?.valid || validation.errors !== true || validation.tooLong || validation.emptyContent) {
      throw new HttpException(
        validation?.settingsError || (typeof validation?.errors === 'string' && validation.errors) || HELD_AGAIN, 400
      );
    }
    try {
      const [created] = await this._calendarService.createPost(orgId, body);
      return created.postId as string;
    } catch (e) {
      // it may have been saved all the same: by an earlier try, or before
      // something after the save went wrong
      const saved = await this.savedPost(batch, post, channel);
      if (!saved) throw e;
      return saved.id;
    }
  }

  // The photos as posts carry them: a copy without the camera's details, the
  // right way up and in a shape every feed takes, made only where needed.
  private async images(batch: StoredBatch, post: BatchPost, most?: number) {
    const images: { id: string; path: string }[] = [];
    for (const id of post.photos.slice(0, most)) {
      const photo = batch.media.find((m) => m.id === id)!;
      if (!photo.copy) {
        const original = await this._photoStorage.read(photo.path);
        const { exif, xmp, iptc, orientation = 1, format } = await sharp(original).metadata();
        const clean = await cleanUpload(original);
        const fitted = await fitForPost(clean.jpeg);
        // nothing is kept for a business that has closed its account meanwhile
        const isClosed = async () => (await this._repository.get(batch.organizationId, batch.id).catch(() => batch)) === null;
        if (await isClosed()) throw new NotOurs();
        photo.copy =
          !exif && !xmp && !iptc && orientation === 1 && format === 'jpeg' && fitted.jpeg === clean.jpeg
            ? { id: photo.id, path: photo.path }
            : await this._graphicService.saveToMediaLibrary(batch.organizationId, fitted.jpeg, 'image/jpeg');
        // or in the moment that took
        if (photo.copy.id !== photo.id && (await isClosed())) {
          await this._graphicService.removeFromMediaLibrary(batch.organizationId, photo.copy.id);
          await this._photoStorage.remove(photo.copy.path);
          throw new NotOurs();
        }
      }
      images.push(photo.copy);
    }
    return images;
  }

  private async look({ id, path }: BatchPhoto): Promise<{ jpeg: Buffer | null; whole?: Buffer; problem?: string; sum?: string }> {
    try {
      const original = await this._photoStorage.read(path);
      const image = sharp(original, { limitInputPixels: PHOTO_MAX_PIXELS });
      const { width = 0, height = 0 } = await image.metadata();
      if (Math.min(width, height) < PHOTO_MIN_SIDE) return { jpeg: null, problem: SMALL_REASON };
      const jpeg = await image
        .rotate()
        .resize({ width: LOOK_SIDE, height: LOOK_SIDE, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#FFFFFF' })
        .jpeg({ quality: 80 })
        .toBuffer();
      // in the shape it goes out in, so nobody writes about what is cut off
      return { jpeg: (await fitForPost(jpeg)).jpeg, whole: jpeg, sum: createHash('sha256').update(original).digest('hex') };
    } catch (e) {
      this._logger.warn(`Could not open photo ${id}: ${(e as Error)?.message}`);
      return { jpeg: null, problem: FILE_REASON };
    }
  }

  // The owner's channels, with why one can't be used in plain words.
  private async channels(orgId: string): Promise<OwnChannel[]> {
    const sandbox = isSandboxEnabled();
    const demo = photoPostsMakerName() === 'demo';
    const list = await this._integrationService.getIntegrationsList(orgId);
    return list
      .filter((i) => !i.inBetweenSteps && i.type === 'social' && (sandbox || i.providerIdentifier !== SANDBOX_IDENTIFIER))
      .map((i) => {
        const found = platformOfChannel(i.providerIdentifier);
        const example = demo && i.providerIdentifier !== SANDBOX_IDENTIFIER;
        // none for a channel these posts are never for, whatever becomes of it
        const platform = found?.choose || example ? undefined : found;
        const why = i.disabled
          ? 'Turned off'
          : i.refreshNeeded
          ? 'Needs connecting again'
          : !found || found.choose
          ? 'Post to this one from the calendar'
          : example
          ? 'Not while posts are only examples'
          : null;
        return { id: i.id, name: i.customName || i.name, identifier: i.providerIdentifier, picture: i.picture, platform, why };
      });
  }

  // Which channels posts are for unless the owner says: the last ones chosen,
  // also one that can't be used now, and never one they left out. The first
  // time every real one that works, otherwise the Sandbox.
  private usual(channels: OwnChannel[], last?: string[]) {
    const usable = channels.filter((c) => !c.why);
    const real = usable.filter((c) => c.identifier !== SANDBOX_IDENTIFIER);
    return (last ? channels.filter((c) => c.platform && last.includes(c.id)) : real.length ? real : usable).map((c) => c.id);
  }

  // The profile's facts and, with business learning, what the owner confirmed
  // or turned down. These posts go out over weeks, and one that waited for the
  // owner later still, so nothing that ends.
  private async business(orgId: string): Promise<{ facts: CaptionFact[]; tone: string }> {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    const fields = profile?.fields || {};
    const facts = factsFromProfile(fields as never);
    return { facts: (await this._businessFactService?.forPosts(orgId, facts, null)) ?? facts, tone: toneFromProfile(fields as never) };
  }

  private async assertCanSpend(orgId: string, answer: boolean) {
    const since = new Date(Date.now() - WRITING_MS);
    const { piles, answers } = await this._repository.running(orgId, since);
    // every question of a pile may be answered in one go
    if (answer ? answers >= MAX_BATCH_PHOTOS : piles >= MAX_RUNNING) {
      throw new HttpException('We’re still writing your last photos. Try again in a few minutes.', 429);
    }
    if (photoPostsMakerName() === 'demo') return;
    // without a price the limit below would never be reached
    if ([photoPostsModel(), photoPostsCheckModel()].some((model) => costUsd(model, NO_TOKENS) === null)) {
      this._logger.error('Photo posts are set to a model without a price (ai.pricing.ts)');
      throw new HttpException('We can’t write posts just now. You can still post your photos from the calendar.', 503);
    }
    const spent = await this._repository.spentUsd(
      orgId, [PHOTO_POSTS_FEATURE, PHOTO_POSTS_CHECK_FEATURE], dayjs().subtract(SPEND_DAYS, 'day').toDate()
    );
    if (spent + piles * BATCH_USD + answers * ANSWER_USD + (answer ? ANSWER_USD : BATCH_USD) > customerMaxUsd()) {
      throw new HttpException(
        'You’ve used all the photo posts we can write for now. You can still post your photos from the calendar.', PLAN_LIMIT_STATUS
      );
    }
  }

  // A call that was billed but failed is still logged.
  private async billed<T>(orgId: string, feature: string, call: () => Promise<T>) {
    try {
      return await call();
    } catch (e) {
      if (e instanceof PhotoPostsMakerError) await this.logUsages(orgId, feature, e.usages);
      throw e;
    }
  }

  private async logUsages(orgId: string, feature: string, usages: AiCallUsage[]) {
    for (const usage of usages) await this._aiUsageService.logCall(orgId, feature, usage);
  }

  private async sameBatch(orgId: string, { id, replaces }: PhotoPostsDto, request: string) {
    const batch = await this._repository.byId(id);
    if (!batch) return null;
    if (batch.organizationId !== orgId || batch.request !== request) {
      throw new HttpException('These photos were already sent another way. Please choose them again.', 409);
    }
    // stopped before the question it answers was put aside
    if (batch.state !== OursPhotoBatchState.UNDONE && (await this.firstUndone(batch, replaces?.post))) return this.undo(orgId, id);
    return this.present(batch);
  }

  // Puts aside the question this batch answers, once, so it isn't asked again.
  // Has the batch that asked it been undone?
  private async firstUndone(batch: StoredBatch, key?: string) {
    if (!batch.replaces) return false;
    const first = await this._repository.get(batch.organizationId, batch.replaces);
    const question = key || (first && this.questionAbout(first, batch)?.key);
    if (!first || !question) return first?.state === OursPhotoBatchState.UNDONE;
    return (await this.putAside(batch.organizationId, first.id, question)).state === OursPhotoBatchState.UNDONE;
  }

  private questionAbout({ posts }: StoredBatch, { media }: StoredBatch) {
    return posts.find((p) => p.held && media.every((m) => p.photos.includes(m.id)));
  }

  private async batch(orgId: string, id: string) {
    const batch = await this._repository.get(orgId, id);
    if (!batch) throw new HttpException('We couldn’t find these photos.', 404);
    return batch;
  }

  private waiting(batch: StoredBatch, key: string) {
    const post = batch.posts.find((p) => p.key === key && !p.left);
    if (batch.state !== OursPhotoBatchState.DONE || !post || !(post.held || this.toGo(post).length)) {
      throw new HttpException(CHANGED, 409);
    }
    return post;
  }

  private held(batch: StoredBatch, key: string) {
    const post = this.waiting(batch, key);
    if (!post.held) throw new HttpException(CHANGED, 409);
    return post;
  }

  // The owner doesn't want this one, or has sent its photos again.
  private putAside(orgId: string, id: string, key: string) {
    return this.change(orgId, id, (b) =>
      b.posts.some((p) => p.key === key && p.held && !p.left)
        ? { posts: b.posts.map((p) => (p.key === key ? { ...p, left: true, texts: {} } : p)) }
        : null
    );
  }

  // Reads the batch and changes it, again when something else changed it in
  // between. null: nothing to change.
  private async change(orgId: string, id: string, to: (batch: StoredBatch) => Parameters<PhotoPostsRepository['save']>[2] | null) {
    for (let tries = 0; tries < 20; tries++) {
      const batch = await this.batch(orgId, id);
      const change = to(batch);
      if (!change) return batch;
      if (await this._repository.save(orgId, batch, change)) return { ...batch, ...change } as StoredBatch;
    }
    throw new HttpException(CHANGED, 409);
  }

  private async tell(batch: StoredBatch) {
    const { posts, first } = await this.present(batch);
    const scheduled = posts.filter((p) => !p.held).length;
    // with nothing scheduled, a photo we left out is worth a look too
    const held = posts.filter((p) => p.held && !(scheduled && p.held.unused)).length;
    const link = `${process.env.FRONTEND_URL}/photo-posts?batch=${batch.id}`;
    const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
    const when = first && dayjs(first).tz(batch.timezone);
    await this.notify(
      batch.organizationId,
      'Your photos',
      [
        scheduled && when
          ? `${many(scheduled, 'post is', 'posts are')} scheduled from your photos. The first goes out on ${longDate(when.format('YYYY-MM-DD'))} at ${when.format('HH:mm')}.${held ? '' : ` See them: ${link}`}`
          : '',
        held ? `${many(held, 'post needs', 'posts need')} a quick look from you first: ${link}` : '',
      ]
        .filter(Boolean)
        .join(' ')
    );
  }

  private async notify(orgId: string, subject: string, message: string) {
    if (!message) return;
    await this._notificationService.inAppNotification(orgId, subject, message).catch((e) => {
      this._logger.error(`Could not tell org=${orgId} about their photo posts: ${(e as Error)?.message}`);
    });
  }

  // A batch as every screen shows it. What is in the calendar is read from
  // there, so an edit, a move or a deletion made there shows here too.
  // off: a batch it belongs to was undone, and it should be too.
  private async present(batch: StoredBatch, known?: OwnChannel[], off = batch.state === OursPhotoBatchState.UNDONE) {
    const channels = known || (await this.channels(batch.organizationId));
    const saved = new Map(
      (await this._repository.calendarPosts(batch.organizationId, idsOf(batch.posts))).map((p) => [p.id, p])
    );
    const undone = batch.state === OursPhotoBatchState.UNDONE;
    const answers = await this.answersTo(batch);
    const undoneToo: { gone?: number; still?: number }[] = off ? await Promise.all(answers.map((b) => this.present(b, channels, true))) : [];
    const inAll = (what: 'gone' | 'still') => undoneToo.reduce((sum, b) => sum + (b[what] || 0), 0);
    const finished = batch.state === OursPhotoBatchState.DONE || undone;
    const photoOf = (id: string) => {
      const photo = batch.media.find((m) => m.id === id)!;
      // cropped to fit, where that was needed: what the owner sees is what goes out
      return { id, path: photo.copy?.path || photo.path };
    };
    // those that still go out on any channel, or as they were when none of
    // ours is left
    const photosOf = (post: BatchPost) => {
      const there = post.channels.flatMap((c) => saved.get(c.postId!) || []).filter((p) => !p.deletedAt);
      const toCome = this.toGo(post).length ? this.photosNow(batch, post, there) : [];
      const now = post.photos.filter((id) => {
        const copy = batch.media.find((m) => m.id === id)?.copy?.id;
        return toCome.includes(id) || there.some((row) => picturesOf(row).includes(copy!));
      });
      return now.length ? now : post.photos;
    };
    const nameOf = (id?: string) => channels.find((c) => c.id === id)?.name || 'Removed channel';
    const posts = (finished ? batch.posts : [])
      .filter((p) => !p.left && !(undone && p.held && !p.channels.some((c) => c.postId)))
      .map((post) => ({
        key: post.key,
        photos: photosOf(post).map(photoOf),
        channels: post.channels.map((c) => {
          const row = saved.get(c.postId!);
          const channel = channels.find((x) => x.id === c.id);
          return {
            id: c.id,
            name: nameOf(c.id),
            identifier: channel?.identifier || '',
            postId: row ? row.id : null,
            group: row && !row.deletedAt ? row.group : null,
            date: row ? row.publishDate.toISOString() : null,
            state: !row
              ? post.held ? 'waiting' : 'failed'
              : row.deletedAt ? 'removed' : row.state === 'PUBLISHED' ? 'sent' : row.state === 'ERROR' ? 'failed' : row.state === 'DRAFT' ? 'draft' : 'scheduled',
            problem: row ? null : c.problem?.replace(ITS_NAME, () => nameOf(c.id)) || null,
            text: row ? plain(row.content) : post.texts[c.platform] || '',
          };
        }),
        held: post.held && {
          ...post.held,
          reason: post.held.reason.replace(ITS_NAME, () => nameOf(post.channels.find((c) => c.problem === post.held!.reason)?.id)),
        },
      }));
    const all = posts.flatMap((p) => p.channels);
    const dates = all.filter((c) => c.state === 'scheduled').map((c) => c.date!).sort();
    const failed = batch.state === OursPhotoBatchState.FAILED;
    // to go out later, so not being sent at this moment
    const waits = (p: (typeof posts)[number]) =>
      p.channels.some((c) => {
        const row = saved.get(c.postId!);
        return row && !row.deletedAt && (goesOutAgain(row) || (row.state === 'QUEUE' && row.publishDate > new Date()));
      });
    return {
      id: batch.id,
      organizationId: batch.organizationId,
      state: failed ? ('failed' as const) : undone ? ('undone' as const) : finished ? ('done' as const) : ('writing' as const),
      reason: failed ? FAILED : null,
      demo: batch.writer === 'demo',
      photos: batch.media.length,
      startedAt: batch.createdAt,
      finishedAt: batch.finishedAt,
      first: dates[0] || null,
      posts,
      // days and times in the owner's note that no post mentions
      unsaid: finished && !undone && all.some((c) => c.text) ? unsaid(batch.note, all.map((c) => c.text)) : [],
      replaces: batch.replaces,
      again: answers.filter((b) => b.state !== OursPhotoBatchState.UNDONE).map((b) => b.id),
      // once undone: what had already gone out or was going out just then, and
      // what wouldn't come off the calendar, for "Undo all" to be pressed again
      ...(off
        ? {
            gone: inAll('gone') + posts.filter((p) => !waits(p) && p.channels.some((c) => c.state === 'scheduled' || saved.get(c.postId!)?.state === 'PUBLISHED')).length,
            still: inAll('still') + posts.filter(waits).length,
          }
        : {}),
    };
  }
}
