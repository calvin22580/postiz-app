// OURS: business learning. The latest read of the owner's website, and the
// posts they pasted in. Every query is scoped to the organisation.
import { Injectable } from '@nestjs/common';
import { OursReadingStatus, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const READING_SELECT = {
  websiteUrl: true,
  status: true,
  progress: true,
  errorMessage: true,
  pages: true,
  learner: true,
  startedAt: true,
  finishedAt: true,
  updatedAt: true,
  allowance: true,
} satisfies Prisma.OursBusinessReadingSelect;

export type StoredReading = Prisma.OursBusinessReadingGetPayload<{ select: typeof READING_SELECT }>;

const RUNNING = [OursReadingStatus.READING, OursReadingStatus.LEARNING];

// Only the read that started then may write: one that was replaced or took
// too long changes nothing.
const thisRead = (orgId: string, startedAt: Date) => ({
  organizationId: orgId,
  startedAt,
  status: { in: RUNNING },
});

@Injectable()
export class BusinessReadingRepository {
  constructor(private _reading: PrismaRepository<'oursBusinessReading' | 'oursWritingSample'>) {}

  get(orgId: string) {
    return this._reading.model.oursBusinessReading.findUnique({
      where: { organizationId: orgId },
      select: READING_SELECT,
    });
  }

  // Starts a read, unless one is already running: two requests at once can
  // only start one. Returns null when another got there first.
  async start(orgId: string, websiteUrl: string, permittedBy: string, allowance: string | null) {
    const now = new Date();
    const data = {
      websiteUrl,
      status: OursReadingStatus.READING,
      progress: { stage: 'checking', done: 0, total: 1 },
      errorMessage: null as string | null,
      permittedAt: now,
      permittedBy,
      startedAt: now,
      allowance,
    };
    const [again] = await this._reading.model.oursBusinessReading.updateManyAndReturn({
      where: { organizationId: orgId, status: { notIn: RUNNING } },
      data,
      select: READING_SELECT,
    });
    if (again) return again;
    try {
      return await this._reading.model.oursBusinessReading.create({
        data: { organizationId: orgId, ...data },
        select: READING_SELECT,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null;
      throw e;
    }
  }

  progress(orgId: string, startedAt: Date, status: OursReadingStatus, progress: Prisma.InputJsonValue) {
    return this._reading.model.oursBusinessReading.updateMany({
      where: thisRead(orgId, startedAt),
      data: { status, progress },
    });
  }

  finish(orgId: string, startedAt: Date, body: { pages: Prisma.InputJsonValue; learner: string }) {
    return this._reading.model.oursBusinessReading.updateMany({
      where: thisRead(orgId, startedAt),
      data: { status: OursReadingStatus.READY, progress: Prisma.DbNull, finishedAt: new Date(), ...body },
    });
  }

  // unmovedSince: only when it hasn't moved again since then.
  fail(orgId: string, startedAt: Date, errorMessage: string, unmovedSince?: Date) {
    return this._reading.model.oursBusinessReading.updateMany({
      where: { ...thisRead(orgId, startedAt), ...(unmovedSince ? { updatedAt: unmovedSince } : {}) },
      data: { status: OursReadingStatus.FAILED, progress: Prisma.DbNull, errorMessage },
    });
  }

  // ---- posts the owner pasted in ----

  samples(orgId: string) {
    return this._reading.model.oursWritingSample.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, text: true, createdAt: true },
    });
  }

  addSample(orgId: string, text: string) {
    return this._reading.model.oursWritingSample.create({
      data: { organizationId: orgId, text },
      select: { id: true },
    });
  }

  deleteSample(orgId: string, id: string) {
    return this._reading.model.oursWritingSample.deleteMany({ where: { organizationId: orgId, id } });
  }
}
