// OURS (2026-12-17): share the same lock order with supervised dispatch.
import type { Prisma } from '@prisma/client';
import type { CalendarRepository } from './calendar.repository';
import { calendarConflict } from './calendar.editor';

// A Repeatable Read snapshot alone does not conflict with revocation. Write
// the exact stored timestamps back under matching predicates before commit.
// PostgreSQL now serialises each row with removal/reset, without advancing
// @updatedAt, changing roles or undoing another writer's changes.
export type CalendarMember = Awaited<ReturnType<CalendarRepository['member']>>;
export async function lockCalendarAccess(tx: Prisma.TransactionClient, organizationId: string, member: CalendarMember, role?: 'SUPERADMIN') {
  const { id, userId, updatedAt, user, organization } = member;
  // Hosted evidence locks the organisation before any membership. Take
  // our conditional write first too, including ordinary Calendar saves.
  const business = await tx.organization.updateMany({
    where: { id: organizationId, deletedAt: null, updatedAt: organization.updatedAt },
    data: { updatedAt: organization.updatedAt },
  });
  if (business.count !== 1) throw calendarConflict();

  const membership = await tx.userOrganization.updateMany({
    where: { organizationId, userId, id, updatedAt, disabled: false, ...(role && { role }) },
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
}
