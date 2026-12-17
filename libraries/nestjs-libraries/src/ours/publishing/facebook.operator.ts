// OURS (2026-12-17): local operator operations. No controller, environment
// switch or production command. Use only with independently reviewed IDs.
import type { Prisma, PrismaClient } from '@prisma/client';
import { occurrence } from './calendar.intent';
import { pilotBoot } from './facebook.capability';
import {
  activePage, canPost, conflict, type Destination, markers, lockOwner, validScope,
} from './facebook.authority';

type Audit = { organizationId: string; actor: string; reason: string };
type Scope = Audit & { ownerId: string; customer: boolean };
type Approval = Audit & Destination & {
  generation: string; connectedAt: Date; expectedPreviousId: string | null;
  authorityVerified: true; dispatchDrained: true;
};
type Tx = Prisma.TransactionClient;

async function control(tx: Tx, audit: Audit) {
  if (!audit.organizationId || !audit.actor?.trim() || !audit.reason?.trim()) conflict();
  return tx.oursFacebookControl.upsert({
    where: { slot: 'PILOT' }, create: { slot: 'PILOT' }, update: { revision: { increment: 1 } },
  });
}

async function verifyOwner(tx: Tx, organizationId: string, ownerId: string, customer: boolean) {
  if (!ownerId || typeof customer !== 'boolean' ||
      !validScope(customer, await markers(tx, organizationId))) conflict();
  return lockOwner(tx, organizationId, ownerId);
}

// Register the owned workspace before connecting. Scheduler signups are
// already fenced, even before the operator verifies their two markers.
export function scopeWorkspace(db: PrismaClient, input: Scope) {
  return db.$transaction(async tx => {
    const { organizationId, ownerId, customer, actor, reason } = input;
    await control(tx, input);
    if (!pilotBoot()) conflict();
    await verifyOwner(tx, organizationId, ownerId, customer);
    return tx.oursFacebookScope.create({
      data: { organizationId, ownerId, customer, actor, reason },
    });
  });
}

// Only the operator inspects the prior workspace, scoped via the expected
// grant. Refuse ambiguous history, including HELD without a claim.
async function reconciled(tx: Tx, destination: Destination) {
  const { organizationId, integrationId, ownerId, pageId } = destination;
  const where = { organizationId };
  const pilot = await tx.oursFacebookPilot.findUnique({ where });
  if (pilot && (pilot.heldPostId || pilot.integrationId !== integrationId ||
      pilot.ownerId !== ownerId || pilot.pageId !== pageId)) conflict();
  if (!pilot && await tx.oursFacebookGrant.count({ where })) conflict();
  const intents = await tx.oursFacebookIntent.findMany({ where });
  const claims = await tx.oursFacebookPublish.findMany({ where });
  const posts = await tx.post.findMany({ where: { organizationId, integrationId, deletedAt: null } });
  const confirmed = intents.filter(i => i.state === 'CONFIRMED');
  if (claims.length !== confirmed.length || posts.length !== confirmed.length ||
      (!pilot && intents.length) || intents.some(i =>
        !i.grantId || i.ownerId !== ownerId || i.integrationId !== integrationId || i.pageId !== pageId ||
        !['CANCELLED', 'SUPERSEDED', 'CONFIRMED'].includes(i.state))) conflict();
  for (const i of confirmed) {
    const claim = claims.find(c => c.postId === i.postId && c.saveId === i.saveId);
    const post = posts.find(p => p.id === i.postId && p.group === i.postGroup);
    if (!claim?.confirmedAt || !claim.releaseId || !claim.releaseURL ||
        claim.workflowId !== 'post_' + i.postId || post?.state !== 'PUBLISHED' ||
        +post.publishDate !== +i.publishDate || occurrence(post.content, post.publishDate, post.image) !== i.approvedHash ||
        !await tx.oursFacebookGrant.findFirst({ where: { ...where, id: i.grantId, integrationId, ownerId, pageId, revokedAt: { not: null } } }) ||
        post.releaseId !== claim.releaseId || post.releaseURL !== claim.releaseURL ||
        +post.publishedAt !== +claim.confirmedAt ||
        !await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId: i.saveId } })) conflict();
  }
  return confirmed;
}

export function approvePage(db: PrismaClient, input: Approval) {
  return db.$transaction(async tx => {
    const { organizationId, integrationId, pageId, ownerId, generation, connectedAt, actor, reason } = input;
    const { lastGrantId, lastOrganizationId } = await control(tx, input);
    const boot = pilotBoot();
    if (!boot || !integrationId || !generation || !connectedAt || !/^[1-9]\d*$/.test(pageId) ||
        input.authorityVerified !== true || input.dispatchDrained !== true ||
        input.expectedPreviousId !== lastGrantId || await tx.oursFacebookGrant.count({ where: { active: 'PILOT' } })) conflict();
    const destination = { organizationId, integrationId, pageId, ownerId };
    const channel = await tx.integration.update({
      where: { ...activePage(destination), id: integrationId, updatedAt: connectedAt },
      data: { updatedAt: connectedAt }, select: { rootInternalId: true, token: true, scopes: true },
    });
    if (!canPost(channel.scopes) || !channel.rootInternalId || channel.rootInternalId === pageId || channel.token.startsWith('enc:') ||
        await tx.integration.count({ where: { providerIdentifier: 'facebook', internalId: pageId, deletedAt: null } }) !== 1) conflict();
    const scope = await tx.oursFacebookScope.update({
      where: { organizationId, generation, ownerId }, data: { generation },
    });
    const membershipId = await verifyOwner(tx, organizationId, ownerId, scope.customer);
    if (!!lastGrantId !== !!lastOrganizationId || (!lastGrantId && await tx.oursFacebookGrant.count())) conflict();
    const prior = lastGrantId && await tx.oursFacebookGrant.findUnique({
      where: { id: lastGrantId, organizationId: lastOrganizationId },
    });
    if (lastGrantId && !prior?.revokedAt) conflict();
    if (prior && prior.organizationId !== organizationId) {
      const confirmed = await reconciled(tx, prior);
      const from = await tx.oursFacebookScope.findUnique({ where: { organizationId: prior.organizationId } });
      if (!from || from.customer || !scope.customer || prior.ownerId === ownerId || prior.pageId === pageId ||
          prior.boot !== boot || !confirmed.some(i => i.grantId === prior.id)) conflict();
    } else if (scope.customer && !prior) conflict();
    await reconciled(tx, destination);
    if (!await tx.oursFacebookPilot.findUnique({ where: { organizationId } })) {
      await tx.oursFacebookPilot.create({ data: destination });
    }
    const { id } = await tx.oursFacebookGrant.create({
      data: { ...destination, generation, connectedAt, membershipId, boot, actor, reason, active: 'PILOT' },
      select: { id: true },
    });
    await tx.oursFacebookControl.update({ where: { slot: 'PILOT' }, data: { lastGrantId: id, lastOrganizationId: organizationId } });
    return id;
  });
}

// Never require a healthy connection, current boot or readable receipt to
// revoke. A claim that won the row lock still owns its eventual settlement.
export function revokePage(db: PrismaClient, input: Audit & { grantId: string }) {
  return db.$transaction(async tx => {
    await control(tx, input);
    const { organizationId, grantId, actor, reason } = input;
    if (!grantId || (await tx.oursFacebookGrant.updateMany({
      where: { organizationId, id: grantId, active: 'PILOT', revokedAt: null },
      data: { active: null, revokedAt: new Date(), revokedBy: actor, revokedReason: reason },
    })).count !== 1) conflict();
  });
}
