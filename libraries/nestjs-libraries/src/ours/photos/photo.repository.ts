// OURS: photo touch-ups. Every query is scoped by organizationId (our tables
// have no Prisma relation to upstream models).
import { Injectable } from '@nestjs/common';
import { OursCaptionStatus, OursPhotoEditStatus, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const PHOTO_SELECT = {
  id: true,
  originalPath: true,
  width: true,
  height: true,
  editKind: true,
  editNote: true,
  editStatus: true,
  editedPath: true,
  editedKind: true,
  editProvider: true,
  editModel: true,
  editError: true,
  editStartedAt: true,
  editCount: true,
  useEdited: true,
  wordsText: true,
  wordsLine: true,
  wordsPlace: true,
  wordsStyle: true,
  wordsLogo: true,
  advertLook: true,
  advertShape: true,
  originalAi: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.OursPhotoSelect;

export type StoredPhoto = Prisma.OursPhotoGetPayload<{ select: typeof PHOTO_SELECT }>;

// words and the logo as they are stored; no words and no logo is null
export interface StoredWords {
  text: string;
  line: string;
  place: string;
  style: string;
  logo: boolean;
}

const wordsData = (words: StoredWords | null) => ({
  wordsText: words?.text || null,
  wordsLine: words?.line || null,
  wordsPlace: words?.place ?? null,
  wordsStyle: words?.style ?? null,
  wordsLogo: !!words?.logo,
});

// a photo that isn't being touched up right now
const notEditing: Prisma.OursPhotoWhereInput = {
  OR: [{ editStatus: null }, { editStatus: { not: OursPhotoEditStatus.EDITING } }],
};

@Injectable()
export class PhotoRepository {
  constructor(
    private _photo: PrismaRepository<'oursPhoto'>,
    private _draft: PrismaRepository<'oursCaptionDraft'>,
    private _copy: PrismaRepository<'oursPhotoCopy'>,
    private _media: PrismaRepository<'media'>
  ) {}

  // newest first
  latest(orgId: string, take: number) {
    return this._photo.model.oursPhoto.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take,
      select: PHOTO_SELECT,
    });
  }

  getPhoto(orgId: string, id: string) {
    return this._photo.model.oursPhoto.findFirst({
      where: { organizationId: orgId, id },
      select: PHOTO_SELECT,
    });
  }

  byIds(orgId: string, ids: string[]) {
    return this._photo.model.oursPhoto.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      select: PHOTO_SELECT,
    });
  }

  create(orgId: string, body: { originalPath: string; width: number; height: number }) {
    return this._photo.model.oursPhoto.create({
      data: { organizationId: orgId, ...body },
      select: PHOTO_SELECT,
    });
  }

  // An advert: a photo of its own, already being made, from a copy of the
  // photo it came from.
  createAdvert(
    orgId: string,
    body: {
      originalPath: string;
      width: number;
      height: number;
      originalAi: boolean;
      look: string;
      shape: string;
      kind: string;
      holdId: string | null;
      startedAt: Date;
      words: StoredWords | null;
    }
  ) {
    return this._photo.model.oursPhoto.create({
      data: {
        organizationId: orgId,
        originalPath: body.originalPath,
        width: body.width,
        height: body.height,
        originalAi: body.originalAi,
        advertLook: body.look,
        advertShape: body.shape,
        editStatus: OursPhotoEditStatus.EDITING,
        editKind: body.kind,
        editStartedAt: body.startedAt,
        editHoldId: body.holdId,
        editCount: 1,
        ...wordsData(body.words),
      },
      select: PHOTO_SELECT,
    });
  }

  // Starts a touch-up and counts it, unless one is already running or the
  // photo has had its share. Returns when it started, which names this
  // attempt; null when it didn't start (for example a double click).
  async startEdit(
    orgId: string,
    id: string,
    body: {
      kind: string;
      note: string | null;
      maxEdits: number;
      period: string | null;
      // the credits, or only the expected cost, held for it (ours/credits)
      holdId?: string | null;
    }
  ) {
    const startedAt = new Date();
    const { count } = await this._photo.model.oursPhoto.updateMany({
      where: { organizationId: orgId, id, editCount: { lt: body.maxEdits }, ...notEditing },
      data: {
        editStatus: OursPhotoEditStatus.EDITING,
        editKind: body.kind,
        editNote: body.note,
        editError: null,
        editStartedAt: startedAt,
        editPeriod: body.period,
        editHoldId: body.holdId ?? null,
        editCount: { increment: 1 },
      },
    });
    return count === 1 ? startedAt : null;
  }

  // whether this attempt is still the one running
  async isEditing(orgId: string, id: string, startedAt: Date) {
    const count = await this._photo.model.oursPhoto.count({
      where: { organizationId: orgId, id, editStatus: OursPhotoEditStatus.EDITING, editStartedAt: startedAt },
    });
    return count === 1;
  }

  // The touch-up is ready and becomes the version posts get. Returns the
  // touch-up it replaced, so its file can be removed; null when this attempt
  // is no longer the one running (deleted, timed out, or a newer one).
  async finishEdit(
    orgId: string,
    id: string,
    startedAt: Date,
    body: {
      editedPath: string;
      kind: string;
      provider: string;
      model: string;
      // the look and shape an advert was made in
      advert?: { look: string; shape: string };
    }
  ) {
    const before = await this.getPhoto(orgId, id);
    const { count } = await this._photo.model.oursPhoto.updateMany({
      where: { organizationId: orgId, id, editStatus: OursPhotoEditStatus.EDITING, editStartedAt: startedAt },
      data: {
        editStatus: OursPhotoEditStatus.READY,
        editedPath: body.editedPath,
        editedKind: body.kind,
        editProvider: body.provider,
        editModel: body.model,
        editError: null,
        editPeriod: null,
        editHoldId: null,
        useEdited: true,
        ...(body.advert ? { advertLook: body.advert.look, advertShape: body.advert.shape } : {}),
      },
    });
    return count === 1 ? { replaced: before?.editedPath || null } : null;
  }

  // A failed touch-up. The previous touch-up, if any, stays, the owner sees
  // the failure, and the attempt comes off the photo's count. True only for
  // the call that marked it, so the plan's allowance goes back once.
  async failEdit(orgId: string, id: string, startedAt: Date, error: string) {
    const { count } = await this._photo.model.oursPhoto.updateMany({
      where: { organizationId: orgId, id, editStatus: OursPhotoEditStatus.EDITING, editStartedAt: startedAt },
      data: {
        editStatus: OursPhotoEditStatus.FAILED,
        editError: error,
        editPeriod: null,
        editHoldId: null,
        editCount: { decrement: 1 },
      },
    });
    return count === 1;
  }

  // touch-ups still "in progress" long after they started (a restart)
  staleEdits(orgId: string, startedBefore: Date) {
    return this._photo.model.oursPhoto.findMany({
      where: { organizationId: orgId, editStatus: OursPhotoEditStatus.EDITING, editStartedAt: { lt: startedBefore } },
      select: { id: true, editStartedAt: true, editPeriod: true, editHoldId: true, advertLook: true },
    });
  }

  // The version posts get. The touch-up can only be chosen while there is a
  // finished one.
  async setUseEdited(orgId: string, id: string, useEdited: boolean) {
    const { count } = await this._photo.model.oursPhoto.updateMany({
      where: { organizationId: orgId, id, ...(useEdited ? { editedPath: { not: null } } : {}) },
      data: { useEdited },
    });
    return count === 1;
  }

  // Words and the logo drawn over a photo in posts; null takes them off.
  async setWords(orgId: string, id: string, words: StoredWords | null) {
    const { count } = await this._photo.model.oursPhoto.updateMany({
      where: { organizationId: orgId, id },
      data: wordsData(words),
    });
    return count === 1;
  }

  // The deleted photo's files, as they were at the moment it was deleted;
  // null when it was already gone.
  async remove(orgId: string, id: string) {
    try {
      return await this._photo.model.oursPhoto.delete({
        where: { id, organizationId: orgId },
        select: { originalPath: true, editedPath: true },
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  // Weekly posts still waiting for approval that use a photo go back to
  // their graphic. Approved posts carry their own copy and keep it.
  clearFromWaitingPosts(orgId: string, photoId: string) {
    return this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, photoId, status: { not: OursCaptionStatus.APPROVED } },
      data: { photoId: null },
    });
  }

  // The picture in the media library that is this photo as it looks now, if
  // the owner has used it before and hasn't deleted it there.
  async savedCopy(orgId: string, photoId: string, photoVersion: string) {
    const copies = await this._copy.model.oursPhotoCopy.findMany({
      where: { organizationId: orgId, photoId, photoVersion },
      select: { mediaId: true },
    });
    if (!copies.length) return null;
    return this._media.model.media.findFirst({
      where: { organizationId: orgId, id: { in: copies.map((copy) => copy.mediaId) }, deletedAt: null },
      select: { id: true, path: true },
    });
  }

  recordCopy(orgId: string, copy: { mediaId: string; photoId: string; photoVersion: string; madeWithAi: boolean }) {
    return this._copy.model.oursPhotoCopy.create({
      data: { organizationId: orgId, ...copy },
      select: { id: true },
    });
  }
}
