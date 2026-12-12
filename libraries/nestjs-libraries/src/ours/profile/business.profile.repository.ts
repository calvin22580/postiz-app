// OURS: one business profile per organisation. Every query is scoped by
// organizationId (our tables have no Prisma relation to upstream models).
import { Injectable } from '@nestjs/common';
import { OursProfileStatus, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const PROFILE_SELECT = {
  id: true,
  websiteUrl: true,
  status: true,
  progress: true,
  errorMessage: true,
  fields: true,
  pages: true,
  extractor: true,
  buildStartedAt: true,
  updatedAt: true,
} satisfies Prisma.OursBusinessProfileSelect;

export type StoredBusinessProfile = Prisma.OursBusinessProfileGetPayload<{
  select: typeof PROFILE_SELECT;
}>;

// Only the website read that started at startedAt may write its progress and
// result. A read the owner has moved on from (it took too long, they started
// another or entered their details themselves) changes nothing.
const thisBuild = (orgId: string, startedAt?: Date | null) => ({
  organizationId: orgId,
  status: { in: [OursProfileStatus.CRAWLING, OursProfileStatus.EXTRACTING] },
  ...(startedAt ? { buildStartedAt: startedAt } : {}),
});

@Injectable()
export class BusinessProfileRepository {
  constructor(private _profile: PrismaRepository<'oursBusinessProfile'>) {}

  getProfile(orgId: string) {
    return this._profile.model.oursBusinessProfile.findUnique({
      where: { organizationId: orgId },
      select: PROFILE_SELECT,
    });
  }

  startBuild(orgId: string, websiteUrl: string) {
    const data = {
      websiteUrl,
      status: OursProfileStatus.CRAWLING,
      progress: { stage: 'checking', done: 0, total: 1 },
      errorMessage: null as string | null,
      buildStartedAt: new Date(),
    };
    return this._profile.model.oursBusinessProfile.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, ...data },
      update: data,
      select: PROFILE_SELECT,
    });
  }

  updateProgress(
    orgId: string,
    status: OursProfileStatus,
    progress: Prisma.InputJsonValue,
    startedAt?: Date | null
  ) {
    return this._profile.model.oursBusinessProfile.updateMany({
      where: thisBuild(orgId, startedAt),
      data: { status, progress },
    });
  }

  finishBuild(
    orgId: string,
    body: {
      fields: Prisma.InputJsonValue;
      pages: Prisma.InputJsonValue;
      extractor: string;
    },
    startedAt?: Date | null
  ) {
    return this._profile.model.oursBusinessProfile.updateMany({
      where: thisBuild(orgId, startedAt),
      data: {
        status: OursProfileStatus.READY,
        progress: Prisma.DbNull,
        errorMessage: null,
        fields: body.fields,
        pages: body.pages,
        extractor: body.extractor,
      },
    });
  }

  failBuild(orgId: string, errorMessage: string, startedAt?: Date | null) {
    return this._profile.model.oursBusinessProfile.updateMany({
      where: thisBuild(orgId, startedAt),
      data: {
        status: OursProfileStatus.FAILED,
        progress: Prisma.DbNull,
        errorMessage,
      },
    });
  }

  // The owner's change to a finished profile, only while it is still the
  // version the caller read: a save that waited behind a website read or the
  // owner's details from another tab can't put back what was there before.
  // Returns null when it changed.
  async saveFields(
    orgId: string,
    seenUpdatedAt: Date,
    fields: Prisma.InputJsonValue
  ) {
    const [saved] =
      await this._profile.model.oursBusinessProfile.updateManyAndReturn({
        where: {
          organizationId: orgId,
          status: OursProfileStatus.READY,
          updatedAt: seenUpdatedAt,
        },
        data: { fields },
        select: PROFILE_SELECT,
      });
    return saved || null;
  }

  // A profile from details the owner typed, with no website read. Only when
  // there is no profile yet: two requests at once can only create one (the
  // unique index). Returns null when a profile already exists.
  async createFromOwner(orgId: string, fields: Prisma.InputJsonValue) {
    try {
      return await this._profile.model.oursBusinessProfile.create({
        data: {
          organizationId: orgId,
          // no website: never a made-up address
          websiteUrl: '',
          status: OursProfileStatus.READY,
          fields,
        },
        select: PROFILE_SELECT,
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        return null;
      }
      throw e;
    }
  }

  // The same for a profile whose website read failed, only while nothing has
  // changed it since the caller read it (a new read, another tab). Its website
  // address, pages and earlier facts stay; given its own fields back, it is
  // the profile as it was before that read. Returns null when it changed.
  async readyFromOwner(
    orgId: string,
    seenUpdatedAt: Date,
    fields: Prisma.InputJsonValue
  ) {
    const [saved] =
      await this._profile.model.oursBusinessProfile.updateManyAndReturn({
        where: {
          organizationId: orgId,
          status: OursProfileStatus.FAILED,
          updatedAt: seenUpdatedAt,
        },
        data: {
          status: OursProfileStatus.READY,
          progress: Prisma.DbNull,
          errorMessage: null,
          fields,
        },
        select: PROFILE_SELECT,
      });
    return saved || null;
  }
}
