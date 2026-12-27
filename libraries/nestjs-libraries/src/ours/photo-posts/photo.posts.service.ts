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
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { AiCallUsage, AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  factsFromProfile,
  hasEnoughToWrite,
  longDate,
  toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { captionToHtml } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { cleanUpload, fitForPost } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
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
  BATCH_USD,
  BatchPhoto,
  BatchPost,
  customerMaxUsd,
  dayIn,
  FILE_REASON,
  freeDays,
  goesOutAt,
  GUESS_REASON,
  holdFor,
  isPhotoPostsEnabled,
  isTimezone,
  MAX_BATCH_PHOTOS,
  NOTE_MAX,
  platformOfChannel,
  readPosts,
  SeenPhoto,
  SPEND_DAYS,
  textProblem,
} from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';

export const PHOTO_POSTS_FEATURE = 'photo-posts';
export const PHOTO_POSTS_CHECK_FEATURE = 'photo-posts-check';

const MINUTE = 60 * 1000;
// a run says it is alive every minute, so one this quiet has stopped
const STOPPED_AFTER_MS = 3 * MINUTE;
// each try at writing is a billed call
const MAX_TRIES = 3;
const MAX_RUNNING = 3;
const RECENT = 6;
// large enough to read a number plate by, small enough to cost little: a 4:3
// photo is 972 tokens
const LOOK_SIDE = 1008;

const HELD_AGAIN = 'We couldn’t schedule this one. Please try again.';
const FAILED = 'We couldn’t write your posts, so nothing was scheduled. Please try again.';
const CHANGED = 'These posts changed a moment ago. Please check them and try again.';

export const photoPostsMakerName = (): PhotoPostsMaker['name'] => (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo');
export const createPhotoPostsMaker = (): PhotoPostsMaker =>
  photoPostsMakerName() === 'anthropic' ? new AnthropicPhotoPostsMaker() : new DemoPhotoPostsMaker();

// The run was undone, or another worker has it: stop, and say nothing.
class NotOurs extends Error {}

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

const idsOf = (posts: BatchPost[]) => posts.flatMap((p) => p.channels.flatMap((c) => (c.postId ? [c.postId] : [])));

const requestOf = (body: PhotoPostsDto) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        body.media.map((m) => m.id), (body.note || '').trim(), (body.about || '').trim(), body.timezone,
        body.channels ? [...body.channels].sort() : null, body.everyDays ?? null, body.askPeople ?? null,
        body.replaces ? [body.replaces.batch, body.replaces.post] : null,
      ])
    )
    .digest('hex');

@Injectable()
export class PhotoPostsService implements OnApplicationBootstrap, OnModuleDestroy {
  private _logger = new Logger(PhotoPostsService.name);
  private _timer?: NodeJS.Timeout;
  // one batch of a business at a time here, so each sees the days the last took
  private _runs = new Map<string, Promise<void>>();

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
    private _notificationService: NotificationService
  ) {}

  onApplicationBootstrap() {
    if (!isPhotoPostsEnabled()) return;
    this._timer = setInterval(() => void this.sweep(), MINUTE);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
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
    const [batches, channels, { facts }] = await Promise.all([
      this._repository.latest(orgId, RECENT),
      this.channels(orgId),
      this.business(orgId),
    ]);
    const last = batches[0];
    const about = batches.find((b) => b.about)?.about;
    const chosen = this.usual(channels, last?.channels);
    return {
      on: true as const,
      // the business these are for, so a screen showing another never keeps them
      organizationId: orgId,
      demo: photoPostsMakerName() === 'demo',
      most: MAX_BATCH_PHOTOS,
      noteMax: NOTE_MAX,
      about: hasEnoughToWrite(facts) || about ? null : { question: 'What does your business do?', max: ABOUT_MAX },
      channels: channels.map(({ id, name, identifier, picture, why }) => ({
        id, name, identifier, picture, why, chosen: chosen.includes(id),
      })),
      everyDays: last?.everyDays ?? 1,
      askPeople: last?.askPeople ?? true,
      batches: await Promise.all(batches.map(async (batch) => {
        const { posts, photos, first, state, finishedAt } = await this.present(batch, channels);
        return {
          id: batch.id,
          state,
          startedAt: batch.createdAt,
          finishedAt,
          photos,
          posts: posts.filter((p) => !p.held).length,
          needsYou: posts.filter((p) => p.held).length,
          first,
        };
      })),
    };
  }

  async start(orgId: string, userId: string, body: PhotoPostsDto) {
    this.assertOn();
    const request = requestOf(body);
    const before = await this.sameBatch(orgId, body.id, request);
    if (before) return before;

    if (!isTimezone(body.timezone)) {
      throw new HttpException('We couldn’t tell your time zone. Check your device’s clock settings and try again.', 400);
    }
    await this._planService.assertActive(orgId);
    const channels = await this.channels(orgId);
    const chosen = body.channels || this.usual(channels, (await this._repository.latest(orgId, 1))[0]?.channels);
    if (!chosen.length) {
      throw new HttpException('Connect a channel first, then your photos have somewhere to go.', 400);
    }
    if (chosen.some((id) => !channels.some((c) => c.id === id && !c.why))) {
      throw new HttpException('One of your channels can’t take these posts now. Check your channels and try again.', 400);
    }
    const about = (body.about || '').trim() || null;
    const [{ facts }, recent] = await Promise.all([this.business(orgId), this._repository.latest(orgId, RECENT)]);
    // said once, and then remembered
    const known = about || recent.find((b) => b.about)?.about || null;
    if (!known && !hasEnoughToWrite(facts)) {
      throw new HttpException('Tell us what your business does first, in a few words.', 400);
    }
    const ids = [...new Set(body.media.map((m) => m.id))];
    const found = new Map((await this._repository.photos(orgId, ids)).map((m) => [m.id, m]));
    if (ids.some((id) => !found.has(id))) {
      throw new HttpException('One of your photos didn’t arrive. Please add it again.', 400);
    }
    await this.assertCanSpend(orgId);

    const runId = randomUUID();
    const batch = await this._repository.create(orgId, {
      id: body.id,
      approvedBy: userId,
      request,
      timezone: body.timezone,
      note: (body.note || '').trim() || null,
      about: known,
      everyDays: body.everyDays ?? 1,
      askPeople: body.askPeople ?? true,
      channels: chosen,
      media: ids.map((id) => found.get(id)!),
      runId,
    });
    // the same request twice at once: the other one is making it
    if (!batch) return (await this.sameBatch(orgId, body.id, request))!;
    if (body.replaces) await this.putAside(orgId, body.replaces);
    this.startRun(orgId, batch.id, runId, !!body.replaces);
    return this.present(batch, channels);
  }

  async get(orgId: string, id: string) {
    this.assertOn();
    return this.present(await this.batch(orgId, id));
  }

  // Every post of the batch that hasn't gone out comes off the calendar, and
  // a batch still being written stops.
  async undo(orgId: string, id: string) {
    this.assertOn();
    const batch = await this.change(orgId, id, (b) => (b.state === OursPhotoBatchState.UNDONE ? null : { state: OursPhotoBatchState.UNDONE, finishedAt: b.finishedAt || new Date() }));
    await this.takeBack(orgId, batch.posts);
    return this.present(batch);
  }

  private async takeBack(organizationId: string, posts: BatchPost[]) {
    for (const post of await this._repository.calendarPosts(organizationId, idsOf(posts))) {
      if (post.deletedAt || post.state !== 'QUEUE') continue;
      // refused while it is being sent: it counts as gone
      await this._postsService.deletePost(organizationId, post.group).catch((e) => {
        this._logger.warn(`Photo post ${post.id} could not be undone: ${(e as Error)?.message}`);
      });
    }
  }

  // The owner is happy with a post that waited for them, or tries one again
  // that the calendar refused.
  async schedule(orgId: string, id: string, key: string) {
    this.assertOn();
    const batch = await this.batch(orgId, id);
    const post = this.waiting(batch, key);
    if (post.held?.question) {
      throw new HttpException('Add a few words about this one first.', 400);
    }
    await this._planService.assertActive(orgId);
    const media = await this.schedulePosts(batch, [post]);
    if (post.channels.some((c) => c.scheduled)) post.held = null;
    // only this post, whatever happened to the others meanwhile
    const saved = await this.change(orgId, id, (b) =>
      b.state === OursPhotoBatchState.DONE
        ? { posts: b.posts.map((p) => (p.key === key ? post : p)), media: b.media.map((m) => ({ ...media.find((x) => x.id === m.id), ...m })) }
        : null
    );
    // undone meanwhile
    if (saved.state !== OursPhotoBatchState.DONE) {
      await this.takeBack(orgId, [post]);
      return this.undo(orgId, id);
    }
    return this.present(saved);
  }

  async leave(orgId: string, id: string, key: string) {
    this.assertOn();
    this.waiting(await this.batch(orgId, id), key);
    await this.putAside(orgId, { batch: id, post: key });
    return this.get(orgId, id);
  }

  // Never throws. Takes over the batches a restart left half done.
  async sweep() {
    try {
      for (const { id, organizationId, runId } of await this._repository.stopped(new Date(Date.now() - STOPPED_AFTER_MS))) {
        const mine = randomUUID();
        if (await this._repository.takeOver(organizationId, id, runId, mine)) this.startRun(organizationId, id, mine);
      }
    } catch (e) {
      this._logger.error(`Could not look for unfinished photo posts: ${(e as Error)?.message}`);
    }
  }

  private startRun(orgId: string, id: string, runId: string, again = false) {
    const run = (this._runs.get(orgId) || Promise.resolve()).then(() => this.run(orgId, id, runId, again));
    this._runs.set(orgId, run);
    void run.finally(() => {
      if (this._runs.get(orgId) === run) this._runs.delete(orgId);
    });
  }

  // Never throws.
  private async run(orgId: string, id: string, runId: string, again: boolean) {
    const alive = setInterval(() => void this._repository.beat(orgId, id, runId).catch(() => {}), MINUTE);
    alive.unref();
    let batch: StoredBatch | undefined;
    try {
      if (!(await this._repository.beat(orgId, id, runId))) return;
      batch = await this.batch(orgId, id);
      if (batch.state === OursPhotoBatchState.WRITING) {
        if (batch.attempts > MAX_TRIES) throw new Error('it stopped too many times');
        const { posts, writer } = await this.write(batch, again);
        await this.saveRun(batch, runId, { state: OursPhotoBatchState.SCHEDULING, posts, writer });
      }
      const ready = batch.posts.filter((p) => !p.held);
      await this.schedulePosts(batch, ready, () => this.saveRun(batch, runId, { posts: batch.posts, media: batch.media }));
      for (const post of ready) {
        if (!post.channels.some((c) => c.scheduled)) {
          post.held = { reason: post.channels.find((c) => c.problem)?.problem || HELD_AGAIN, question: false };
        }
      }
      await this.saveRun(batch, runId, { state: OursPhotoBatchState.DONE, posts: batch.posts, media: batch.media, finishedAt: new Date() });
      await this.tell(batch);
    } catch (e) {
      const now = await this._repository.get(orgId, id).catch(() => null);
      if (e instanceof NotOurs) {
        // undone while a post was on its way into the calendar
        if (now?.state === OursPhotoBatchState.UNDONE) await this.takeBack(orgId, batch!.posts).catch(() => {});
        return;
      }
      this._logger.error(`Photo posts batch=${id} org=${orgId} failed: ${(e as Error)?.message}`);
      // once anything may be in the calendar, the sweep carries on with it
      if (now?.state !== OursPhotoBatchState.WRITING) return;
      const failed = await this._repository
        .saveRun(orgId, id, runId, { state: OursPhotoBatchState.FAILED, finishedAt: new Date() })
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

  private async write(batch: StoredBatch, again: boolean): Promise<{ posts: BatchPost[]; writer: string }> {
    const orgId = batch.organizationId;
    const [{ facts, tone }, brief, channels] = await Promise.all([
      this.business(orgId),
      this._brandMemoryService.brief(orgId),
      this.channels(orgId),
    ]);
    const photos = await Promise.all(batch.media.map((m) => this.look(m)));
    const going = channels.filter((c) => batch.channels.includes(c.id) && c.platform);
    const input: PhotoPostsInput = {
      photos,
      facts: [
        ...facts,
        ...(batch.about ? [{ id: 'about', field: 'whatTheyDo' as const, value: batch.about }] : []),
        ...(batch.note ? [{ id: 'note', field: 'whatTheyDo' as const, value: `The owner’s note about these photos: ${batch.note}` }] : []),
      ],
      tone,
      platforms: [...new Set(going.map((c) => c.platform!.key))],
      ...(brief ? { brief } : {}),
      ...(again ? { again } : {}),
    };
    const maker = createPhotoPostsMaker();
    const { raw, usages } = await this.billed(orgId, PHOTO_POSTS_FEATURE, () => maker.write(input));
    await this.logUsages(orgId, PHOTO_POSTS_FEATURE, usages);
    const { written, left } = readPosts(raw, photos.length, input.platforms);
    const problemsIn = (texts: typeof written) =>
      texts.flatMap((post) =>
        input.platforms.flatMap((platform) => {
          const problem = textProblem(platform, post.texts[platform] || '', input.facts);
          return problem ? [{ key: post.key, platform, problem }] : [];
        })
      );
    let seen: SeenPhoto[] = raw.photos || [];
    if (written.length) {
      const check = await this.billed(orgId, PHOTO_POSTS_CHECK_FEATURE, () => maker.check(input, written, problemsIn(written)));
      await this.logUsages(orgId, PHOTO_POSTS_CHECK_FEATURE, check.usages);
      seen = [...seen, ...(check.checked.photos || [])];
      // only words the checker passed go out: one it left out isn't passed
      for (const post of written) {
        for (const platform of input.platforms) {
          const passed = (check.checked.texts || []).find((t) => t.key === post.key && t.platform === platform && t.ok);
          post.texts[platform] = String(passed?.text || '').trim();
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
      const reason = enough ? holdFor(post.photos, seen, batch.askPeople) : GUESS_REASON;
      return {
        key: post.key,
        photos: post.photos.map(idOf),
        texts: post.texts,
        channels: going
          .filter((c) => post.texts[c.platform!.key])
          .map((c) => ({ id: c.id, platform: c.platform!.key, saveId: randomUUID(), postId: null, scheduled: false })),
        held: reason ? { reason, question: !enough } : null,
      };
    });
    left.forEach(({ photo, reason }, i) =>
      posts.push({
        key: `p${written.length + i + 1}`,
        photos: [idOf(photo)],
        texts: {},
        channels: [],
        held: { reason: photos[Number(photo) - 1] ? reason : FILE_REASON, question: true },
      })
    );
    return { posts, writer: maker.name };
  }

  // Puts posts in the calendar, a day each, on the next days their channels
  // have free. Marks each channel as it goes and never throws for one the
  // calendar refuses.
  private async schedulePosts(batch: StoredBatch, posts: BatchPost[], saved?: () => Promise<void>): Promise<BatchPhoto[]> {
    const orgId = batch.organizationId;
    const waiting = posts.filter((p) => p.channels.some((c) => !c.scheduled));
    if (!waiting.length) return batch.media;
    const channels = await this.channels(orgId);
    const queued = await this._repository.queued(orgId, batch.channels, new Date());
    const busy = new Set(queued.map((p) => dayIn(p.publishDate, batch.timezone)));
    const days = freeDays(waiting.length, batch.everyDays, busy, batch.timezone);
    for (const [i, post] of waiting.entries()) {
      for (const channel of post.channels) {
        if (channel.scheduled) continue;
        delete channel.problem;
        const info = channels.find((c) => c.id === channel.id);
        try {
          if (!info || info.why) {
            throw new HttpException(info ? `${info.name}: ${info.why}` : 'This channel was removed.', 400);
          }
          const image = await this.images(batch, post, info.platform?.maxPictures);
          const date = goesOutAt(days[i], channel.platform, batch.timezone);
          channel.postId = await this.toCalendar(batch, post, channel, info.identifier, image, date);
          channel.scheduled = true;
        } catch (e) {
          const refused = e instanceof HttpException && e.getStatus() < 500;
          channel.problem = refused ? e.message : HELD_AGAIN;
          this._logger.warn(`Photo posts batch=${batch.id} ${post.key} channel=${channel.id} not scheduled: ${(e as Error)?.message}`);
        }
        await saved?.();
      }
      // the calendar has the words now
      if (post.channels.every((c) => c.scheduled)) post.texts = {};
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
      const saved = await this._repository.savedPost(orgId, channel.id, content, batch.createdAt, idsOf(batch.posts));
      if (!saved) throw e;
      return saved;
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
        const { exif, orientation = 1, format } = await sharp(original).metadata();
        const clean = await cleanUpload(original);
        const fitted = await fitForPost(clean.jpeg);
        photo.copy =
          !exif && orientation === 1 && format === 'jpeg' && fitted.jpeg === clean.jpeg
            ? { id: photo.id, path: photo.path }
            : await this._graphicService.saveToMediaLibrary(batch.organizationId, fitted.jpeg, 'image/jpeg');
      }
      images.push(photo.copy);
    }
    return images;
  }

  private async look({ id, path }: BatchPhoto) {
    try {
      return await sharp(await this._photoStorage.read(path), { limitInputPixels: 80_000_000 })
        .rotate()
        .resize({ width: LOOK_SIDE, height: LOOK_SIDE, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#FFFFFF' })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch (e) {
      this._logger.warn(`Could not open photo ${id}: ${(e as Error)?.message}`);
      return null;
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
        const platform = platformOfChannel(i.providerIdentifier);
        const why = i.disabled
          ? 'Turned off'
          : i.refreshNeeded
          ? 'Needs connecting again'
          : !platform || platform.choose
          ? 'Post to this one from the calendar'
          : demo && i.providerIdentifier !== SANDBOX_IDENTIFIER
          ? 'Not while posts are only examples'
          : null;
        return { id: i.id, name: i.customName || i.name, identifier: i.providerIdentifier, picture: i.picture, platform, why };
      });
  }

  // Which channels posts go to unless the owner says: the last ones chosen
  // that still work, otherwise every real one, otherwise the Sandbox.
  private usual(channels: OwnChannel[], last: string[] = []) {
    const usable = channels.filter((c) => !c.why);
    const again = usable.filter((c) => last.includes(c.id));
    const real = usable.filter((c) => c.identifier !== SANDBOX_IDENTIFIER);
    return (again.length ? again : real.length ? real : usable).map((c) => c.id);
  }

  private async business(orgId: string): Promise<{ facts: CaptionFact[]; tone: string }> {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    const fields = profile?.fields || {};
    return { facts: factsFromProfile(fields as never), tone: toneFromProfile(fields as never) };
  }

  private async assertCanSpend(orgId: string) {
    const running = await this._repository.running(orgId);
    if (running >= MAX_RUNNING) {
      throw new HttpException('We’re still writing your last photos. Try again in a few minutes.', 429);
    }
    if (photoPostsMakerName() === 'demo') return;
    const spent = await this._repository.spentUsd(
      orgId, [PHOTO_POSTS_FEATURE, PHOTO_POSTS_CHECK_FEATURE], dayjs().subtract(SPEND_DAYS, 'day').toDate()
    );
    if (spent + (running + 1) * BATCH_USD > customerMaxUsd()) {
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

  private async sameBatch(orgId: string, id: string, request: string) {
    const batch = await this._repository.byId(id);
    if (!batch) return null;
    if (batch.organizationId !== orgId || batch.request !== request) {
      throw new HttpException('These photos were already sent another way. Please choose them again.', 409);
    }
    return this.present(batch);
  }

  private async batch(orgId: string, id: string) {
    const batch = await this._repository.get(orgId, id);
    if (!batch) throw new HttpException('We couldn’t find these photos.', 404);
    return batch;
  }

  private waiting(batch: StoredBatch, key: string) {
    const post = batch.posts.find((p) => p.key === key && !p.left);
    if (batch.state !== OursPhotoBatchState.DONE || !post || !(post.held || post.channels.some((c) => !c.scheduled))) {
      throw new HttpException(CHANGED, 409);
    }
    return post;
  }

  // The owner doesn't want this one, or has sent its photos again.
  private async putAside(orgId: string, { batch: id, post: key }: { batch: string; post: string }) {
    await this.change(orgId, id, (b) =>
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
    const held = posts.length - scheduled;
    const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
    const when = first && dayjs(first).tz(batch.timezone);
    await this.notify(
      batch.organizationId,
      'Your photos',
      [
        scheduled && when
          ? `${many(scheduled, 'post is', 'posts are')} scheduled from your photos. The first goes out on ${longDate(when.format('YYYY-MM-DD'))} at ${when.format('HH:mm')}.`
          : '',
        held ? `${many(held, 'post needs', 'posts need')} a quick look from you first.` : '',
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
  private async present(batch: StoredBatch, known?: OwnChannel[]) {
    const channels = known || (await this.channels(batch.organizationId));
    const saved = new Map(
      (await this._repository.calendarPosts(batch.organizationId, idsOf(batch.posts))).map((p) => [p.id, p])
    );
    const undone = batch.state === OursPhotoBatchState.UNDONE;
    const finished = batch.state === OursPhotoBatchState.DONE || undone;
    const photoOf = (id: string) => {
      const photo = batch.media.find((m) => m.id === id)!;
      return { id, path: photo.path };
    };
    const posts = (finished ? batch.posts : [])
      .filter((p) => !p.left && !(undone && p.held))
      .map((post) => ({
        key: post.key,
        photos: post.photos.map(photoOf),
        channels: post.channels.map((c) => {
          const row = saved.get(c.postId!);
          const channel = channels.find((x) => x.id === c.id);
          return {
            id: c.id,
            name: channel?.name || 'Removed channel',
            identifier: channel?.identifier || '',
            postId: row ? row.id : null,
            group: row && !row.deletedAt ? row.group : null,
            date: row ? row.publishDate.toISOString() : null,
            state: !row
              ? post.held ? 'waiting' : 'failed'
              : row.deletedAt ? 'removed' : row.state === 'PUBLISHED' ? 'sent' : row.state === 'ERROR' ? 'failed' : row.state === 'DRAFT' ? 'draft' : 'scheduled',
            problem: row ? null : c.problem || null,
            text: row ? plain(row.content) : post.texts[c.platform] || '',
          };
        }),
        held: post.held,
      }));
    const all = posts.flatMap((p) => p.channels);
    const dates = all.filter((c) => c.state === 'scheduled').map((c) => c.date!).sort();
    const failed = batch.state === OursPhotoBatchState.FAILED;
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
      // once undone, what had already gone out, or was going out just then
      ...(undone ? { gone: posts.filter((p) => p.channels.some((c) => c.state === 'sent' || c.state === 'scheduled')).length } : {}),
    };
  }
}
