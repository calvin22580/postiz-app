// OURS: "Turn this photo into an advert" (22/12/2026). Starts from one of the
// owner's own photos, in the version their posts get. The advert is a photo of
// its own, made from a copy, so the photo it came from never changes, and
// posts, versions, words and approval all work as for any other photo. Making
// it runs in the background like a touch-up. A look that uses AI holds its
// credits first (ours/credits), then keeps them if it works or gives them back
// if it doesn't; every paid call's cost is logged under `photo-advert`.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursPhotoEditStatus } from '@prisma/client';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { CreditService } from '@gitroom/nestjs-libraries/ours/credits/credit.service';
import { BrandKitRepository } from '@gitroom/nestjs-libraries/ours/graphics/brand.kit.repository';
import { DEFAULT_BRAND_COLOUR } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { falApiKey, FalClient } from '@gitroom/nestjs-libraries/ours/fal/fal.client';
import { MAX_EDITS_PER_PHOTO, MAX_PHOTOS } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { cleanResult, fitForEdit } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PhotoRepository, StoredPhoto } from '@gitroom/nestjs-libraries/ours/photos/photo.repository';
import { PhotoService, WordsRequest } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';
import {
  ADVERT_KIND,
  advertEstimateUsd,
  AdvertLook,
  AdvertShape,
  isPhotoAdvertsEnabled,
  lookOf,
  PHOTO_ADVERT_FEATURE,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import {
  AdvertCall,
  AdvertMaker,
  AdvertMakerError,
  advertMakerName,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';
import { CropAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/crop.advert.maker';
import { DemoAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/demo.advert.maker';
import { FalAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/fal.advert.maker';

export const createAdvertMaker = (look: AdvertLook): AdvertMaker => {
  const name = advertMakerName(look);
  if (name === 'ours') return new CropAdvertMaker();
  return name === 'fal' ? new FalAdvertMaker(new FalClient(falApiKey()!)) : new DemoAdvertMaker();
};

export interface AdvertRequest {
  look: AdvertLook;
  shape: AdvertShape;
  // for a new advert
  words?: WordsRequest;
}

@Injectable()
export class AdvertService {
  private _logger = new Logger(AdvertService.name);

  constructor(
    private _photoService: PhotoService,
    private _photoRepository: PhotoRepository,
    private _photoStorage: PhotoStorage,
    private _creditService: CreditService,
    private _aiUsageService: AiUsageService,
    private _brandKitRepository: BrandKitRepository
  ) {}

  // A new advert from a photo, or the same advert made again in the look and
  // shape asked for.
  async start(orgId: string, photoId: string, body: AdvertRequest) {
    if (!isPhotoAdvertsEnabled()) {
      throw new HttpException('Not found', 404);
    }
    // one lost to a restart doesn't block this one
    await this._photoService.failStale(orgId);
    const photo = await this._photoRepository.getPhoto(orgId, photoId);
    if (!photo) {
      throw new HttpException('Photo not found', 404);
    }
    const again = !!photo.advertLook;
    if (photo.editStatus === OursPhotoEditStatus.EDITING) {
      if (again) return this._photoService.overview(orgId);
      throw new HttpException('This photo is being touched up. Make the advert when it’s ready.', 409);
    }
    if (again && photo.editCount >= MAX_EDITS_PER_PHOTO) {
      throw new HttpException(
        `This advert has been made ${MAX_EDITS_PER_PHOTO} times. Make a new one from your photo instead.`,
        400
      );
    }
    if (!again && (await this._photoRepository.latest(orgId, MAX_PHOTOS)).length >= MAX_PHOTOS) {
      throw new HttpException(`You have ${MAX_PHOTOS} photos. Delete one you no longer need to make an advert.`, 400);
    }
    // looked up first, so a failure here changes nothing
    const words = !again && body.words ? await this._photoService.wordsFrom(orgId, body.words) : null;
    const brandColour = (await this._brandKitRepository.getKit(orgId))?.colour || DEFAULT_BRAND_COLOUR;
    const source = again ? null : await this.copyOf(photo);

    const look = lookOf(body.look);
    const holdId = look?.ai
      ? await this._creditService.hold(
          orgId,
          PHOTO_ADVERT_FEATURE,
          look.credits,
          advertMakerName(body.look) === 'fal' ? advertEstimateUsd(body.look) : 0
        )
      : null;
    let advert: (Pick<StoredPhoto, 'id' | 'originalPath'> & { editStartedAt: Date }) | null;
    try {
      advert = source
        ? await this.create(orgId, source, body, words, holdId)
        : await this.restart(orgId, photo, holdId);
    } catch (e) {
      await this._creditService.release(orgId, holdId);
      throw e;
    }
    if (!advert) {
      // another request started it a moment ago (a double click)
      await this._creditService.release(orgId, holdId);
      return this._photoService.overview(orgId);
    }
    // background: the request returns now, the screen polls for progress
    this.run(orgId, advert, { ...body, brandColour }, holdId).catch((e) =>
      this._logger.error(`Advert crashed for org=${orgId}: ${e?.message}`)
    );
    return this._photoService.overview(orgId);
  }

  // The version of the photo that posts get, no bigger than an upload: a
  // touched-up one can be twice the size.
  private async copyOf(photo: StoredPhoto) {
    const edited = photo.useEdited && !!photo.editedPath;
    const file = await this._photoStorage.read(edited ? photo.editedPath! : photo.originalPath);
    const { jpeg, width, height } = edited
      ? await fitForEdit(file)
      : { jpeg: file, width: photo.width, height: photo.height };
    return { jpeg, width, height, madeWithAi: this._photoService.present(photo).madeWithAi };
  }

  private async create(
    orgId: string,
    source: Awaited<ReturnType<AdvertService['copyOf']>>,
    body: AdvertRequest,
    words: Awaited<ReturnType<PhotoService['wordsFrom']>>,
    holdId: string | null
  ) {
    const startedAt = new Date();
    const originalPath = await this._photoStorage.store(source.jpeg);
    try {
      const { id } = await this._photoRepository.createAdvert(orgId, {
        originalPath,
        width: source.width,
        height: source.height,
        originalAi: source.madeWithAi,
        look: body.look,
        shape: body.shape,
        kind: ADVERT_KIND,
        holdId,
        startedAt,
        words,
      });
      return { id, originalPath, editStartedAt: startedAt };
    } catch (e) {
      // no row points at the file: don't leave it in storage
      await this._photoStorage.remove(originalPath);
      throw e;
    }
  }

  private async restart(orgId: string, photo: StoredPhoto, holdId: string | null) {
    const startedAt = await this._photoRepository.startEdit(orgId, photo.id, {
      kind: ADVERT_KIND,
      note: null,
      maxEdits: MAX_EDITS_PER_PHOTO,
      period: null,
      holdId,
    });
    return startedAt && { id: photo.id, originalPath: photo.originalPath, editStartedAt: startedAt };
  }

  async run(
    orgId: string,
    // editStartedAt names this attempt: a late one never touches a newer one
    advert: Pick<StoredPhoto, 'id' | 'originalPath'> & { editStartedAt: Date },
    request: { look: AdvertLook; shape: AdvertShape; brandColour: string },
    holdId: string | null,
    given?: AdvertMaker
  ) {
    // stored but not yet on the row: removed if the advert fails
    let unsaved: string | null = null;
    // the paid calls made for it so far
    let calls: AdvertCall[] = [];
    try {
      const maker = given ?? createAdvertMaker(request.look);
      const jpeg = await this._photoStorage.read(advert.originalPath);
      let output;
      try {
        output = await maker.make({
          ...request,
          jpeg,
          stillWanted: () => this._photoRepository.isEditing(orgId, advert.id, advert.editStartedAt),
        });
      } catch (e) {
        if (e instanceof AdvertMakerError) {
          calls = e.calls;
          await this.logCalls(orgId, calls);
        }
        throw e;
      }
      calls = output.calls;
      await this.logCalls(orgId, calls);
      const clean = await cleanResult(output.image);
      const editedPath = await this._photoStorage.store(clean.jpeg);
      unsaved = editedPath;
      const done = await this._photoRepository.finishEdit(orgId, advert.id, advert.editStartedAt, {
        editedPath,
        kind: ADVERT_KIND,
        provider: maker.name,
        model: output.model,
        advert: { look: request.look, shape: request.shape },
      });
      if (!done) {
        await this._photoStorage.remove(editedPath);
        await this.settleGone(orgId, holdId, calls);
        return;
      }
      unsaved = null;
      await this._creditService.confirm(orgId, holdId);
      // the version it replaced: approved posts carry their own copy
      await this._photoStorage.remove(done.replaced);
      this._logger.log(`Advert ${request.look} for org=${orgId} photo=${advert.id} (${maker.name})`);
    } catch (e) {
      this._logger.error(`Advert failed for org=${orgId} photo=${advert.id}: ${(e as Error)?.message}`);
      await this._photoStorage.remove(unsaved);
      let failed = true;
      try {
        failed = await this._photoRepository.failEdit(
          orgId,
          advert.id,
          advert.editStartedAt,
          e instanceof AdvertMakerError ? e.ownerMessage : 'Something went wrong with the advert. Please try again.'
        );
      } catch (err) {
        // still marked as running: the stale sweep fails it
        this._logger.error(`Could not mark advert=${advert.id} as failed for org=${orgId}: ${(err as Error)?.message}`);
      }
      // an advert that didn't work costs no credits (what it cost us is still
      // logged); only the first release counts
      if (failed) await this._creditService.release(orgId, holdId);
      else await this.settleGone(orgId, holdId, calls);
    }
  }

  // Deleted while it was being made. If a paid call had been made by then its
  // credits are spent, or making and deleting adverts would be free. (One given
  // up on by the stale sweep had its credits settled there, so nothing happens
  // here.)
  private async settleGone(orgId: string, holdId: string | null, calls: AdvertCall[]) {
    if (calls.some((c) => c.costUsd > 0)) await this._creditService.confirm(orgId, holdId);
    else await this._creditService.release(orgId, holdId);
  }

  private async logCalls(orgId: string, calls: AdvertCall[]) {
    for (const call of calls) {
      await this._aiUsageService.logDataCall(orgId, PHOTO_ADVERT_FEATURE, call);
    }
  }
}
