// OURS (2026-12-17): recognise restrictions independently of permission.
// Only scoped channel reads supply keys to global occupancy counts.
import { ConflictException } from '@nestjs/common';
import type { OursFacebookPilot, Prisma } from '@prisma/client';
import { lockCalendarAccess } from '../plans/calendar.access';
import { pilotBoot } from './facebook.capability';

export type Destination = Pick<OursFacebookPilot, 'organizationId' | 'integrationId' | 'pageId' | 'ownerId'>;
export type PageStore = Pick<Prisma.TransactionClient,
  'integration' | 'oursFacebookControl' | 'oursFacebookScope' | 'oursFacebookGrant' | 'oursFacebookPilot' |
  'oursFacebookIntent' | 'oursFacebookPublish' | 'oursUsageCounter' | 'userOrganization' | 'post'>;
export type PageChecks = Map<string, string | null>;

export function conflict(): never {
  throw new ConflictException('This post is on hold. Check Calendar and the Page before making any changes.');
}

// Retained legacy bindings can only restrict, never enable.
function configuredDestination(organizationId: string, integrationId: string, pageId: string) {
  try {
    const selected = JSON.parse(process.env.OURS_FACEBOOK_PILOT || 'null');
    return Array.isArray(selected) && (
      (selected[0] === organizationId && selected[1] === integrationId) ||
      selected[2] === pageId
    );
  } catch {
    return false;
  }
}

export function activePage({ organizationId, integrationId, pageId }: Destination): Prisma.IntegrationWhereInput {
  return {
    organizationId, id: integrationId, internalId: pageId, providerIdentifier: 'facebook',
    type: 'social', disabled: false, deletedAt: null, refreshNeeded: false, inBetweenSteps: false,
    token: { not: '' }, rootInternalId: { notIn: ['', pageId] },
    OR: [{ tokenExpiration: null }, { tokenExpiration: { gt: new Date() } }],
  };
}

export function canPost(scopes: string | null) {
  try {
    const values = JSON.parse(scopes || 'null');
    return Array.isArray(values) && values.includes('pages_manage_posts');
  } catch {
    return false;
  }
}

export function markers(db: PageStore, organizationId: string) {
  return db.oursUsageCounter.findMany({
    where: { organizationId, period: 'lifetime', metric: { in: ['publicTrialSignups', 'schedulerTrialSignups'] } },
    select: { metric: true, used: true },
  });
}

export function validScope(customer: boolean, rows: Awaited<ReturnType<typeof markers>>) {
  return customer ? rows.length === 2 && rows.every(row => row.used === 1)
    : !rows.some(row => row.metric === 'schedulerTrialSignups');
}

export function ownerWhere(organizationId: string, ownerId: string): Prisma.UserOrganizationWhereInput {
  return {
    organizationId, userId: ownerId, role: 'SUPERADMIN', disabled: false,
    user: { activated: true, deletedAt: null }, organization: { deletedAt: null },
  };
}

export async function lockOwner(tx: Prisma.TransactionClient, organizationId: string, ownerId: string) {
  const member = await tx.userOrganization.findFirst({
    where: ownerWhere(organizationId, ownerId),
    select: {
      id: true, userId: true, updatedAt: true,
      user: { select: { updatedAt: true, sessionsValidAfter: true } },
      organization: { select: { updatedAt: true } },
    },
  });
  if (!member) conflict();
  await lockCalendarAccess(tx, organizationId, { ...member, sessionsValidAfter: member.user.sessionsValidAfter });
  return member.id;
}

// Missing map entry = ordinary. A present null entry is fenced, including
// during a read for cancellation. Never infer permission from the DTO.
export async function pageChecks(
  db: PageStore, organizationId: string, ids: string[], ownerId?: string,
  ordinaryPage?: string
): Promise<PageChecks> {
  const result: PageChecks = new Map();
  const unique = [...new Set(ids)];
  if (!organizationId || unique.some(id => !id)) conflict();
  if (!unique.length) return result;
  const channels = await db.integration.findMany({
    where: { organizationId, id: { in: unique } },
    select: { id: true, providerIdentifier: true, internalId: true, deletedAt: true },
  });
  if (channels.length !== unique.length) conflict();
  const pages = channels.filter(channel => channel.providerIdentifier === 'facebook');
  if (ordinaryPage !== undefined && (pages.length !== 1 || pages[0].internalId !== ordinaryPage || pages[0].deletedAt)) conflict();
  if (!pages.length) return result;
  const scope = await db.oursFacebookScope.findUnique({ where: { organizationId } });
  const lifetime = await markers(db, organizationId);
  const pilot = await db.oursFacebookPilot.findFirst({ where: { organizationId } });
  const fenced = scope || pilot || lifetime.some(row => row.metric === 'schedulerTrialSignups') ||
    await db.oursFacebookGrant.count({ where: { organizationId } }) ||
    await db.oursFacebookIntent.count({ where: { organizationId } }) ||
    await db.oursFacebookPublish.count({ where: { organizationId } });
  for (const { id, internalId: pageId } of pages) {
    if (!/^[1-9]\d*$/.test(pageId)) conflict();
    if (!fenced && !configuredDestination(organizationId, id, pageId) &&
        !await db.oursFacebookPilot.count({ where: { pageId } }) &&
        !await db.oursFacebookGrant.count({ where: { pageId } }) &&
        !await db.oursFacebookIntent.count({ where: { pageId } })) continue;
    result.set(id, null);
    const boot = pilotBoot();
    if (!boot || !ownerId || !scope || !validScope(scope.customer, lifetime) ||
        scope.ownerId !== ownerId || !pilot || pilot.ownerId !== ownerId ||
        pilot.integrationId !== id || pilot.pageId !== pageId) continue;
    const grant = await db.oursFacebookGrant.findFirst({
      where: { organizationId, ownerId, integrationId: id, pageId, generation: scope.generation,
        active: 'PILOT', revokedAt: null, boot },
    });
    const channel = grant && await db.integration.findFirst({
      where: { ...activePage(pilot), updatedAt: grant.connectedAt }, select: { scopes: true },
    });
    if (channel && canPost(channel.scopes) && await db.oursFacebookControl.findFirst({
      where: { slot: 'PILOT', lastOrganizationId: organizationId, lastGrantId: grant.id },
    }) && await db.userOrganization.findFirst({
      where: { ...ownerWhere(organizationId, ownerId), id: grant.membershipId }, select: { id: true },
    })) result.set(id, grant.id);
  }
  return result;
}

// A no-op UPDATE serialises with revoke under Read Committed and forces
// snapshot conflict under Repeatable Read. Keep the locks through commit.
// Lock grant -> integration -> scope before any intent or Page reservation.
export async function lockGrant(
  tx: Prisma.TransactionClient, destination: Destination, grantId: string | null,
  activity?: { token: string; updatedAt: Date }
) {
  const boot = pilotBoot();
  const { organizationId, integrationId, pageId, ownerId } = destination;
  if (!boot || !grantId || !/^[1-9]\d*$/.test(pageId)) conflict();
  const grant = await tx.oursFacebookGrant.update({
    where: { id: grantId, organizationId, integrationId, pageId, ownerId, boot, active: 'PILOT', revokedAt: null },
    data: { active: 'PILOT' },
  });
  const channel = await tx.integration.update({
    where: { ...activePage(destination), id: integrationId, updatedAt: grant.connectedAt },
    data: { updatedAt: grant.connectedAt }, select: { token: true, scopes: true },
  });
  // The isolated adapter accepts only synthetic, unencrypted credentials.
  if (!canPost(channel.scopes) || channel.token.startsWith('enc:') || (activity &&
      (channel.token !== activity.token || +new Date(activity.updatedAt) !== +grant.connectedAt))) conflict();
  const scope = await tx.oursFacebookScope.update({
    where: { organizationId, ownerId, generation: grant.generation }, data: { generation: grant.generation },
  });
  if (!validScope(scope.customer, await markers(tx, organizationId)) ||
      !await tx.oursFacebookPilot.findFirst({ where: { organizationId, ownerId, integrationId, pageId } }) ||
      !await tx.oursFacebookControl.findFirst({
        where: { slot: 'PILOT', lastOrganizationId: organizationId, lastGrantId: grantId },
      }) || await lockOwner(tx, organizationId, ownerId) !== grant.membershipId) conflict();
}
