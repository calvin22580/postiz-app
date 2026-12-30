// OURS: the picture or video a hands-off month's post goes out with, made from
// the cards in the month's plan with the business's own name, colour and logo.
// Like the weekly graphics, it is made when it is asked for, so it always
// matches the profile and brand kit as they are, and says which ones it used.
import { createHash } from 'node:crypto';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { CaptionPlatform } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { BrandKitRepository } from '@gitroom/nestjs-libraries/ours/graphics/brand.kit.repository';
import { DEFAULT_BRAND_COLOUR, GRAPHIC_SIZES } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { MonthRepository } from '@gitroom/nestjs-libraries/ours/month/month.repository';
import { cardsOf, Month, MonthIdea, trialApprovesTo } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { drawCard, flatten, ideaPicture, MediaInput, mediaOf, VIDEO_SIZE } from '@gitroom/nestjs-libraries/ours/month/month.card';
import { ideaVideo } from '@gitroom/nestjs-libraries/ours/month/month.video';

// Finished videos kept for the next channel the same idea goes to. One is
// about a megabyte, and takes as many seconds to make as it runs.
const VIDEOS_KEPT = 8;
// A request gives up waiting before the servers in front of it would. The
// video goes on being made, and is kept for whoever asks next.
const WAIT_MS = 40_000;

const photosIn = (ideas: MonthIdea[]) => [...new Set(ideas.flatMap(cardsOf).map((c) => c.photoId).filter(Boolean))];
// Which versions of the owner's photos an idea is made with, one that is gone
// included; empty for an idea that uses none. Short, because it is part of the
// post's version, which an approval sends back.
const photoStamp = (idea: MonthIdea, photos: { id: string; version: string }[]) => {
  const used = photosIn([idea]);
  return used.length
    ? createHash('sha256').update(used.map((id) => photos.find((p) => p.id === id)?.version ?? '-').join('\n')).digest('hex').slice(0, 10)
    : '';
};

// Our own trouble, over in a while: the same approval can work later.
export class TryAgain extends HttpException {
  constructor(message: string) {
    super(message, 400);
  }
}

export class VideoNotReady extends TryAgain {
  constructor() {
    super('We’re still making this post’s video. Approve it again in a minute.');
  }
}

@Injectable()
export class MonthMediaService {
  private _logger = new Logger(MonthMediaService.name);
  private _videos = new Map<string, Promise<Buffer | null>>();
  // the ones no longer being made, oldest first
  private _finished: string[] = [];
  private _last: Promise<unknown> = Promise.resolve();

  constructor(
    private _monthRepository: MonthRepository,
    private _businessProfileService: BusinessProfileService,
    private _brandKitRepository: BrandKitRepository,
    private _photoService: PhotoService
  ) {}

  // By idea, for a month's posts: they change with the photos they use.
  async photoStamps(orgId: string, monthId: string) {
    const ideas = ((await this._monthRepository.getMonth(orgId, monthId))?.plan as unknown as Month | null)?.ideas || [];
    const photos = await this._photoService.chosen(orgId, photosIn(ideas));
    return new Map(ideas.map((idea) => [idea.id, photoStamp(idea, photos)]));
  }

  // The last day whose posts can be approved in a free trial, in the time zone
  // the month was planned in.
  async trialApprovesTo(orgId: string, monthId: string) {
    const month = await this._monthRepository.getMonth(orgId, monthId);
    return month && { day: trialApprovesTo(month.monthStart), timezone: month.timezone };
  }

  // still: a video's first scene, for a list of posts. Null for a post of
  // words alone, or when its idea is no longer there.
  async render(orgId: string, draft: { weekId: string; monthIdea: string | null; platform: string }, still = false) {
    const [stored, { profile }, kit] = await Promise.all([
      this._monthRepository.getMonth(orgId, draft.weekId),
      this._businessProfileService.getProfile(orgId),
      this._brandKitRepository.getKit(orgId, true),
    ]);
    const month = stored?.plan as unknown as Month | null;
    const idea = month?.ideas.find((i) => i.id === draft.monthIdea);
    if (!month || !idea || idea.format === 'text' || !profile) {
      return null;
    }
    // a photo that is still there but can't be read fails, rather than
    // quietly posting something else
    const photos = await this._photoService.chosen(orgId, photosIn([idea]));
    const input: MediaInput = {
      month,
      idea,
      photos: new Map(await Promise.all(photos.map(async (p): Promise<[string, Buffer]> => [p.id, await p.read()]))),
      brand: {
        name: (profile.fields as ProfileFields).businessName?.claims?.[0]?.value || '',
        colour: kit?.colour || DEFAULT_BRAND_COLOUR,
        logo: kit?.logo ? Buffer.from(kit.logo) : null,
      },
    };
    const stamp = photoStamp(idea, photos);
    const drawnFrom = { profile: profile.updatedAt, brandKit: kit?.updatedAt ?? null, photos: new Map([[idea.id, stamp]]) };
    const madeWithAi = photos.some((p) => p.madeWithAi);
    if (idea.format === 'picture') {
      const image = await ideaPicture({ ...input, ...GRAPHIC_SIZES[draft.platform as CaptionPlatform] });
      return image && { image, mime: 'image/png', drawnFrom, madeWithAi };
    }
    if (still) {
      const { width, height, top, bottom } = VIDEO_SIZE;
      const [scene] = idea.scenes;
      const image = await flatten(await drawCard({ card: scene, brand: input.brand, width, height, top, bottom, look: 1, ...mediaOf(input, scene) }));
      return { image, mime: 'image/png', drawnFrom, madeWithAi };
    }
    const made = [orgId, draft.weekId, idea.id, ...[profile.updatedAt, kit?.updatedAt].map((at) => (at ? new Date(at).getTime() : '-')), stamp].join(':');
    const image = await this.inTime(this.video(made, input));
    return image && { image, mime: 'video/mp4', drawnFrom, madeWithAi };
  }

  // One at a time, so a small server never makes two at once.
  private video(key: string, input: MediaInput) {
    const kept = this._videos.get(key);
    if (kept) return kept;
    const video = this._last.then(() => ideaVideo(input));
    this._last = video.catch(() => undefined);
    this._videos.set(key, video);
    video.then(
      () => {
        this._finished.push(key);
        if (this._finished.length > VIDEOS_KEPT) this._videos.delete(this._finished.shift()!);
      },
      (e) => {
        this._videos.delete(key);
        this._logger.error(`A month’s video could not be made (${key}): ${(e as Error)?.message}`);
      }
    );
    return video;
  }

  private async inTime(video: Promise<Buffer | null>) {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new VideoNotReady()), WAIT_MS);
    });
    return Promise.race([video, late]).finally(() => clearTimeout(timer));
  }
}
