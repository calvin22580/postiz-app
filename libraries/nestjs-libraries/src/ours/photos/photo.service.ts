// OURS: photo touch-ups (09/12/2026). The owner uploads their own photo, can
// ask for one touch-up at a time (Nano Banana 3, or the labelled demo
// editor), sees the result next to the original and chooses which version
// their posts get. A post only carries a photo when the owner picks it for
// that post and approves the post; a touched-up photo asks platforms that
// support it for their "made with AI" label.
//
// A touch-up runs in the background like a week of captions, and takes one
// unit of the plan's monthly `photoEdits` allowance; one that fails gives it
// back, like a week of captions. Each AI call's cost is logged under
// `photo-edit`. Off unless OURS_PHOTO_EDITS=true.
//
// "Ask for a change" (OURS_PHOTO_ASK) is a touch-up in the owner's own words:
// a checker reads them first, and a change that would mislead customers is
// refused before the editor sees it. "Words on your photo" (OURS_PHOTO_WORDS)
// are drawn by us over the version posts get, each time, with the brand kit.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { OursPhotoEditStatus } from '@prisma/client';
import { parseDataUrl } from '@gitroom/nestjs-libraries/upload/data.url';
import { AiCallUsage, AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { renderOnPhoto } from '@gitroom/nestjs-libraries/ours/graphics/graphic.renderer';
import { BrandKitRepository } from '@gitroom/nestjs-libraries/ours/graphics/brand.kit.repository';
import { DEFAULT_BRAND_COLOUR } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { PhotoRepository, StoredPhoto } from '@gitroom/nestjs-libraries/ours/photos/photo.repository';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';
import {
  ASK_EXAMPLES,
  ASK_NOTE_MAX,
  EDIT_STALE_AFTER_MS,
  geminiApiKey,
  isDrawable,
  isPhotoAskEnabled,
  isPhotoEditingEnabled,
  isPhotoEditKind,
  isPhotoWordsEnabled,
  MAX_EDITS_PER_PHOTO,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  PHOTO_BACKGROUNDS,
  PHOTO_EDIT_FEATURE,
  PHOTO_EDIT_KINDS,
  PHOTO_LEFT_OUT,
  PHOTO_READ_FEATURE,
  PHOTOS_COMPARED_AT_ONCE,
  PHOTOS_READ_AT_ONCE,
  PhotoBackground,
  PhotoEditKind,
  photoEditModel,
  photoEditSize,
  PHOTO_REQUEST_CHECK_FEATURE,
  PHOTO_WORDS_MAX,
  PHOTO_WORDS_PLACES,
  PHOTO_WORDS_STYLES,
  PhotoVersion,
  PhotoWordsPlace,
  PhotoWordsStyle,
  REMOVE_NOTE_MAX,
} from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { cleanResult, cleanUpload, fitForPost, forReading, isSamePhoto, looksUnchanged, PhotoImageError, tinyCopy } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PhotoEditor, PhotoEditorError } from '@gitroom/nestjs-libraries/ours/photos/editors/photo.editor';
import { GeminiPhotoEditor } from '@gitroom/nestjs-libraries/ours/photos/editors/gemini.photo.editor';
import { DemoPhotoEditor } from '@gitroom/nestjs-libraries/ours/photos/editors/demo.photo.editor';
import {
  PhotoRequestChecker,
  PhotoRequestCheckerError,
  REFUSAL_MESSAGES,
} from '@gitroom/nestjs-libraries/ours/photos/checkers/photo.request.checker';
import { AnthropicPhotoRequestChecker } from '@gitroom/nestjs-libraries/ours/photos/checkers/anthropic.photo.request.checker';
import { DemoPhotoRequestChecker } from '@gitroom/nestjs-libraries/ours/photos/checkers/demo.photo.request.checker';
import { PhotoReader, PhotoReaderError } from '@gitroom/nestjs-libraries/ours/photos/readers/photo.reader';
import { AnthropicPhotoReader } from '@gitroom/nestjs-libraries/ours/photos/readers/anthropic.photo.reader';
import { DemoPhotoReader } from '@gitroom/nestjs-libraries/ours/photos/readers/demo.photo.reader';

export const photoEditorName = (): PhotoEditor['name'] => (geminiApiKey() ? 'gemini' : 'demo');

export const createPhotoEditor = (): PhotoEditor => {
  const key = geminiApiKey();
  return key ? new GeminiPhotoEditor(key, photoEditModel(), photoEditSize()) : new DemoPhotoEditor();
};

export const createPhotoRequestChecker = (): PhotoRequestChecker =>
  process.env.ANTHROPIC_API_KEY ? new AnthropicPhotoRequestChecker() : new DemoPhotoRequestChecker();

export const createPhotoReader = (): PhotoReader =>
  process.env.ANTHROPIC_API_KEY ? new AnthropicPhotoReader() : new DemoPhotoReader();

// the file of the version posts get, and whether AI touched it up (a demo
// touch-up uses none, so it asks for no "made with AI" label)
const chosenVersion = (p: Pick<StoredPhoto, 'useEdited' | 'editedPath' | 'originalPath' | 'editProvider'>) =>
  p.useEdited && p.editedPath
    ? { path: p.editedPath, madeWithAi: p.editProvider !== 'demo' }
    : { path: p.originalPath, madeWithAi: false };

// whether what the photo shows was read from that version
const isRead = (p: StoredPhoto) => p.showsPath === chosenVersion(p).path;

const WHITE = '#FFFFFF';
const BUSINESS_SWITCHED =
  'You switched to another business in another tab or window, so the photo wasn’t added. Reload this page before making any changes.';

const oneLine = (text: string | null | undefined) =>
  String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// what to remove or change: one line, no tags
export const cleanRemoveNote = (note: string | null | undefined) => oneLine(note).slice(0, REMOVE_NOTE_MAX);
export const cleanAskNote = (note: string | null | undefined) => oneLine(note).slice(0, ASK_NOTE_MAX);

const editKinds = () => PHOTO_EDIT_KINDS.filter((k) => k.key !== 'ask' || isPhotoAskEnabled());

const labelOf = (kind: string | null) => PHOTO_EDIT_KINDS.find((k) => k.key === kind)?.label || null;

// Made from both times, so an approval can tell every pair apart, even when a
// change of words and one to the brand kit overlap. 48 bits, so it stays a
// safe integer.
const wordsVersion = (photo: Date, brandKit?: Date | null) =>
  createHash('sha256').update(`${photo.getTime()}:${brandKit?.getTime() ?? ''}`).digest().readUIntBE(0, 6);

// what the owner is told when a touch-up comes back as it was: it fails, so it
// isn't kept, labelled as AI or counted. The other touch-ups are left out: a
// sharper copy looks the same at this size, and a cut-out can't.
export const UNCHANGED_MESSAGES: Partial<Record<PhotoEditKind, string>> = {
  light: 'The photo came back the same, so there was nothing new to keep. If it still looks dark, try again, or use one taken in better light.',
  remove: 'The photo came back the same, so nothing was taken out. Say what it is and where, for example “the bin by the door”.',
  ask: 'The photo came back the same. Try asking another way, or for something that’s easier to see.',
};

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
    const [photos, allowance, kit, logo] = await Promise.all([
      this._photoRepository.latest(orgId, MAX_PHOTOS),
      this._planService.allowance(orgId, 'photoEdits'),
      this._brandKitRepository.getKit(orgId),
      isPhotoWordsEnabled() ? this._brandKitRepository.hasLogo(orgId) : 0,
    ]);
    return {
      on: true as const,
      // the business these are, so a screen showing another one never keeps
      // them (a switch in another tab)
      organizationId: orgId,
      // touch-ups come from the demo editor when no Gemini key is set
      demo: photoEditorName() === 'demo',
      kinds: editKinds(),
      allowance,
      brandColour: kit?.colour || DEFAULT_BRAND_COLOUR,
      maxPhotos: MAX_PHOTOS,
      maxBytes: MAX_PHOTO_BYTES,
      maxEditsPerPhoto: MAX_EDITS_PER_PHOTO,
      removeNoteMax: REMOVE_NOTE_MAX,
      askNoteMax: ASK_NOTE_MAX,
      askExamples: ASK_EXAMPLES,
      // null while "Words on your photo" is off
      words: isPhotoWordsEnabled()
        ? { max: PHOTO_WORDS_MAX, places: PHOTO_WORDS_PLACES, styles: PHOTO_WORDS_STYLES, hasLogo: !!logo }
        : null,
      photos: photos.map((p) => this.present(p, kit?.updatedAt)),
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

  // the words and logo drawn over a photo in posts, if any
  private wordsOn(p: StoredPhoto) {
    if (!isPhotoWordsEnabled() || !(p.wordsText || p.wordsLogo)) return null;
    return {
      text: p.wordsText || '',
      place: p.wordsPlace as PhotoWordsPlace,
      style: p.wordsStyle as PhotoWordsStyle,
      logo: p.wordsLogo,
    };
  }

  // brandKitUpdatedAt: words are drawn with the brand kit's colour and logo
  present(p: StoredPhoto, brandKitUpdatedAt?: Date | null) {
    const words = this.wordsOn(p);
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
      words,
      // why a hands-off month doesn't use it, once it has been read
      leftOut: (isRead(p) && PHOTO_LEFT_OUT.find((l) => l.key === p.leftOut)?.why) || null,
      // updatedAt changes with every touch-up, choice and change of words, so
      // previews redraw. With words on, the brand kit's changes count too.
      version: words ? wordsVersion(p.updatedAt, brandKitUpdatedAt) : p.updatedAt.getTime(),
    };
  }

  // shownOrgId: the business the screen was showing. Refused, before
  // anything is read or stored, when the session is on another business;
  // businessSwitched tells the screen to ask for a reload.
  async upload(orgId: string, dataUrl: string, shownOrgId: string) {
    this.assertOn();
    if (!shownOrgId || shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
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
      // not 400: the screen then sends no more of the photos chosen with it
      throw new HttpException(`You have ${MAX_PHOTOS} photos. Delete one you no longer need to add another.`, 409);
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

  async startEdit(
    orgId: string,
    photoId: string,
    body: { kind: string; note?: string; background?: string; from?: PhotoVersion }
  ) {
    this.assertOn();
    if (!isPhotoEditKind(body.kind) || !editKinds().some((k) => k.key === body.kind)) {
      throw new HttpException('Choose a touch-up.', 400);
    }
    const note = body.kind === 'remove' ? cleanRemoveNote(body.note) : body.kind === 'ask' ? cleanAskNote(body.note) : null;
    if (body.kind === 'remove' && !note) {
      throw new HttpException('Say what you’d like removed, for example “the bin by the door”.', 400);
    }
    if (body.kind === 'ask' && !note) {
      throw new HttpException('Say what you’d like changed, for example “make it look like early evening light”.', 400);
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
    if (body.from === 'edited' && !photo.editedPath) {
      throw new HttpException('There is no touched-up version of this photo yet.', 400);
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
    this.runEdit(
      orgId,
      { ...photo, editStartedAt: startedAt },
      { kind: body.kind, note, background: colour, from: body.from },
      ticket
    ).catch((e) => this._logger.error(`Photo touch-up crashed for org=${orgId}: ${e?.message}`));
    return this.overview(orgId);
  }

  async runEdit(
    orgId: string,
    // editStartedAt names this attempt: a late one never touches a newer one
    photo: Pick<StoredPhoto, 'id' | 'originalPath' | 'width' | 'height'> & { editStartedAt: Date },
    request: { kind: PhotoEditKind; note: string | null; background?: string; from?: PhotoVersion },
    ticket?: UsageTicket,
    given?: PhotoEditor,
    givenChecker?: PhotoRequestChecker
  ) {
    // stored but not yet on the row: removed if the touch-up fails
    let unsaved: string | null = null;
    try {
      // made here, so an editor or checker that can't start fails this
      // touch-up at once
      const editor = given ?? createPhotoEditor();
      if (request.kind === 'ask') {
        await this.checkRequest(orgId, request.note || '', givenChecker ?? createPhotoRequestChecker());
        // deleted, or given up on, while it was checked: nothing to pay for
        if (!(await this._photoRepository.isEditing(orgId, photo.id, photo.editStartedAt))) return;
      }
      // the touch-up on the photo now: another may have finished, and replaced
      // its file, just before this one started
      const touchedUp = request.from === 'edited' ? await this._photoRepository.getPhoto(orgId, photo.id) : null;
      if (request.from === 'edited' && !touchedUp?.editedPath) return; // deleted since
      // a touch-up can be bigger than we send for editing: made to fit again
      const source = touchedUp?.editedPath
        ? await cleanUpload(await this._photoStorage.read(touchedUp.editedPath))
        : { jpeg: await this._photoStorage.read(photo.originalPath), width: photo.width, height: photo.height };
      let output;
      try {
        output = await editor.edit({
          kind: request.kind,
          ...source,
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
      // (the demo only nudges the light, and never takes anything out)
      const unchanged = UNCHANGED_MESSAGES[request.kind];
      if (unchanged && editor.name !== 'demo' && (await looksUnchanged(source.jpeg, clean.jpeg))) {
        throw new PhotoEditorError(`${request.kind} came back unchanged`, unchanged);
      }
      const editedPath = await this._photoStorage.store(clean.jpeg);
      unsaved = editedPath;
      // a demo change to a photo AI has touched up still has AI in it, and
      // keeps its label
      const earlier = touchedUp?.editProvider;
      const done = await this._photoRepository.finishEdit(orgId, photo.id, photo.editStartedAt, {
        editedPath,
        kind: request.kind,
        provider: earlier && earlier !== 'demo' ? earlier : editor.name,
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

  // A change in the owner's own words goes to the editor only once it has been
  // checked. A refusal, or a check that couldn't be made, ends the touch-up
  // with the reason, and it goes back to the plan's allowance.
  private async checkRequest(orgId: string, request: string, checker: PhotoRequestChecker) {
    let result;
    try {
      result = await checker.check(request);
    } catch (e) {
      if (e instanceof PhotoRequestCheckerError) {
        await this.logUsages(orgId, e.usages, PHOTO_REQUEST_CHECK_FEATURE);
      }
      throw new PhotoEditorError(
        `request not checked: ${(e as Error)?.message}`,
        'We couldn’t check your request just now. Please try again in a few minutes.'
      );
    }
    await this.logUsages(orgId, result.usages, PHOTO_REQUEST_CHECK_FEATURE);
    if (result.refused) {
      throw new PhotoEditorError(
        `request refused: ${result.refused}`,
        REFUSAL_MESSAGES[result.refused] +
          (result.refused === 'words' && isPhotoWordsEnabled() ? ' Use “Words on your photo” below instead.' : '')
      );
    }
  }

  private async removeFile(orgId: string, path: string | null) {
    try {
      await this._photoStorage.remove(path);
    } catch (e) {
      this._logger.error(`Could not remove a photo file for org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  async choose(orgId: string, photoId: string, version: PhotoVersion) {
    this.assertOn();
    if (!(await this._photoRepository.getPhoto(orgId, photoId))) {
      throw new HttpException('Photo not found', 404);
    }
    if (!(await this._photoRepository.setUseEdited(orgId, photoId, version === 'edited'))) {
      throw new HttpException('There is no touched-up version of this photo yet.', 400);
    }
    return this.overview(orgId);
  }

  // The owner's words and logo over a photo, drawn by us (no AI). No words
  // and no logo takes them off.
  async setWords(
    orgId: string,
    photoId: string,
    body: { text: string; place: PhotoWordsPlace; style: PhotoWordsStyle; logo: boolean }
  ) {
    this.assertOn();
    if (!isPhotoWordsEnabled()) {
      throw new HttpException('Not found', 404);
    }
    // pasted phone numbers and web text can carry characters nobody can see
    const text = oneLine(body.text.replace(/[\p{Cf}\p{Variation_Selector}]/gu, '')).normalize('NFC');
    if (text.length > PHOTO_WORDS_MAX) {
      throw new HttpException(`Keep it to ${PHOTO_WORDS_MAX} characters, so people can read it on a phone.`, 400);
    }
    const odd = [...text].find((c) => !isDrawable(c));
    if (odd) {
      throw new HttpException(`We can’t draw “${odd}” on a photo. Use letters, numbers and punctuation.`, 400);
    }
    if (!(await this._photoRepository.getPhoto(orgId, photoId))) {
      throw new HttpException('Photo not found', 404);
    }
    if (body.logo && !(await this._brandKitRepository.hasLogo(orgId))) {
      throw new HttpException('Upload your logo under “Your graphics” first, then you can put it on a photo.', 400);
    }
    const words = text || body.logo ? { ...body, text } : null;
    if (!(await this._photoRepository.setWords(orgId, photoId, words))) {
      throw new HttpException('Photo not found', 404);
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
    // the files go at once: with the row gone, nothing else (an erasure of
    // the organisation, say) could find them again
    if (removed) {
      await this.removeFile(orgId, removed.originalPath);
      await this.removeFile(orgId, removed.editedPath);
    }
    // and again, for a post that chose it while it was being deleted. A post
    // this misses lets go of it when it is next approved.
    try {
      await this._photoRepository.clearFromWaitingPosts(orgId, photoId);
    } catch (e) {
      this._logger.error(`Could not put waiting posts back on their graphic for org=${orgId}: ${(e as Error)?.message}`);
    }
    return this.overview(orgId);
  }

  // For the weekly posts: whether a photo can go on a post, and whether the
  // version it would carry is touched up. Null when it is gone.
  async summary(orgId: string, photoId: string) {
    return (await this.summaries(orgId, [photoId]))[0] || null;
  }

  // several photos at once (the ones a week's posts use)
  async summaries(orgId: string, photoIds: string[]) {
    if (!isPhotoEditingEnabled() || !photoIds.length) return [];
    const photos = await this._photoRepository.byIds(orgId, photoIds);
    const kit = photos.some((p) => this.wordsOn(p)) ? await this._brandKitRepository.getKit(orgId) : null;
    return photos.map((p) => this.present(p, kit?.updatedAt));
  }

  // The image a post gets: the chosen version, fitted to the shapes feeds
  // accept, with any words and logo drawn on. Null when the photo is gone or
  // photos are switched off.
  async photoForPost(orgId: string, photoId: string): Promise<PhotoForPost | null> {
    if (!isPhotoEditingEnabled()) return null;
    const photo = await this._photoRepository.getPhoto(orgId, photoId);
    if (!photo) return null;
    const { path, madeWithAi } = chosenVersion(photo);
    const fitted = await fitForPost(await this._photoStorage.read(path));
    const words = this.wordsOn(photo);
    if (!words) {
      return { ...fitted, madeWithAi, version: this.present(photo).version };
    }
    const kit = await this._brandKitRepository.getKit(orgId, true);
    const jpeg = await renderOnPhoto({
      photo: fitted.jpeg,
      ...words,
      brandColour: kit?.colour || DEFAULT_BRAND_COLOUR,
      logo: words.logo && kit?.logo ? Buffer.from(kit.logo) : null,
    });
    return { ...fitted, jpeg, madeWithAi, version: this.present(photo, kit?.updatedAt).version };
  }

  // the photo as posts would show it
  async postImage(orgId: string, photoId: string) {
    this.assertOn();
    const photo = await this.photoForPost(orgId, photoId);
    if (!photo) {
      throw new HttpException('Photo not found', 404);
    }
    return photo.jpeg;
  }

  // For the writer of a hands-off month: the photos it may use and what each
  // one shows, with any an earlier month used last. Each version of a photo is
  // read once. A photo that can't be read is left out this time, and never
  // stops the month or the other photos.
  async forMonth(orgId: string, usedBefore: string[] = [], reader: PhotoReader = createPhotoReader()) {
    if (!isPhotoEditingEnabled()) return [];
    const photos = await this._photoRepository.latest(orgId, MAX_PHOTOS);
    const shows = new Map(photos.filter(isRead).map((p) => [p.id, p.shows]));
    const unread = photos.filter((p) => !isRead(p));
    for (let i = 0; i < unread.length; i += PHOTOS_READ_AT_ONCE) {
      const some = unread.slice(i, i + PHOTOS_READ_AT_ONCE);
      const read = await Promise.all(some.map((p) => this.readPhoto(orgId, p, reader)));
      some.forEach((p, n) => shows.set(p.id, read[n] || ''));
      // the reader read none of them: the rest would fail the same way
      if (read.every((text) => text === null)) break;
    }
    return [...photos]
      .sort((a, b) => Number(usedBefore.includes(a.id)) - Number(usedBefore.includes(b.id)))
      .flatMap((p) => (shows.get(p.id) ? [{ id: p.id, shows: shows.get(p.id)! }] : []));
  }

  // null when the reader failed, and nothing when it's only this photo: its
  // file can't be opened, or it was changed meanwhile. The next month tries
  // both again.
  private async readPhoto(orgId: string, photo: StoredPhoto, reader: PhotoReader): Promise<string | null | undefined> {
    const { path } = chosenVersion(photo);
    let jpeg: Buffer;
    try {
      jpeg = await forReading(await this._photoStorage.read(path));
    } catch (e) {
      this._logger.error(`Could not open photo ${photo.id} for org=${orgId}: ${(e as Error)?.message}`);
      return undefined;
    }
    try {
      const { shows, leftOut, usages } = await reader.read(jpeg);
      await this.logUsages(orgId, usages, PHOTO_READ_FEATURE);
      // what the demo reader says is forgotten, so Claude reads it later
      if (reader.name === 'demo') return shows;
      return (await this._photoRepository.setShows(orgId, photo, { shows, leftOut, showsPath: path })) ? shows : undefined;
    } catch (e) {
      this._logger.error(`Could not read photo ${photo.id} for org=${orgId}: ${(e as Error)?.message}`);
      if (e instanceof PhotoReaderError) await this.logUsages(orgId, e.usages, PHOTO_READ_FEATURE);
      return null;
    }
  }

  // For the pictures and videos of a hands-off month: these photos in the
  // version posts get, without any words drawn on, because the month brings
  // its own. One that is gone isn't in the list.
  async chosen(orgId: string, photoIds: string[]) {
    if (!isPhotoEditingEnabled() || !photoIds.length) return [];
    const photos = await this._photoRepository.byIds(orgId, photoIds);
    return photos.map((p) => {
      const { path, madeWithAi } = chosenVersion(p);
      return { id: p.id, version: path, madeWithAi, read: () => this._photoStorage.read(path) };
    });
  }

  // Which of the owner's photos each of these is, by how it looks, as photos
  // sent for photo posts are files of their own. A path is read from storage,
  // and one that can't be read is none of them.
  async among(orgId: string, images: (Buffer | string | null)[]): Promise<string[][]> {
    const none = images.map((): string[] => []);
    if (!isPhotoEditingEnabled() || !images.length) return none;
    const photos = await this._photoRepository.latest(orgId, MAX_PHOTOS);
    if (!photos.length) return none;
    const own = await this.tinyCopies(photos.map((p) => p.originalPath));
    return (await this.tinyCopies(images)).map((image) =>
      photos.filter((_, i) => image && own[i] && isSamePhoto(image, own[i])).map((p) => p.id)
    );
  }

  private async tinyCopies(images: (Buffer | string | null)[]) {
    const copies: (Float32Array | null)[] = [];
    // fewer at a time than the reader, which sends small ones: these are opened
    // whole, and one can take hundreds of megabytes
    for (let i = 0; i < images.length; i += PHOTOS_COMPARED_AT_ONCE) {
      const some = images.slice(i, i + PHOTOS_COMPARED_AT_ONCE).map(async (image) => {
        try {
          const file = typeof image === 'string' ? await this._photoStorage.read(image) : image;
          return file && (await tinyCopy(file));
        } catch (e) {
          this._logger.warn(`Could not compare a photo: ${(e as Error)?.message}`);
          return null;
        }
      });
      copies.push(...(await Promise.all(some)));
    }
    return copies;
  }

  private async logUsages(orgId: string, usages: AiCallUsage[], feature = PHOTO_EDIT_FEATURE) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, feature, usage);
    }
  }
}
