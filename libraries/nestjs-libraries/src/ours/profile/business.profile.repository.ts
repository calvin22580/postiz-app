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

  // Starts a website read only when there is no profile yet (unique create)
  // or when the stored row is still at the exact status and updatedAt the
  // caller checked. Returns null if anything changed in between.
  async startBuild(
    orgId: string,
    websiteUrl: string,
    expected: {
      status: OursProfileStatus;
      updatedAt: Date;
      buildStartedAt?: Date | null;
    } | null
  ) {
    const now = Date.now();
    const buildStartedAt =
      expected?.buildStartedAt && now <= expected.buildStartedAt.getTime()
        ? new Date(expected.buildStartedAt.getTime() + 1)
        : new Date(now);
    const data = {
      websiteUrl,
      status: OursProfileStatus.CRAWLING,
      progress: { stage: 'checking', done: 0, total: 1 },
      errorMessage: null as string | null,
      buildStartedAt,
    };
    if (expected === null) {
      try {
        return await this._profile.model.oursBusinessProfile.create({
          data: { organizationId: orgId, ...data },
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
    const [started] =
      await this._profile.model.oursBusinessProfile.updateManyAndReturn({
        where: {
          organizationId: orgId,
          status: expected.status,
          updatedAt: expected.updatedAt,
        },
        data,
        select: PROFILE_SELECT,
      });
    return started || null;
  }

  // Only a profile that a read made since then.
  removeBuild(orgId: string, since: Date) {
    return this._profile.model.oursBusinessProfile.deleteMany({
      where: { organizationId: orgId, buildStartedAt: { gte: since } },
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

  // After a first website read failed with nothing saved before: turn that
  // empty failed row into a clean owner-entered profile, clearing the failed
  // website address and build state. Only while it is still the failed version
  // the caller read. Returns null when it changed.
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
          websiteUrl: '',
          status: OursProfileStatus.READY,
          progress: Prisma.DbNull,
          errorMessage: null,
          fields,
          pages: [],
          extractor: null,
          buildStartedAt: null,
        },
        select: PROFILE_SELECT,
      });
    return saved || null;
  }

  // After reading the website again failed when earlier details were already
  // saved: return to READY with all earlier facts, pages and extractor
  // untouched, restoring websiteUrl to the earlier source (or '' for a manual
  // profile) so the failed address is never kept as the next target. Returns
  // null when it changed.
  async restoreSaved(
    orgId: string,
    seenUpdatedAt: Date,
    websiteUrl: string
  ) {
    const [saved] =
      await this._profile.model.oursBusinessProfile.updateManyAndReturn({
        where: {
          organizationId: orgId,
          status: OursProfileStatus.FAILED,
          updatedAt: seenUpdatedAt,
        },
        data: {
          websiteUrl,
          status: OursProfileStatus.READY,
          progress: Prisma.DbNull,
          errorMessage: null,
        },
        select: PROFILE_SELECT,
      });
    return saved || null;
  }
}
