// OURS: the picture or video a hands-off month's post goes out with, made from
// the cards in the month's plan with the business's own name, colour and logo.
// Like the weekly graphics, it is made when it is asked for, so it always
// matches the profile and brand kit as they are, and says which ones it used.
import { Injectable, Logger } from '@nestjs/common';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { CaptionPlatform } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { BrandKitRepository } from '@gitroom/nestjs-libraries/ours/graphics/brand.kit.repository';
import { DEFAULT_BRAND_COLOUR, GRAPHIC_SIZES } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { MonthRepository } from '@gitroom/nestjs-libraries/ours/month/month.repository';
import { Month } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { drawCard, flatten, ideaPicture, MediaInput, mediaOf, VIDEO_SIZE } from '@gitroom/nestjs-libraries/ours/month/month.card';
import { ideaVideo } from '@gitroom/nestjs-libraries/ours/month/month.video';

// Finished videos kept for the next channel the same idea goes to. One is
// about a megabyte, and takes as many seconds to make as it runs.
const VIDEOS_KEPT = 8;

@Injectable()
export class MonthMediaService {
  private _logger = new Logger(MonthMediaService.name);
  private _videos = new Map<string, Promise<Buffer | null>>();
  private _last: Promise<unknown> = Promise.resolve();

  constructor(
    private _monthRepository: MonthRepository,
    private _businessProfileService: BusinessProfileService,
    private _brandKitRepository: BrandKitRepository
  ) {}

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
    const input: MediaInput = {
      month,
      idea,
      brand: {
        name: (profile.fields as ProfileFields).businessName?.claims?.[0]?.value || '',
        colour: kit?.colour || DEFAULT_BRAND_COLOUR,
        logo: kit?.logo ? Buffer.from(kit.logo) : null,
      },
    };
    const drawnFrom = { profile: profile.updatedAt, brandKit: kit?.updatedAt ?? null };
    if (idea.format === 'picture') {
      const image = await ideaPicture({ ...input, ...GRAPHIC_SIZES[draft.platform as CaptionPlatform] });
      return image && { image, mime: 'image/png', drawnFrom };
    }
    if (still) {
      const { width, height, top, bottom } = VIDEO_SIZE;
      const [scene] = idea.scenes;
      const image = await flatten(await drawCard({ card: scene, brand: input.brand, width, height, top, bottom, look: 1, ...mediaOf(input, scene) }));
      return { image, mime: 'image/png', drawnFrom };
    }
    const made = [orgId, draft.weekId, idea.id, ...Object.values(drawnFrom).map((at) => (at ? new Date(at).getTime() : '-'))].join(':');
    const image = await this.video(made, input);
    return image && { image, mime: 'video/mp4', drawnFrom };
  }

  // One at a time, so a small server never makes two at once.
  private video(key: string, input: MediaInput) {
    const kept = this._videos.get(key);
    if (kept) return kept;
    const video = this._last.then(() => ideaVideo(input));
    this._last = video.catch(() => undefined);
    this._videos.set(key, video);
    video.catch((e) => {
      this._videos.delete(key);
      this._logger.error(`A month’s video could not be made (${key}): ${(e as Error)?.message}`);
    });
    for (const old of this._videos.keys()) {
      if (this._videos.size <= VIDEOS_KEPT) break;
      this._videos.delete(old);
    }
    return video;
  }
}
