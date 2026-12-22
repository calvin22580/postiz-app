// OURS (2026-12-22): the guided first week's own rows, and the few facts it
// reads from the workspace. Every query is scoped to one organisation, except
// the sweep's two lookups of which workspaces to look at next.
import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const signup = { period: 'lifetime', metric: 'publicTrialSignups' };

@Injectable()
export class FirstWeekRepository {
  constructor(
    private _weeks: PrismaRepository<'oursFirstWeek'>,
    private _answers: PrismaRepository<'oursFirstWeekAnswer'>,
    private _signups: PrismaRepository<'oursUsageCounter'>,
    private _plans: PrismaRepository<'oursAutumnCustomer'>,
    private _organisations: PrismaRepository<'organization'>,
    private _channels: PrismaRepository<'integration'>,
    private _posts: PrismaRepository<'post'>
  ) {}

  find(orgId: string) {
    return this._weeks.model.oursFirstWeek.findUnique({ where: { organizationId: orgId } });
  }

  // When this workspace came through the public sign-up, or null.
  async signedUpAt(orgId: string) {
    const row = await this._signups.model.oursUsageCounter.findUnique({
      where: { organizationId_period_metric: { organizationId: orgId, ...signup } },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  // Workspaces that signed up since then and have no row yet.
  async notEnrolled(since: Date, take = 500) {
    const rows = await this._signups.model.oursUsageCounter.findMany({
      where: { ...signup, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' }, take, select: { organizationId: true },
    });
    const ids = rows.map((row) => row.organizationId);
    const known = await this._weeks.model.oursFirstWeek.findMany({
      where: { organizationId: { in: ids } }, select: { organizationId: true },
    });
    const enrolled = new Set(known.map((row) => row.organizationId));
    return ids.filter((id) => !enrolled.has(id));
  }

  // Null for a closed business, and for a free trial carried over from before
  // the move to Autumn, which never charges and isn't a new sign-up.
  async enrol(orgId: string) {
    const [organisation, plan] = await Promise.all([
      this._organisations.model.organization.findFirst({ where: { id: orgId, deletedAt: null }, select: { id: true } }),
      this.plan(orgId),
    ]);
    if (!organisation || !plan || plan.carriedTrialEndsAt) return null;
    return this._weeks.model.oursFirstWeek.upsert({
      where: { organizationId: orgId }, create: { organizationId: orgId }, update: {},
    });
  }

  plan(orgId: string) {
    return this._plans.model.oursAutumnCustomer.findUnique({
      where: { organizationId: orgId },
      select: { status: true, trialEndsAt: true, periodEnd: true, carriedTrialEndsAt: true },
    });
  }

  channels(orgId: string) {
    return this._channels.model.integration.findMany({
      where: { organizationId: orgId, deletedAt: null, type: 'social' },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, name: true, customName: true, picture: true, providerIdentifier: true, createdAt: true,
        disabled: true, refreshNeeded: true, inBetweenSteps: true, internalId: true, rootInternalId: true,
      },
    });
  }

  // The first posts that were scheduled, not their comments and not drafts.
  posts(orgId: string) {
    return this._posts.model.post.findMany({
      where: {
        organizationId: orgId, deletedAt: null, parentPostId: null, state: { in: ['QUEUE', 'PUBLISHED', 'ERROR'] },
      },
      orderBy: { publishDate: 'asc' }, take: 100,
      select: {
        id: true, state: true, publishDate: true, publishedAt: true, releaseURL: true, createdAt: true,
        integration: { select: { name: true, customName: true, providerIdentifier: true } },
      },
    });
  }

  update(orgId: string, data: Prisma.OursFirstWeekUpdateManyMutationInput) {
    return this._weeks.model.oursFirstWeek.updateMany({ where: { organizationId: orgId }, data });
  }

  // The owner, as they are now. Never a deleted or unactivated one.
  async owner(orgId: string) {
    const org = await this._organisations.model.organization.findFirst({
      where: { id: orgId, deletedAt: null },
      select: {
        users: {
          where: { role: Role.SUPERADMIN, disabled: false, user: { deletedAt: null, activated: true } },
          orderBy: { createdAt: 'asc' }, take: 1,
          select: { user: { select: { id: true, email: true } } },
        },
      },
    });
    return org?.users[0]?.user ?? null;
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
  async claimReminder(orgId: string, userId: string, sent: number, next: number, now = new Date()) {
    const { count } = await this._weeks.model.oursFirstWeek.updateMany({
      where: {
        organizationId: orgId, remindersSent: sent, reminders: true, remindersUserId: userId,
        remindersStoppedAt: null, publishedAt: null, leftAt: null,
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

  // The first answer stands: a second tab can't replace it.
  async answer(orgId: string, data: { question: string; choice: string | null; note: string | null }) {
    await this._answers.model.oursFirstWeekAnswer.upsert({
      where: { organizationId_question: { organizationId: orgId, question: data.question } },
      create: { organizationId: orgId, ...data }, update: {}, select: { id: true },
    });
  }
}
