// OURS: many posts at once. This service only looks: which channels can take
// the posts, which times are free, what is wrong with a post. The owner's
// press saves each post through the calendar's own route (POST /posts), so
// plan and trial limits, channel rules and saved-once are the calendar's.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { countLength } from '@gitroom/helpers/utils/count.length';
import { ValidUrlExtension } from '@gitroom/helpers/utils/valid.url.path';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { channelSuffixes } from '@gitroom/helpers/ours/channel.label';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { platformForProvider } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { captionToHtml } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import {
  isManyPostsEnabled,
  MAX_MANY_POSTS,
  REPEAT_DAYS,
} from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.config';
import type {
  ManyPostsCheckDto,
  ManyPostsFindDto,
  ManyPostsRowDto,
  ManyPostsTimesDto,
} from '@gitroom/nestjs-libraries/ours/many-posts/dtos/many.posts.dto';
import { ManyPostsRepository } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.repository';
import { cleanUpload } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { isSandboxEnabled, SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';

dayjs.extend(utc);
dayjs.extend(timezone);

// upstream's own times for a business that has none (posts.service.ts)
const USUAL_TIMES = [120, 400, 700];
// a post a week for the longest list, and some
const LOOK_AHEAD_DAYS = 800;
// after a year of busy days, a day with a post on it will do
const BUSY_DAYS = 365;
// a day whose own times are all used
const LATER_THAT_DAY = { from: 9 * 60, to: 20 * 60, step: 30 };

const NOT_A_KIND = 'Posts can’t carry this kind of picture. Save it as a JPEG or PNG, then add it here.';

// what Facebook takes, the least of the channels
const MOST_PHOTO_BYTES = 4 * 1024 * 1024;

const STAMP = 'YYYY-MM-DDTHH:mm:00';

const sameWords = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();
const wordsOf = (html: string) => sameWords(stripHtmlValidation('normal', html || '', false, true));
// its letters alone, far quicker to compare than reading a post's HTML
const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const htmlLetters = (html: string) => lettersOf((html || '').replace(/<[^>]*>|&#?\w+;/g, ''));
// a post's pictures as the calendar keeps them, by their ids in the media library
const picturesOf = (image: string | null): string[] => (JSON.parse(image || '[]') || []).map((p: { id: string }) => p.id);
const number = (n: number) => new Intl.NumberFormat('en-GB').format(n);

// A shared Google Drive or Dropbox link opens a page about the file. This is
// the file itself.
export const directLink = (url: string) => {
  const drive = /^https?:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:.*&)?id=|uc\?(?:.*&)?id=)([\w-]+)/.exec(url);
  if (drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  if (/^https?:\/\/(www\.)?dropbox\.com\//.test(url)) {
    const link = new URL(url);
    link.searchParams.delete('dl');
    link.searchParams.set('raw', '1');
    return link.toString();
  }
  return url;
};

@Injectable()
export class ManyPostsService {
  private _logger = new Logger(ManyPostsService.name);

  constructor(
    private _repository: ManyPostsRepository,
    private _integrationService: IntegrationService,
    private _postsService: PostsService,
    private _mediaService: MediaService,
    private _planService: PlanService,
    private _photoStorage: PhotoStorage
  ) {}

  private assertOn() {
    if (!isManyPostsEnabled()) {
      throw new HttpException('Not found', 404);
    }
  }

  async overview(orgId: string) {
    if (!isManyPostsEnabled()) {
      return { on: false as const };
    }
    const [channels, stopped] = await Promise.all([this.channels(orgId), this.stopped(orgId)]);
    const allowance = stopped ? null : await this._planService.allowance(orgId, 'postsScheduled');
    return {
      on: true as const,
      // the business these are for, so a screen showing another never keeps them
      organizationId: orgId,
      most: MAX_MANY_POSTS,
      // what keeps this business from scheduling now, in plain words
      stopped,
      // how many more posts the plan covers now, one for each channel. Only for
      // a word beforehand: the calendar counts each post as it is saved
      room: allowance && Math.max(0, allowance.limit - allowance.used),
      channels,
    };
  }

  private async stopped(orgId: string) {
    try {
      await this._planService.assertActive(orgId);
      return null;
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() < 500) return e.message;
      throw e;
    }
  }

  private async channels(orgId: string) {
    const list = (await this._integrationService.getIntegrationsList(orgId)).filter(
      (i) =>
        !i.inBetweenSteps && i.type === 'social' && (isSandboxEnabled() || i.providerIdentifier !== SANDBOX_IDENTIFIER)
    );
    const suffixes = channelSuffixes(
      list.map((i) => ({ id: i.id, name: i.customName || i.name, identifier: i.providerIdentifier, display: i.profile }))
    );
    return list.map((i) => {
      const platform = platformForProvider(i.providerIdentifier);
      return {
        id: i.id,
        name: i.customName || i.name,
        // what tells it apart from another channel of the same name
        suffix: suffixes.get(i.id) || null,
        identifier: i.providerIdentifier,
        why: i.disabled
          ? 'Turned off'
          : i.refreshNeeded
          ? 'Needs connecting again'
          : !platform && i.providerIdentifier !== SANDBOX_IDENTIFIER
          ? 'Post to this one from the calendar'
          : null,
        // a post without one goes to the other channels
        needsPicture: !!platform?.needsPicture,
        // something the owner picks once for the whole list
        choose: platform?.choose || null,
        settings: { __type: i.providerIdentifier, ...(platform?.postSettings || {}) },
      };
    });
  }

  // A time for each post that has none, in the order of the list. A post with
  // a day takes the first free time that day. The others take the next free
  // times from tomorrow, at the owner's pace, and one with only a time of day
  // goes at that time on the next day it is free. Free means what it means for
  // Create Post: nothing of this business goes out at that very time.
  async times(orgId: string, body: ManyPostsTimesDto, now = new Date()) {
    this.assertOn();
    const tz = body.timezone;
    let clock: Intl.DateTimeFormat;
    try {
      clock = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
      throw new HttpException('We couldn’t tell your time zone. Check your device’s clock settings and try again.', 400);
    }
    const dayOf = (time: number) => clock.format(time);
    const own = await Promise.all(body.channels.map((id) => this._integrationService.findFreeDateTime(orgId, id)));
    const minutes = [...new Set(own.flat())].sort((a, b) => a - b);
    const start = dayjs.utc(now).startOf('day');
    const end = start.add(LOOK_AHEAD_DAYS, 'day');
    const calendar = (await this._repository.usedTimes(orgId, now, end.toDate())).map((d) => d.getTime());
    const listed = body.taken.map((d) => dayjs.utc(d).valueOf());
    const used = new Set([...calendar, ...listed]);
    const busy = new Set([...calendar, ...listed].map(dayOf));
    const free = (time: number) => time > now.getTime() && !used.has(time);
    const take = (time: number) => {
      used.add(time);
      busy.add(dayOf(time));
      return dayjs.utc(time).format(STAMP);
    };
    const timesFrom = function* (from: dayjs.Dayjs) {
      for (let day = from; day.isBefore(end); day = day.add(1, 'day')) {
        for (const minute of minutes.length ? minutes : USUAL_TIMES) yield day.add(minute, 'minute').valueOf();
      }
    };

    const answer: (string | null)[] = body.wants.map(() => null);
    body.wants.forEach((want, i) => {
      if (!want || want.startsWith('T')) return;
      const midnight = dayjs.tz(`${want}T00:00:00`, tz);
      if (!midnight.isValid() || midnight.format('YYYY-MM-DD') !== want || midnight.isAfter(end)) return;
      const tooFar = midnight.add(2, 'day').valueOf();
      for (const time of timesFrom(midnight.utc().startOf('day').subtract(1, 'day'))) {
        if (time > tooFar) break;
        if (dayOf(time) === want && free(time)) {
          answer[i] = take(time);
          return;
        }
      }
      for (let m = LATER_THAT_DAY.from; m <= LATER_THAT_DAY.to; m += LATER_THAT_DAY.step) {
        const clockTime = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const time = dayjs.tz(`${want}T${clockTime}:00`, tz).valueOf();
        if (free(time)) {
          answer[i] = take(time);
          return;
        }
      }
    });

    const today = dayOf(now.getTime());
    const tired = dayOf(start.add(BUSY_DAYS, 'day').valueOf());
    // the first day the pace allows
    let next = '';
    const usual = timesFrom(start);
    const atTime = function* (clockTime: string) {
      for (let day = dayjs.utc(next || today); day.isBefore(end); day = day.add(1, 'day')) {
        yield dayjs.tz(`${day.format('YYYY-MM-DD')}T${clockTime}:00`, tz).valueOf();
      }
    };
    const clocks = new Map([['', usual]]);
    body.wants.forEach((want, i) => {
      if (want && !want.startsWith('T')) return;
      if (!clocks.has(want)) clocks.set(want, atTime(want.slice(1)));
      const coming = clocks.get(want)!;
      for (let step = coming.next(); !step.done; step = coming.next()) {
        const time = step.value as number;
        const day = dayOf(time);
        if (day <= today || day < next || !free(time)) continue;
        if (body.every && busy.has(day) && day < tired) continue;
        answer[i] = take(time);
        if (body.every) next = dayjs.utc(day).add(body.every, 'day').format('YYYY-MM-DD');
        return;
      }
    });
    return { times: answer };
  }

  // What stops each post, for each channel, in words for the owner, and when
  // the same words already go out, or went out, on one of its channels.
  async check(orgId: string, body: ManyPostsCheckDto, now = new Date()) {
    this.assertOn();
    const channels = new Map((await this.channels(orgId)).map((c) => [c.id, c]));
    // the last time each channel has these words
    const before = new Map<string, Date>();
    const asked = [...new Set(body.posts.flatMap((p) => p.channels))];
    const letters = new Set(body.posts.map((p) => lettersOf(p.text)));
    for (const post of await this._repository.wordsSince(orgId, asked, dayjs(now).subtract(REPEAT_DAYS, 'day').toDate(), now)) {
      if (!letters.has(htmlLetters(post.content))) continue;
      // one without words is known by its pictures
      const words = wordsOf(post.content) || picturesOf(post.image).join();
      const key = `${post.integrationId} ${words}`;
      if (words && !before.has(key)) before.set(key, post.publishDate);
    }
    const posts = [];
    for (const post of body.posts) {
      const problems = [];
      for (const id of new Set(post.channels)) {
        const channel = channels.get(id);
        const problem = !channel
          ? 'This channel isn’t connected any more.'
          : channel.why
          ? `${channel.why}.`
          : await this.problem(orgId, post, channel, body.choices?.[id]);
        if (problem) problems.push({ channel: id, problem });
      }
      const words = sameWords(post.text) || post.image.map((p) => p.id).join();
      const already = post.channels.map((id) => before.get(`${id} ${words}`)).find((date) => !!date);
      posts.push({ already: already?.toISOString() || null, problems });
    }
    return { posts };
  }

  private async problem(
    orgId: string,
    post: ManyPostsRowDto,
    channel: Awaited<ReturnType<ManyPostsService['channels']>>[number],
    choice?: string
  ) {
    if (channel.choose && !choice) return `Choose its ${channel.choose.label}.`;
    const platform = platformForProvider(channel.identifier);
    const content = captionToHtml(post.text);
    const [checked] = await this._postsService.validatePosts(orgId, [
      {
        integration: { id: channel.id },
        settings: { ...channel.settings, ...(channel.choose ? { [channel.choose.setting]: choice } : {}) },
        value: [{ content, image: post.image }],
      },
    ]);
    if (checked.emptyContent) return 'It has no words and no picture.';
    if (platform?.needsPicture && !post.image.length) return `${platform.label} needs a picture.`;
    if (checked.tooLong) {
      const length = countLength(channel.identifier, stripHtmlValidation('normal', content, true));
      return `Too long: ${number(length)} characters, and ${platform?.label || 'this channel'} takes ${number(checked.maximumCharacters)}.`;
    }
    if (!checked.valid) return checked.settingsError || 'This channel can’t take it as it is.';
    return checked.errors === true ? null : checked.errors;
  }

  // A picture the owner's sheet links to, kept in their media library.
  async picture(orgId: string, url: string) {
    this.assertOn();
    await this._planService.assertActive(orgId);
    try {
      const media = await this._mediaService.uploadFromUrl(orgId, directLink(url));
      // the media library keeps kinds of picture that no post can carry
      if (!new ValidUrlExtension().validate(media.path, null)) {
        await this._mediaService.deleteMedia(orgId, media.id);
        throw new HttpException(NOT_A_KIND, 400);
      }
      return await this.smaller(orgId, { id: media.id, name: media.name, path: media.path });
    } catch (e) {
      if (!(e instanceof HttpException) || e.getStatus() >= 500) {
        this._logger.warn(`A linked picture could not be kept: ${(e as Error)?.message}`);
      }
      if (e instanceof HttpException && e.message === NOT_A_KIND) throw e;
      const large = e instanceof HttpException && /too large/i.test(e.message);
      throw new HttpException(
        large
          ? 'This picture is too large. Pictures can be up to 10 MB.'
          : 'We couldn’t get a picture from this link. Check that anyone can open it, or add the picture here.',
        400
      );
    }
  }

  // A photo larger than some channels take, as a smaller copy. One that can't
  // be made smaller stays as it is.
  private async smaller(orgId: string, { id, name, path }: { id: string; name: string; path: string }) {
    if (!/\.(jpe?g|png|webp)$/i.test(path)) return { id, path };
    try {
      const photo = await this._photoStorage.read(path);
      if (photo.length <= MOST_PHOTO_BYTES) return { id, path };
      const { jpeg } = await cleanUpload(photo);
      const copy = await this._mediaService.saveFile(orgId, name.replace(/\.[^.]*$/, '.jpg'), await this._photoStorage.store(jpeg));
      await this._mediaService.deleteMedia(orgId, id);
      return { id: copy.id, path: copy.path };
    } catch (e) {
      this._logger.warn(`A linked photo could not be made smaller: ${(e as Error)?.message}`);
      return { id, path };
    }
  }

  // What became of a save whose answer got lost on the way: whether it was
  // kept, and the post it made, so "Undo all" covers it too.
  async find(orgId: string, body: ManyPostsFindDto) {
    this.assertOn();
    if (!(await this._repository.isSaved(orgId, body.channel, body.saveId))) {
      return { organizationId: orgId, saved: false, id: null };
    }
    const posts = await this._repository.savedAt(
      orgId, body.channel, dayjs.utc(body.date).toDate(), dayjs().subtract(1, 'day').toDate()
    );
    // only one that can't be mistaken: "Undo all" would take another post off
    const same = posts.filter((p) => wordsOf(p.content) === sameWords(body.text) && picturesOf(p.image).join() === body.pictures.join());
    return { organizationId: orgId, saved: true, id: same.length === 1 ? same[0].id : null };
  }

  // Takes posts off the calendar again. Answers which had gone out already, or
  // are on their way, and which are still there because something went wrong.
  async undo(orgId: string, ids: string[]) {
    this.assertOn();
    const gone: string[] = [];
    const left: string[] = [];
    for (const id of new Set(ids)) {
      // just before its turn: the ones before it take a while, and it may go out
      const post = await this._repository.root(orgId, id);
      if (!post) left.push(id);
      else if (post.deletedAt) continue;
      // the owner made it repeat since, so it isn't over once it has gone out
      else if (post.state === 'PUBLISHED' && !post.intervalInDays) gone.push(id);
      else {
        try {
          // nothing was removed: it was saved again meanwhile, in a group of its own
          if (!('id' in (await this._postsService.deletePost(orgId, post.group)))) left.push(id);
          // it won't go out again, and the owner still hears that it did
          else if (post.state === 'PUBLISHED') gone.push(id);
          // it went out in that very moment: the calendar keeps it
          else if (!post.intervalInDays && (await this._repository.keepSent(orgId, id, post.group))) gone.push(id);
        } catch (e) {
          // refused while it is being sent (publishing/post.send.ts)
          if (e instanceof HttpException && (e.getResponse() as { postSending?: boolean })?.postSending) {
            (post.intervalInDays ? left : gone).push(id);
            continue;
          }
          this._logger.error(`Post ${id} could not be undone: ${(e as Error)?.message}`);
          left.push(id);
        }
      }
    }
    // in a free trial with a limit on posts, those taken off no longer count. Also
    // those already off: the try before may not have got this far
    await this._planService.giveBackUndone(orgId, ids);
    return { organizationId: orgId, gone, left };
  }
}
