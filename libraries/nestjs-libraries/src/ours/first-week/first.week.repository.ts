// OURS (2026-12-22): the guided first week's own rows, and the few facts it
// reads from the workspace. Every query is scoped to one organisation, except
// the sweep's two lookups of which workspaces to look at next.
import { Injectable } from '@nestjs/common';
import type { Post } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const signup = { period: 'lifetime', metric: 'publicTrialSignups' };

@Injectable()
export class FirstWeekRepository {
  constructor(
    private _weeks: PrismaRepository<'oursFirstWeek'>,
    private _answers: PrismaRepository<'oursFirstWeekAnswer'>,
    private _signups: PrismaRepository<'oursUsageCounter'>,
    private _plans: PrismaRepository<'oursAutumnCustomer'>,
    private _channels: PrismaRepository<'integration'>,
    private _posts: PrismaRepository<'post'>,
    private _transaction: PrismaTransaction
  ) {}

  find(orgId: string) {
    return this._weeks.model.oursFirstWeek.findUnique({ where: { organizationId: orgId } });
  }

  // When this workspace came through the public sign-up or an owner
  // invitation (the same row), or null.
  async signedUpAt(orgId: string) {
    const row = await this._signups.model.oursUsageCounter.findUnique({
      where: { organizationId_period_metric: { organizationId: orgId, ...signup } },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  // Workspaces that signed up since then and have no row yet. Reads every
  // page: some never get a row, and they mustn't hide the ones behind them.
  async notEnrolled(since: Date, take = 500) {
    const missing: string[] = [];
    for (let skip = 0; ; skip += take) {
      const rows = await this._signups.model.oursUsageCounter.findMany({
        where: { ...signup, createdAt: { gte: since } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], skip, take, select: { organizationId: true },
      });
      const ids = rows.map((row) => row.organizationId);
      const known = await this._weeks.model.oursFirstWeek.findMany({
        where: { organizationId: { in: ids } }, select: { organizationId: true },
      });
      const enrolled = new Set(known.map((row) => row.organizationId));
      missing.push(...ids.filter((id) => !enrolled.has(id)));
      if (rows.length < take) return missing;
    }
  }

  // Writes only for a business that is still open, and holds its row until
  // the write is in: it can't be deleted, and so erased, in between.
  private whileOpen(orgId: string, write: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.organization.updateMany({ where: { id: orgId, deletedAt: null }, data: { deletedAt: null } });
      if (count) await write(tx);
    });
  }

  // Null for a closed business, and for a free trial carried over from before
  // the move to Autumn, which never charges and isn't a new sign-up.
  async enrol(orgId: string) {
    const plan = await this.plan(orgId);
    if (!plan || plan.carriedTrialEndsAt) return null;
    // the sweep and the owner's first look can get here together: an upsert
    // that changes nothing would fail for one of them
    await this.whileOpen(orgId, (tx) =>
      tx.oursFirstWeek.createMany({ data: { organizationId: orgId }, skipDuplicates: true }));
    return this.find(orgId);
  }

  plan(orgId: string) {
    return this._plans.model.oursAutumnCustomer.findUnique({
      where: { organizationId: orgId },
      select: { status: true, planStartedAt: true, trialEndsAt: true, periodEnd: true, carriedTrialEndsAt: true, currency: true, planId: true },
    });
  }

  channels(orgId: string) {
    return this._channels.model.integration.findMany({
      where: { organizationId: orgId, deletedAt: null, type: 'social' },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, name: true, customName: true, profile: true, providerIdentifier: true, createdAt: true,
        disabled: true, refreshNeeded: true, inBetweenSteps: true, internalId: true, rootInternalId: true,
      },
    });
  }

  // At most one of each: the first post that is out, the next one due and the
  // last that didn't go out. Never a comment or a draft.
  async posts(orgId: string) {
    const [out, due, failed] = await Promise.all([
      this.post(orgId, 'PUBLISHED', 'asc'), this.post(orgId, 'QUEUE', 'asc'), this.post(orgId, 'ERROR', 'desc'),
    ]);
    return [out, due, failed].flatMap((post) => post ?? []);
  }

  private post(orgId: string, state: 'PUBLISHED' | 'QUEUE' | 'ERROR', publishDate: Prisma.SortOrder) {
    return this._posts.model.post.findFirst({
      where: { organizationId: orgId, deletedAt: null, parentPostId: null, state },
      orderBy: { publishDate },
      select: {
        id: true, state: true, group: true, batchId: true, publishDate: true, publishedAt: true, releaseURL: true, createdAt: true,
        integration: { select: { id: true, name: true, customName: true } },
      },
    });
  }

  // How one post stands on each channel it was written for. Every channel's
  // copy has a group of its own; the batch is what they share, and a post from
  // before batches has only its group. Once one is out, a copy tried again has
  // a later date.
  sentTogether(orgId: string, { batchId, group, publishDate, state }: Pick<Post, 'batchId' | 'group' | 'publishDate' | 'state'>) {
    return this._posts.model.post.findMany({
      where: {
        organizationId: orgId, deletedAt: null, parentPostId: null,
        ...(batchId ? { batchId } : { group }), ...(batchId && state === 'PUBLISHED' ? {} : { publishDate }),
      },
      orderBy: { integration: { createdAt: 'asc' } }, distinct: ['integrationId', 'state'],
      select: { integrationId: true, state: true, publishDate: true },
    });
  }

  // When the first post from then on is due, or went out. Not a failed one.
  async nextPlanned(orgId: string, from?: Date) {
    const post = await this._posts.model.post.findFirst({
      where: {
        organizationId: orgId, deletedAt: null, parentPostId: null, state: { in: ['QUEUE', 'PUBLISHED'] },
        ...(from ? { publishDate: { gte: from } } : {}),
      },
      orderBy: { publishDate: 'asc' }, select: { publishDate: true },
    });
    return post?.publishDate ?? null;
  }

  update(orgId: string, data: Prisma.OursFirstWeekUpdateManyMutationInput) {
    return this._weeks.model.oursFirstWeek.updateMany({ where: { organizationId: orgId }, data });
  }

  // The stop link: the row's own id, so it works whoever is signed in.
  async stopReminders(id: string) {
    await this._weeks.model.oursFirstWeek.updateMany({
      where: { id, remindersStoppedAt: null }, data: { remindersStoppedAt: new Date() },
    });
  }

  async due(now = new Date(), take = 50) {
    const rows = await this._weeks.model.oursFirstWeek.findMany({
      where: { checkAt: { lte: now } }, orderBy: { checkAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // Only one worker, in any container, looks at a workspace at a time.
  async claim(orgId: string, until: Date, now = new Date()) {
    const { count } = await this._weeks.model.oursFirstWeek.updateMany({
      where: { organizationId: orgId, checkAt: { lte: now } }, data: { checkAt: until },
    });
    return count === 1;
  }

  // Each email is marked as sent before it goes, so it can never go twice.
  async claimWelcome(orgId: string, now = new Date()) {
    const { count } = await this._weeks.model.oursFirstWeek.updateMany({
      where: { organizationId: orgId, welcomeSentAt: null, leftAt: null }, data: { welcomeSentAt: now },
    });
    return count === 1;
  }

  // Also the last check that the owner still wants it and still needs it.
  // A yes given again since then starts the wait again.
  async claimReminder(orgId: string, userId: string, askedAt: Date, sent: number, next: number, now = new Date()) {
    const { count } = await this._weeks.model.oursFirstWeek.updateMany({
      where: {
        organizationId: orgId, remindersSent: sent, reminders: true, remindersUserId: userId, remindersAt: askedAt,
        remindersStoppedAt: null, dismissedAt: null, publishedAt: null, leftAt: null,
      },
      data: { remindersSent: next, lastReminderAt: now },
    });
    return count === 1;
  }

  async answered(orgId: string) {
    const rows = await this._answers.model.oursFirstWeekAnswer.findMany({
      where: { organizationId: orgId }, select: { question: true },
    });
    return rows.map((row) => row.question);
  }

  // The first answer stands: a second tab can't replace it, or add why they
  // left to why they stayed.
  async answer(orgId: string, data: { question: string; choice: string | null; note: string | null }) {
    await this.whileOpen(orgId, async (tx) => {
      const last = ['stay', 'leave'];
      const same = last.includes(data.question) ? last : [data.question];
      if (await tx.oursFirstWeekAnswer.count({ where: { organizationId: orgId, question: { in: same } } })) return;
      await tx.oursFirstWeekAnswer.createMany({ data: { organizationId: orgId, ...data }, skipDuplicates: true });
    });
  }
}
