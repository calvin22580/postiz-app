// OURS (2026-12-17): isolate scheduler sandbox checks from payment activation.
import { afterCommit, reconcile, save, type SchedulerHold } from './autumn/scheduler';
// OURS: the signed-in editor saves each channel before moving to the next.
import { calendarAlreadySaved, type CalendarAttempt } from './calendar.attempt';
import { calendarConflict, checkCalendarEdits, type CalendarSession } from './calendar.editor';
import type { StandardReservation } from './standard.period';
import { lockStandard, requirePayment } from './standard.write';
import { ConflictException, Injectable } from '@nestjs/common';
import { type Post, Prisma } from '@prisma/client';
import type { Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export type CalendarWrite<P> = <T>(post: P, write: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;

// PostsService's generic write callback returns createOrUpdatePost's result
// for a channel. It can still fail in follow-up work after this commit.
export const savedRootId = (result: unknown) =>
  (result as { posts?: { id: string }[] })?.posts?.[0]?.id;

const select = {
  id: true, state: true, integrationId: true, parentPostId: true, deletedAt: true, updatedAt: true,
  group: true, creationMethod: true, content: true, publishDate: true,
} as const;
type SavedPost = Pick<Post, keyof typeof select>;
type CalendarEdit = {
  post: Edit; existing: Map<string, SavedPost>; session: CalendarSession;
  attempt?: CalendarAttempt; requested?: CalendarAttempt[];
};

@Injectable()
export class CalendarRepository {
  constructor(
    private _post: PrismaRepository<'post' | 'userOrganization' | 'oursCalendarSave'>,
    private _transaction: PrismaTransaction
  ) {}

  async assertUnsaved(organizationId: string, attempts: CalendarAttempt[], conflictingId?: string) {
    const saved = await this._post.model.oursCalendarSave.findMany({
      where: { organizationId, OR: attempts }, select: { integrationId: true },
    });
    const ids = saved.map(row => row.integrationId);
    // A previous channel can have committed in this request. Its key alone
    // cannot explain a constraint failure or justify stopping a transaction retry.
    if (ids.length && (conflictingId === undefined || ids.includes(conflictingId))) {
      throw calendarAlreadySaved(ids);
    }
  }

  // A new invitation creates a different membership, even for the same
  // account and business. Bind its identity and version to the opened post.
  async member(organizationId: string, session: CalendarSession, db = this._post.model) {
    if (!session) throw calendarConflict();
    const member = await db.userOrganization.findFirst({
      where: {
        organizationId, userId: session.userId, disabled: false,
        organization: { deletedAt: null },
        user: { activated: true, deletedAt: null, sessionsValidAfter: session.sessionsValidAfter },
      },
      select: {
        id: true, userId: true, updatedAt: true,
        user: { select: { updatedAt: true } },
        organization: { select: { updatedAt: true } },
      },
    });
    if (!member) throw calendarConflict();
    return { ...member, sessionsValidAfter: session.sessionsValidAfter };
  }

  async existing(orgId: string, posts: Edit[], db = this._post.model) {
    const ids = posts.flatMap(post => post.value.map(part => part.id)).filter(Boolean);
    const groups = new Set(posts.map(post => post.group).filter(Boolean));
    const read = (ids: string[], groups: string[]) => db.post.findMany({
      where: {
        organizationId: orgId,
        OR: [{ id: { in: ids } }, { group: { in: groups }, deletedAt: null }],
      },
      select,
    });
    // Read the potential sweeps as well as the submitted IDs. A reply may
    // belong to a group the editor never mentioned. Load its entire stored
    // chain in one more query, regardless of the depth of the reply.
    const rows = ids.length || groups.size ? await read(ids, [...groups]) : [];
    const existing = new Map(rows.map(row => [row.id, row]));
    const sources = new Set(rows.map(row => row.group).filter(group => !groups.has(group)));
    const parents = rows.map(row => row.parentPostId).filter(id => id && !existing.has(id));
    if (sources.size || parents.length) {
      const ancestors = await read(parents, [...sources]);
      for (const row of ancestors) existing.set(row.id, row);
      // A legacy WEB parent may itself be outside the child's group.
      // Don't overlook a competing root there either.
      const extra = ancestors.map(row => row.group).filter(group => !groups.has(group) && !sources.has(group));
      if (extra.length) {
        for (const row of await read([], extra)) existing.set(row.id, row);
      }
    }
    return existing;
  }

  // A free queued edit must not turn into a retry or a draft approval while
  // we're reserving the other channels. Check the original row again in the
  // same snapshot as the upsert. A competing write then aborts this channel.
  async save<T>(
    orgId: string, before: SavedPost | undefined, write: (tx: Prisma.TransactionClient) => Promise<T>,
    member?: CalendarMember, edit?: CalendarEdit, reserved?: StandardReservation, hold?: SchedulerHold
  ) {
    if (before?.creationMethod === 'MCP' && !member) throw calendarConflict();
    const proof = hold && await reconcile(this._transaction.model, orgId);
    const conflict = member ? calendarConflict : () => new ConflictException('This post changed. Refresh your calendar and try again.');
    const attempt = (retry: boolean) => this._transaction.model.$transaction(async (tx) => {
      // A preflight miss cannot authorise a write. Insert first, so even
      // workers with different snapshots contend on the same unique key.
      // Rollback (including P2034) frees it along with the post changes.
      if (edit?.attempt) {
        await tx.oursCalendarSave.create({
          data: { organizationId: orgId, ...edit.attempt }, select: { id: true },
        });
      }
      if (edit) {
        const current = await this.existing(orgId, [edit.post], tx);
        checkCalendarEdits([edit.post], current, edit.session, member, orgId);
        await checkOriginalThread(tx, orgId, edit, current);
      }
      if (before) {
        const { id, state, integrationId, parentPostId, updatedAt } = before;
        const unchanged = await tx.post.findUnique({
          where: {
            id, organizationId: orgId, state, integrationId, parentPostId, updatedAt, deletedAt: null,
            ...(member && {
              group: before.group, creationMethod: before.creationMethod, content: before.content, publishDate: before.publishDate,
            }),
          },
          select: { id: true },
        });
        if (!unchanged) throw conflict();
      }
      // A revocation can also cause P2034. Refuse it before replaying the
      // write, then take the original access locks in the same order as usual.
      if (retry) {
        const active = await this.member(orgId, edit.session, tx);
        if (active.id !== member.id || +active.updatedAt !== +member.updatedAt ||
            +active.user.updatedAt !== +member.user.updatedAt ||
            +active.organization.updatedAt !== +member.organization.updatedAt) throw calendarConflict();
      }
      // OURS (2026-12-17): pin the reserved subscription until commit.
      // Check time again after any post and access locks.
      const billing = reserved && await lockStandard(tx, orgId);
      if (billing) requirePayment(billing, reserved);
      const result = proof ? await save(tx, orgId, proof, hold, write) : await write(tx);
      if ((edit?.attempt || (hold && (edit || !before))) && !savedRootId(result)) throw conflict();
      if (member) await lockCalendarAccess(tx, orgId, member);
      if (proof && Date.now() >= proof.through) throw conflict();
      if (billing) requirePayment(billing, reserved);
      return result;
    }, { isolationLevel: 'RepeatableRead' });
    // OURS (2026-12-17): Only replay a rolled-back membership-checked channel transaction. Reservations,
    // confirmations, provider work and workflow dispatch are outside it.
    for (const retry of [false, true]) {
      try {
        const result = await attempt(retry);
        if (proof) await afterCommit(this._transaction.model, orgId);
        return result;
      } catch (error) {
        if (edit?.attempt && error instanceof Prisma.PrismaClientKnownRequestError) {
          // Check outside the aborted snapshot. Another unique constraint
          // or a timeout alone cannot establish that this channel saved.
          if (error.code === 'P2002' || error.code === 'P2034') {
            await this.assertUnsaved(orgId, edit.requested ?? [edit.attempt], edit.attempt.integrationId);
          }
          if (error.code === 'P2002' || error.code === 'P2028') throw conflict();
        }
        if ((error as Prisma.PrismaClientKnownRequestError)?.code !== 'P2034') throw error;
        if (!member || !edit || !(error instanceof Prisma.PrismaClientKnownRequestError)) throw conflict();
      }
    }
    throw conflict();
  }
}

// A fresh lookup alone could accept a reply moved or detached since preflight.
// Check the original links even on a retry. Upserts conflict with concurrent
// writes to submitted rows under Repeatable Read. Pin any other ancestors
// too, without changing their version, e.g. when promoting a WEB reply.
async function checkOriginalThread(
  tx: Prisma.TransactionClient, organizationId: string, edit: CalendarEdit, current: Map<string, SavedPost>
) {
  const submitted = new Set(edit.post.value.map(part => part.id).filter(Boolean));
  const checked = new Set<string>();
  for (let id of submitted) {
    while (id && !checked.has(id)) {
      checked.add(id);
      const before = edit.existing.get(id);
      const row = current.get(id);
      if (!before && !row) break;
      if (!before || !row || row.deletedAt || row.group !== before.group ||
          row.parentPostId !== before.parentPostId || row.integrationId !== before.integrationId ||
          row.creationMethod !== before.creationMethod || +row.updatedAt !== +before.updatedAt ||
          row.content !== before.content || row.state !== before.state ||
          row.publishDate?.getTime() !== before.publishDate?.getTime()) throw calendarConflict();
      if (!submitted.has(id)) {
        const { count } = await tx.post.updateMany({
          where: { organizationId, id, deletedAt: null, updatedAt: row.updatedAt },
          data: { updatedAt: row.updatedAt },
        });
        if (count !== 1) throw calendarConflict();
      }
      id = row.parentPostId;
    }
  }
}

// A Repeatable Read snapshot alone does not conflict with revocation. Write
// the exact stored timestamps back under matching predicates before commit.
// PostgreSQL now serialises each row with removal/reset, without advancing
// @updatedAt, changing roles or undoing another writer's changes.
type CalendarMember = Awaited<ReturnType<CalendarRepository['member']>>;
async function lockCalendarAccess(tx: Prisma.TransactionClient, organizationId: string, member: CalendarMember) {
  const { id, userId, updatedAt, user, organization } = member;
  const membership = await tx.userOrganization.updateMany({
    where: { organizationId, userId, id, updatedAt, disabled: false },
    data: { updatedAt },
  });
  if (membership.count !== 1) throw calendarConflict();

  const account = await tx.user.updateMany({
    where: {
      id: userId, activated: true, deletedAt: null, sessionsValidAfter: member.sessionsValidAfter,
      updatedAt: user.updatedAt, organizations: { some: { id, organizationId } },
    },
    data: { updatedAt: user.updatedAt },
  });
  if (account.count !== 1) throw calendarConflict();

  const business = await tx.organization.updateMany({
    where: { id: organizationId, deletedAt: null, updatedAt: organization.updatedAt },
    data: { updatedAt: organization.updatedAt },
  });
  if (business.count !== 1) throw calendarConflict();
}
