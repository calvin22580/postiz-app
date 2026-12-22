// OURS: photo touch-ups (09/12/2026). The owner uploads their own photo, can
// ask for one fixed touch-up at a time (Nano Banana 3, or the labelled demo
// editor), sees the result next to the original and chooses which version
// their posts get. A post only carries a photo when the owner picks it for
// that post and approves the post; a touched-up photo asks platforms that
// support it for their "made with AI" label.
//
// A touch-up runs in the background like a week of captions, and takes one
// unit of the plan's monthly `photoEdits` allowance; one that fails gives it
// back, like a week of captions. Each AI call's cost is logged under
// `photo-edit`. Off unless OURS_PHOTO_EDITS=true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursPhotoEditStatus } from '@prisma/client';
import { parseDataUrl } from '@gitroom/nestjs-libraries/upload/data.url';
import { AiCallUsage, AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BrandKitRepository } from '@gitroom/nestjs-libraries/ours/graphics/brand.kit.repository';
import { DEFAULT_BRAND_COLOUR } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { PhotoRepository, StoredPhoto } from '@gitroom/nestjs-libraries/ours/photos/photo.repository';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';
import {
  EDIT_STALE_AFTER_MS,
  geminiApiKey,
  isPhotoEditingEnabled,
  isPhotoEditKind,
  MAX_EDITS_PER_PHOTO,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  PHOTO_BACKGROUNDS,
  PHOTO_EDIT_FEATURE,
  PHOTO_EDIT_KINDS,
  PhotoBackground,
  PhotoEditKind,
  photoEditModel,
  photoEditSize,
  REMOVE_NOTE_MAX,
} from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { cleanResult, cleanUpload, fitForPost, PhotoImageError } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PhotoEditor, PhotoEditorError } from '@gitroom/nestjs-libraries/ours/photos/editors/photo.editor';
import { GeminiPhotoEditor } from '@gitroom/nestjs-libraries/ours/photos/editors/gemini.photo.editor';
import { DemoPhotoEditor } from '@gitroom/nestjs-libraries/ours/photos/editors/demo.photo.editor';

export const photoEditorName = (): PhotoEditor['name'] => (geminiApiKey() ? 'gemini' : 'demo');

export const createPhotoEditor = (): PhotoEditor => {
  const key = geminiApiKey();
  return key ? new GeminiPhotoEditor(key, photoEditModel(), photoEditSize()) : new DemoPhotoEditor();
};

const WHITE = '#FFFFFF';

// what to remove: one line, no tags
export const cleanRemoveNote = (note: string | null | undefined) =>
  String(note || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, REMOVE_NOTE_MAX);

const labelOf = (kind: string | null) => PHOTO_EDIT_KINDS.find((k) => k.key === kind)?.label || null;

const uploadMessage = (e: unknown) =>
  e instanceof PhotoImageError && e.message.startsWith('too small')
    ? 'This photo is too small to post well. Use one at least 320 pixels on its shortest side.'
    : 'Choose a JPEG, PNG or WebP photo.';

export interface PhotoForPost {
  jpeg: Buffer;
  width: number;
  height: number;
  // the touched-up version: the post asks for the "made with AI" label
  madeWithAi: boolean;
  // the version the owner saw in the preview (see present)
  version: number;
}

@Injectable()
export class PhotoService {
  private _logger = new Logger(PhotoService.name);

  constructor(
    private _photoRepository: PhotoRepository,
    private _photoStorage: PhotoStorage,
    private _aiUsageService: AiUsageService,
    private _planService: PlanService,
    private _brandKitRepository: BrandKitRepository
  ) {}

  private assertOn() {
    if (!isPhotoEditingEnabled()) {
      throw new HttpException('Not found', 404);
    }
  }

  async overview(orgId: string) {
    if (!isPhotoEditingEnabled()) {
      return { on: false as const };
    }
    await this.failStale(orgId);
    const [photos, allowance, kit] = await Promise.all([
      this._photoRepository.latest(orgId, MAX_PHOTOS),
      this._planService.allowance(orgId, 'photoEdits'),
      this._brandKitRepository.getKit(orgId),
    ]);
    return {
      on: true as const,
      // touch-ups come from the demo editor when no Gemini key is set
      demo: photoEditorName() === 'demo',
      kinds: PHOTO_EDIT_KINDS,
      allowance,
      brandColour: kit?.colour || DEFAULT_BRAND_COLOUR,
      maxPhotos: MAX_PHOTOS,
      maxBytes: MAX_PHOTO_BYTES,
      maxEditsPerPhoto: MAX_EDITS_PER_PHOTO,
      removeNoteMax: REMOVE_NOTE_MAX,
      photos: photos.map((p) => this.present(p)),
    };
  }

  // Touch-ups still "in progress" long after they started (a restart): each
  // fails, and goes back to the allowance, once.
  private async failStale(orgId: string) {
    const stale = await this._photoRepository.staleEdits(orgId, new Date(Date.now() - EDIT_STALE_AFTER_MS));
    for (const photo of stale) {
      const failed = await this._photoRepository.failEdit(
        orgId,
        photo.id,
        photo.editStartedAt!,
        'The touch-up took too long. Please try again.'
      );
      if (failed && photo.editPeriod) {
        await this._planService.giveBack(orgId, { metric: 'photoEdits', period: photo.editPeriod });
      }
    }
  }

  present(p: StoredPhoto) {
    return {
      id: p.id,
      createdAt: p.createdAt,
      width: p.width,
      height: p.height,
      originalPath: p.originalPath,
      edit: p.editKind
        ? {
            kind: p.editKind,
            label: labelOf(p.editKind),
            note: p.editNote,
            status: p.editStatus,
            error: p.editStatus === OursPhotoEditStatus.FAILED ? p.editError : null,
            // the latest finished touch-up, which may be an earlier kind
            // than the one above (it stays while a new one runs or after one
            // fails), and whether the demo editor made it
            path: p.editedPath,
            pathLabel: p.editedKind ? labelOf(p.editedKind) : null,
            demo: p.editProvider === 'demo',
          }
        : null,
      editsLeft: Math.max(0, MAX_EDITS_PER_PHOTO - p.editCount),
      // what a post gets: the touch-up or the original
      useEdited: p.useEdited && !!p.editedPath,
      // updatedAt changes with every touch-up and choice, so previews redraw
      version: p.updatedAt.getTime(),
    };
  }

  async upload(orgId: string, dataUrl: string) {
    this.assertOn();
    let parsed: ReturnType<typeof parseDataUrl> = null;
    try {
      parsed = parseDataUrl(dataUrl);
    } catch {
      // untrusted input: a malformed data URL is the owner's to fix
    }
    if (!parsed || !parsed.buffer.length) {
      throw new HttpException('Choose a JPEG, PNG or WebP photo.', 400);
    }
    if (parsed.buffer.length > MAX_PHOTO_BYTES) {
      throw new HttpException(`This photo is too big. Use one under ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`, 400);
    }
    if ((await this._photoRepository.latest(orgId, MAX_PHOTOS)).length >= MAX_PHOTOS) {
      throw new HttpException(`You have ${MAX_PHOTOS} photos. Delete one you no longer need to add another.`, 400);
    }
    let clean;
    try {
      clean = await cleanUpload(parsed.buffer);
    } catch (e) {
      this._logger.warn(`Photo rejected for org=${orgId}: ${(e as Error)?.message}`);
      throw new HttpException(uploadMessage(e), 400);
    }
    const originalPath = await this._photoStorage.store(clean.jpeg);
    try {
      await this._photoRepository.create(orgId, { originalPath, width: clean.width, height: clean.height });
    } catch (e) {
      // no row points at the file: don't leave it in storage
      await this.removeFile(orgId, originalPath);
      throw e;
    }
    return this.overview(orgId);
  }

  async startEdit(orgId: string, photoId: string, body: { kind: string; note?: string; background?: string }) {
    this.assertOn();
    if (!isPhotoEditKind(body.kind)) {
      throw new HttpException('Choose a touch-up.', 400);
    }
    const note = body.kind === 'remove' ? cleanRemoveNote(body.note) : null;
    if (body.kind === 'remove' && !note) {
      throw new HttpException('Say what you’d like removed, for example “the bin by the door”.', 400);
    }
    const background: PhotoBackground = (PHOTO_BACKGROUNDS as readonly string[]).includes(body.background || '')
      ? (body.background as PhotoBackground)
      : 'white';
    // one lost to a restart doesn't block this one
    await this.failStale(orgId);
    const photo = await this._photoRepository.getPhoto(orgId, photoId);
    if (!photo) {
      throw new HttpException('Photo not found', 404);
    }
    if (photo.editStatus === OursPhotoEditStatus.EDITING) {
      return this.overview(orgId);
    }
    if (photo.editCount >= MAX_EDITS_PER_PHOTO) {
      throw new HttpException(
        `This photo has had ${MAX_EDITS_PER_PHOTO} touch-ups. Choose the version you like, or upload the photo again.`,
        400
      );
    }

    // looked up first, so a failure here changes nothing
    const colour =
      body.kind === 'background'
        ? background === 'brand'
          ? (await this._brandKitRepository.getKit(orgId))?.colour || DEFAULT_BRAND_COLOUR
          : WHITE
        : undefined;

    // one touch-up from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'photoEdits');
    let startedAt: Date | null;
    try {
      startedAt = await this._photoRepository.startEdit(orgId, photoId, {
        kind: body.kind,
        note,
        maxEdits: MAX_EDITS_PER_PHOTO,
        period: ticket.period,
      });
    } catch (e) {
      await this._planService.giveBack(orgId, ticket);
      throw e;
    }
    if (!startedAt) {
      // another request started one a moment ago (a double click)
      await this._planService.giveBack(orgId, ticket);
      return this.overview(orgId);
    }
    // background: the request returns now, the screen polls for progress
    this.runEdit(orgId, { ...photo, editStartedAt: startedAt }, { kind: body.kind, note, background: colour }, ticket).catch((e) =>
      this._logger.error(`Photo touch-up crashed for org=${orgId}: ${e?.message}`)
    );
    return this.overview(orgId);
  }

  async runEdit(
    orgId: string,
    // editStartedAt names this attempt: a late one never touches a newer one
    photo: Pick<StoredPhoto, 'id' | 'originalPath' | 'width' | 'height'> & { editStartedAt: Date },
    request: { kind: PhotoEditKind; note: string | null; background?: string },
    ticket?: UsageTicket,
    given?: PhotoEditor
  ) {
    // stored but not yet on the row: removed if the touch-up fails
    let unsaved: string | null = null;
    try {
      // made here, so an editor that can't start fails this touch-up at once
      const editor = given ?? createPhotoEditor();
      const jpeg = await this._photoStorage.read(photo.originalPath);
      let output;
      try {
        output = await editor.edit({
          kind: request.kind,
          jpeg,
          width: photo.width,
          height: photo.height,
          ...(request.note ? { note: request.note } : {}),
          ...(request.background ? { background: request.background } : {}),
        });
      } catch (e) {
        if (e instanceof PhotoEditorError) {
          await this.logUsages(orgId, e.usages);
        }
        throw e;
      }
      await this.logUsages(orgId, output.usages);
      const clean = await cleanResult(output.image, output.cutout ? request.background || WHITE : WHITE);
      const editedPath = await this._photoStorage.store(clean.jpeg);
      unsaved = editedPath;
      const done = await this._photoRepository.finishEdit(orgId, photo.id, photo.editStartedAt, {
        editedPath,
        kind: request.kind,
        provider: editor.name,
        model: output.model,
      });
      if (!done) {
        // deleted, or given up on (and given back), while it ran
        await this._photoStorage.remove(editedPath);
        return;
      }
      unsaved = null;
      // the touch-up it replaced: approved posts carry their own copy
      await this._photoStorage.remove(done.replaced);
      this._logger.log(`Photo touch-up ${request.kind} for org=${orgId} photo=${photo.id} (${editor.name})`);
    } catch (e) {
      this._logger.error(`Photo touch-up failed for org=${orgId} photo=${photo.id}: ${(e as Error)?.message}`);
      await this.removeFile(orgId, unsaved);
      let failed = false;
      try {
        failed = await this._photoRepository.failEdit(
          orgId,
          photo.id,
          photo.editStartedAt,
          e instanceof PhotoEditorError ? e.ownerMessage : 'Something went wrong with the touch-up. Please try again.'
        );
      } catch (err) {
        // still marked as running: the stale sweep fails it and gives it back
        this._logger.error(`Could not mark photo=${photo.id} as failed for org=${orgId}: ${(err as Error)?.message}`);
      }
      // a touch-up that didn't finish doesn't count towards the plan (any AI
      // cost is still logged, and the plan's monthly AI spend limit applies).
      // Only the call that marked it failed gives it back.
      if (failed) {
        await this._planService.giveBack(orgId, ticket);
      }
    }
  }

  private async removeFile(orgId: string, path: string | null) {
    try {
      await this._photoStorage.remove(path);
    } catch (e) {
      this._logger.error(`Could not remove a photo file for org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  async choose(orgId: string, photoId: string, version: 'edited' | 'original') {
    this.assertOn();
    if (!(await this._photoRepository.getPhoto(orgId, photoId))) {
      throw new HttpException('Photo not found', 404);
    }
    if (!(await this._photoRepository.setUseEdited(orgId, photoId, version === 'edited'))) {
      throw new HttpException('There is no touched-up version of this photo yet.', 400);
    }
    return this.overview(orgId);
  }

  // Posts waiting for approval that used it go back to their graphic.
  // Approved posts carry their own copy of the image and are not affected.
  async remove(orgId: string, photoId: string) {
    this.assertOn();
    const photo = await this._photoRepository.getPhoto(orgId, photoId);
    if (!photo) {
      throw new HttpException('Photo not found', 404);
    }
    await this._photoRepository.clearFromWaitingPosts(orgId, photoId);
    // the files on the row as it was deleted: a touch-up that finished
    // meanwhile is removed too, never left in storage
    const removed = await this._photoRepository.remove(orgId, photoId);
    // and again, for a post that chose it while it was being deleted
    await this._photoRepository.clearFromWaitingPosts(orgId, photoId);
    if (removed) {
      await this._photoStorage.remove(removed.originalPath);
      await this._photoStorage.remove(removed.editedPath);
    }
    return this.overview(orgId);
  }

  // For the weekly posts: whether a photo can go on a post, and whether the
  // version it would carry is touched up. Null when it is gone.
  async summary(orgId: string, photoId: string) {
    if (!isPhotoEditingEnabled()) return null;
    const photo = await this._photoRepository.getPhoto(orgId, photoId);
    return photo ? this.present(photo) : null;
  }

  // several photos at once (the ones a week's posts use)
  async summaries(orgId: string, photoIds: string[]) {
    if (!isPhotoEditingEnabled() || !photoIds.length) return [];
    return (await this._photoRepository.byIds(orgId, photoIds)).map((p) => this.present(p));
  }

  // The image a post gets: the chosen version, fitted to the shapes feeds
  // accept. Null when the photo is gone or photos are switched off.
  async photoForPost(orgId: string, photoId: string): Promise<PhotoForPost | null> {
    if (!isPhotoEditingEnabled()) return null;
    const photo = await this._photoRepository.getPhoto(orgId, photoId);
    if (!photo) return null;
    const edited = photo.useEdited && !!photo.editedPath;
    const fitted = await fitForPost(await this._photoStorage.read(edited ? photo.editedPath! : photo.originalPath));
    // a demo touch-up uses no AI, so it asks for no "made with AI" label
    return { ...fitted, madeWithAi: edited && photo.editProvider !== 'demo', version: this.present(photo).version };
  }

  private async logUsages(orgId: string, usages: AiCallUsage[]) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, PHOTO_EDIT_FEATURE, usage);
    }
  }
}
