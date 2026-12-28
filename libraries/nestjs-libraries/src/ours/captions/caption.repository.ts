// OURS: weeks of captions and the drafts in them. Every query is scoped by
// organizationId (our tables have no Prisma relation to upstream models).
import { Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import {
  OursCaptionStatus,
  OursCaptionWeekStatus,
  Prisma,
} from '@prisma/client';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const WEEK_SELECT = {
  id: true,
  weekStart: true,
  timezone: true,
  status: true,
  errorMessage: true,
  writer: true,
  droppedCount: true,
  preferences: true,
  startedAt: true,
} satisfies Prisma.OursCaptionWeekSelect;

const DRAFT_SELECT = {
  id: true,
  weekId: true,
  platform: true,
  scheduledFor: true,
  theme: true,
  text: true,
  facts: true,
  status: true,
  integrationId: true,
  postId: true,
  approvedAt: true,
  graphicLayout: true,
  graphicPath: true,
  editedAt: true,
  rejectedAt: true,
  rejectReason: true,
  rewriteCount: true,
  previousText: true,
  previousFacts: true,
  previousEditedAt: true,
  photoId: true,
  imageMadeWithAi: true,
  monthIdea: true,
  approvedAhead: true,
  // QA R11-003: the version the screen shows, so an approval can say which
  // one the owner saw
  updatedAt: true,
} satisfies Prisma.OursCaptionDraftSelect;

export type StoredCaptionWeek = Prisma.OursCaptionWeekGetPayload<{
  select: typeof WEEK_SELECT;
}>;
export type StoredCaptionDraft = Prisma.OursCaptionDraftGetPayload<{
  select: typeof DRAFT_SELECT;
}>;

// clears the version kept from before an AI rewrite
const noPrevious: Prisma.OursCaptionDraftUpdateManyMutationInput = {
  previousText: null,
  previousFacts: Prisma.DbNull,
  previousEditedAt: null,
};

@Injectable()
export class CaptionRepository {
  constructor(
    private _week: PrismaRepository<'oursCaptionWeek'>,
    private _draft: PrismaRepository<'oursCaptionDraft'>,
    private _transaction: PrismaTransaction
  ) {}

  latestWeek(orgId: string) {
    return this._week.model.oursCaptionWeek.findFirst({
      where: { organizationId: orgId },
      orderBy: { startedAt: 'desc' },
      select: WEEK_SELECT,
    });
  }

  getWeek(orgId: string, id: string) {
    return this._week.model.oursCaptionWeek.findFirst({
      where: { organizationId: orgId, id },
      select: WEEK_SELECT,
    });
  }

  getDrafts(orgId: string, weekId: string) {
    return this._draft.model.oursCaptionDraft.findMany({
      where: { organizationId: orgId, weekId },
      orderBy: { scheduledFor: 'asc' },
      select: DRAFT_SELECT,
    });
  }

  getDraft(orgId: string, id: string) {
    return this._draft.model.oursCaptionDraft.findFirst({
      where: { organizationId: orgId, id },
      select: DRAFT_SELECT,
    });
  }

  // QA R11-003: where the posts of an "Approve all" stand now
  getVersions(orgId: string, ids: string[]) {
    return this._draft.model.oursCaptionDraft.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      // with what decides whether each has a graphic (part of its version),
      // a chosen photo included
      select: { id: true, status: true, updatedAt: true, graphicLayout: true, scheduledFor: true, photoId: true, monthIdea: true },
    });
  }

  // One week per organisation and start date. A failed week is reused for a
  // retry; two requests at once can only start one week (the unique index).
  // Returns null when the week is already being written or written.
  // Return the retry in the write itself. Losing a second read mustn't
  // leave a WRITING row whose allowance the caller has already returned.
  // null for a provider hold: failWeek must never decrement a local counter.
  async claimWeek(orgId: string, weekStart: string, timezone: string, claimedPeriod: string | null) {
    const [retry] = await this._week.model.oursCaptionWeek.updateManyAndReturn({
      where: {
        organizationId: orgId,
        weekStart,
        status: OursCaptionWeekStatus.FAILED,
      },
      data: {
        status: OursCaptionWeekStatus.WRITING,
        claimedPeriod,
        timezone,
        errorMessage: null,
        droppedCount: 0,
        startedAt: new Date(),
      },
      select: WEEK_SELECT,
    });
    if (retry) {
      return retry;
    }
    try {
      return await this._week.model.oursCaptionWeek.create({
        data: {
          organizationId: orgId,
          weekStart,
          timezone,
          status: OursCaptionWeekStatus.WRITING,
          claimedPeriod,
        },
        select: WEEK_SELECT,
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

  async finishWeek(
    orgId: string,
    weekId: string,
    body: {
      writer: string;
      droppedCount: number;
      // Milestone 8: what past results steered this week towards, if anything
      preferences?: Prisma.InputJsonValue;
      drafts: {
        platform: string;
        scheduledFor: Date;
        theme: string;
        text: string;
        facts: Prisma.InputJsonValue;
      }[];
    },
    startedAt: Date
  ) {
    // A retry reuses the week ID. Only the attempt that claimed it may
    // finish or fail it, even when an older worker eventually returns.
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursCaptionWeek.updateMany({
        where: {
          organizationId: orgId,
          id: weekId,
          startedAt,
          status: OursCaptionWeekStatus.WRITING,
        },
        data: {
          status: OursCaptionWeekStatus.READY,
          claimedPeriod: null,
          errorMessage: null,
          writer: body.writer,
          droppedCount: body.droppedCount,
          preferences: body.preferences ?? Prisma.DbNull,
        },
      });
      if (count !== 1) {
        return false;
      }
      await tx.oursCaptionDraft.createMany({
        data: body.drafts.map((d) => ({
          ...d,
          organizationId: orgId,
          weekId,
          status: OursCaptionStatus.PENDING_APPROVAL,
        })),
      });
      return true;
    });
  }

  failWeek(orgId: string, weekId: string, errorMessage: string, startedAt: Date) {
    // The poller and the writer can both see a failure. Only the one that
    // changes this attempt to FAILED can return its week. A counter error
    // rolls back both changes so a later poll can still recover the week.
    return this._transaction.model.$transaction(async (tx) => {
      const where = {
        organizationId: orgId,
        id: weekId,
        startedAt,
        status: OursCaptionWeekStatus.WRITING,
      };
      const attempt = await tx.oursCaptionWeek.findFirst({
        where,
        select: { claimedPeriod: true },
      });
      if (!attempt) {
        return { count: 0 };
      }
      const failed = await tx.oursCaptionWeek.updateMany({
        where,
        data: { status: OursCaptionWeekStatus.FAILED, errorMessage, claimedPeriod: null },
      });
      // Older rows have no proof of a claim. Never infer a period from
      // today's plan, which may have renewed or replaced a trial.
      if (failed.count === 1 && attempt.claimedPeriod) {
        await tx.oursUsageCounter.updateMany({
          where: {
            organizationId: orgId,
            period: attempt.claimedPeriod,
            metric: 'captionWeeks',
            used: { gt: 0 },
          },
          data: { used: { decrement: 1 } },
        });
      }
      return failed;
    });
  }

  // Only one approval can win: the update matches a draft still waiting, with
  // the text the post is built from (an edit or rewrite in between makes the
  // claim fail rather than schedule the old wording), at the version the
  // owner saw (QA R11-003: any change since, in another tab, fails it too).
  // That version stays until its calendar post is saved, so an approval that
  // comes to nothing leaves the post as they saw it.
  async claimForApproval(orgId: string, id: string, integrationId: string, text: string, updatedAt: Date) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: {
        organizationId: orgId,
        id,
        status: OursCaptionStatus.PENDING_APPROVAL,
        text,
        updatedAt,
      },
      data: {
        status: OursCaptionStatus.APPROVED,
        integrationId,
        approvedAt: new Date(),
        updatedAt,
      },
    });
    return count === 1;
  }

  // The owner's yes to a post that is scheduled once their paid plan has
  // started, or null to take it back. Given, the post's version stays as it is
  // (updatedAt, as just read): the yes is about that one. Taken back, it gets a
  // new one, so a post being scheduled at that moment isn't.
  async setApprovedAhead(orgId: string, id: string, yes: Prisma.InputJsonValue | null, updatedAt: Date) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, id, status: OursCaptionStatus.PENDING_APPROVAL, updatedAt },
      data: yes ? { approvedAhead: yes, updatedAt } : { approvedAhead: Prisma.DbNull },
    });
    return count === 1;
  }

  // graphicPath: the image attached to the post (a graphic or the owner's
  // photo); imageMadeWithAi: that image was touched up with AI; photoAttached:
  // it was the owner's photo. A photo chosen but not attached (photo
  // touch-ups switched off since) is let go of, so Results never counts the
  // post as one with the owner's photo.
  // tx: in the step that saves the calendar post, and only while the draft is
  // still being approved.
  setPostId(
    orgId: string,
    id: string,
    postId: string,
    graphicPath: string | null = null,
    imageMadeWithAi = false,
    photoAttached = false,
    tx?: Prisma.TransactionClient
  ) {
    return (tx ?? this._draft.model).oursCaptionDraft.updateMany({
      where: { organizationId: orgId, id, ...(tx && { status: OursCaptionStatus.APPROVED, postId: null }) },
      data: { postId, graphicPath, imageMadeWithAi, ...(photoAttached ? {} : { photoId: null }) },
    });
  }

  // null = automatic. Only while the caption is still waiting for approval.
  // Choosing a graphic puts away the owner's photo, if one was chosen.
  async setGraphicLayout(orgId: string, id: string, graphicLayout: string | null) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: {
        organizationId: orgId,
        id,
        status: OursCaptionStatus.PENDING_APPROVAL,
      },
      data: { graphicLayout, photoId: null },
    });
    return count === 1;
  }

  // Photo touch-ups: a post still waiting for approval that has the photo
  // `from` (null: its graphic) gets `to` instead (null: its graphic again).
  // A post that has another picture by now keeps it.
  async swapPhoto(orgId: string, id: string, from: string | null, to: string | null) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: {
        organizationId: orgId,
        id,
        photoId: from,
        status: OursCaptionStatus.PENDING_APPROVAL,
      },
      data: { photoId: to },
    });
    return count === 1;
  }

  // Back to waiting, exactly as it was. QA R11-003: with the version the
  // owner saw (updatedAt, as read before the claim), so their retry isn't
  // refused as a change. Only a month's news gives a claimed post a new version
  // meanwhile (month.repository.ts), and it keeps that one.
  async releaseApproval(orgId: string, id: string, updatedAt: Date) {
    const where: Prisma.OursCaptionDraftWhereInput = { organizationId: orgId, id, status: OursCaptionStatus.APPROVED, postId: null };
    const data: Prisma.OursCaptionDraftUpdateManyMutationInput = { status: OursCaptionStatus.PENDING_APPROVAL, integrationId: null, approvedAt: null };
    const kept = await this._draft.model.oursCaptionDraft.updateMany({ where: { ...where, updatedAt }, data: { ...data, updatedAt } });
    if (kept.count) return kept;
    return this._draft.model.oursCaptionDraft.updateMany({ where, data });
  }

  // Posts approved before then that have no calendar post. Not ones whose time
  // is long past: nothing can be done about those.
  cutOffApprovals(approvedBefore: Date, orgId?: string) {
    return this._draft.model.oursCaptionDraft.findMany({
      where: {
        ...(orgId && { organizationId: orgId }),
        status: OursCaptionStatus.APPROVED,
        postId: null,
        approvedAt: { lt: approvedBefore },
        scheduledFor: { gt: dayjs().subtract(1, 'day').toDate() },
      },
      select: { id: true, organizationId: true, integrationId: true, approvedAt: true, scheduledFor: true, text: true, updatedAt: true },
    });
  }

  // Milestone 5: review. Every change below only applies while the caption is
  // still waiting (or, for restore, rejected), so an approved caption, whose
  // post already exists, can never change underneath it.
  private async whileStatus(
    orgId: string,
    id: string,
    status: OursCaptionStatus,
    data: Prisma.OursCaptionDraftUpdateManyMutationInput
  ) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, id, status },
      data,
    });
    return count === 1;
  }

  // QA R13-001: only over the version the editor opened (updatedAt, as the
  // service checked it). A change since, in another tab, fails it.
  async editText(orgId: string, id: string, text: string, updatedAt: Date) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, id, status: OursCaptionStatus.PENDING_APPROVAL, updatedAt },
      data: { text, editedAt: new Date(), ...noPrevious },
    });
    return count === 1;
  }

  // back to the version before the AI rewrites
  keepPrevious(
    orgId: string,
    id: string,
    previous: { text: string; facts: Prisma.InputJsonValue; editedAt: Date | null }
  ) {
    return this.whileStatus(orgId, id, OursCaptionStatus.PENDING_APPROVAL, {
      text: previous.text,
      facts: previous.facts,
      editedAt: previous.editedAt,
      ...noPrevious,
    });
  }

  reject(orgId: string, id: string) {
    return this.whileStatus(orgId, id, OursCaptionStatus.PENDING_APPROVAL, {
      status: OursCaptionStatus.REJECTED,
      rejectedAt: new Date(),
      approvedAhead: Prisma.DbNull,
    });
  }

  // the posts a hands-off month's idea has on its other channels
  sameIdea(orgId: string, draft: Pick<StoredCaptionDraft, 'id' | 'weekId' | 'monthIdea'>) {
    return this._draft.model.oursCaptionDraft.findMany({
      where: { organizationId: orgId, weekId: draft.weekId, monthIdea: draft.monthIdea, id: { not: draft.id } },
      select: { status: true, rejectReason: true },
    });
  }

  restore(orgId: string, id: string) {
    return this.whileStatus(orgId, id, OursCaptionStatus.REJECTED, {
      status: OursCaptionStatus.PENDING_APPROVAL,
      rejectedAt: null,
      rejectReason: null,
    });
  }

  // Content engine E1: why the owner rejected it (optional, while rejected).
  // Only a changed reason adds evidence, even on simultaneous taps.
  // Include empty reasons explicitly because Prisma excludes null from 'not'.
  async setRejectReason(orgId: string, id: string, reason: string) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: {
        organizationId: orgId,
        id,
        status: OursCaptionStatus.REJECTED,
        OR: [{ rejectReason: null }, { rejectReason: { not: reason } }],
      },
      data: { rejectReason: reason },
    });
    if (count === 1) {
      return 'changed' as const;
    }
    // A retry that changed nothing may now see a newer answer from another
    // tab. Refresh the week without overwriting it. Restored posts still fail.
    const rejected = await this._draft.model.oursCaptionDraft.findFirst({
      where: { organizationId: orgId, id, status: OursCaptionStatus.REJECTED },
      select: { id: true },
    });
    return rejected ? ('unchanged' as const) : null;
  }

  // Takes one of the caption's AI rewrites before the (billed) call is made,
  // so double clicks can't go past the limit. giveBackRewrite returns it when
  // the call failed without being billed.
  // QA R11-003: the post's version (updatedAt, as just read) stays as it is,
  // since only a saved rewrite changes the post. A change since fails it.
  async claimRewrite(orgId: string, id: string, max: number, updatedAt: Date) {
    const { count } = await this._draft.model.oursCaptionDraft.updateMany({
      where: {
        organizationId: orgId,
        id,
        status: OursCaptionStatus.PENDING_APPROVAL,
        rewriteCount: { lt: max },
        updatedAt,
      },
      data: { rewriteCount: { increment: 1 }, updatedAt },
    });
    return count === 1;
  }

  // previous: the version before the first of the rewrites since the owner
  // last chose a text, so going back after two rewrites returns the original
  saveRewrite(
    orgId: string,
    id: string,
    body: {
      text: string;
      facts: Prisma.InputJsonValue;
      previous: { text: string; facts: Prisma.InputJsonValue; editedAt: Date | null };
    }
  ) {
    return this.whileStatus(orgId, id, OursCaptionStatus.PENDING_APPROVAL, {
      text: body.text,
      facts: body.facts,
      editedAt: null,
      previousText: body.previous.text,
      previousFacts: body.previous.facts,
      previousEditedAt: body.previous.editedAt,
    });
  }

  // QA R11-003: the version stays as it was claimed, unless the post has
  // changed meanwhile (then it has a new version anyway)
  async giveBackRewrite(orgId: string, id: string, updatedAt: Date) {
    const kept = await this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, id, rewriteCount: { gt: 0 }, updatedAt },
      data: { rewriteCount: { decrement: 1 }, updatedAt },
    });
    if (kept.count) return kept;
    return this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, id, rewriteCount: { gt: 0 } },
      data: { rewriteCount: { decrement: 1 } },
    });
  }
}
