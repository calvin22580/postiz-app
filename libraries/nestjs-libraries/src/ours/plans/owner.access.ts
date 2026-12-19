// OURS (2026-12-17): an explicitly selected offline installation. There is
// no credential, environment-only activation or default provider transport.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { pilotBoot } from '../publishing/facebook.capability';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { JwtPayload } from 'jsonwebtoken';

export const OWNER_ACCOUNT = 'acct_fixture_invited';
export const OWNER_SCOPE = 'owner:fixture:' + OWNER_ACCOUNT;
export const OWNER_PRICE = 'price_fixture_standard';
type Tx = Prisma.TransactionClient;

// Only an explicitly installed test transport can select the private listener.
// The environment must agree with its pin and cannot select the origin.
export const OWNER_LOOPBACK = 'https://127.0.0.1:57443';
export type LocalStripe = Readonly<{
  planOrigin?: typeof OWNER_LOOPBACK;
  organizationId: string;
  ownerId: string;
  account: string;
  priceId: string;
  signingSecret: string;
  exchange: (url: URL, init: RequestInit) => Promise<unknown>;
}>;
export type OwnerAccess = {
  db: Pick<PrismaClient, '$transaction'>;
  autumn: (method: string, body: object) => Promise<Response>;
  stripe?: LocalStripe;
};
const installation = new AsyncLocalStorage<OwnerAccess | undefined>();

export function planOrigin(config?: LocalStripe) {
  return config?.planOrigin === undefined ? 'https://app.example.invalid' : config.planOrigin;
}

export function ownerAccess() {
  const e = process.env;
  if (e.NODE_ENV !== 'test' || e.OURS_OWNER_STANDARD_FIXTURE !== OWNER_SCOPE ||
      e.OURS_ADMISSION_FIXTURE !== 'private' ||
      e.OURS_HOSTED_TRIAL_GUARD !== 'true' || e.OURS_TRIAL_ONLY !== 'true' ||
      e.DISABLE_REGISTRATION !== 'true' || !e.OURS_MANAGED_BOOT ||
      e.OURS_REAL_CHANNEL_POSTS === 'true' || e.OURS_ALLOW_DIRECT_POSTING === 'true' ||
      e.OURS_SCHEDULER_TEST_ONLY === 'true' || e.OURS_OWNER_INVITE === 'true' ||
      [e.OURS_SCHEDULER_STANDARD_MODE, e.OURS_SCHEDULER_AUTUMN, e.OURS_SCHEDULER_AUTUMN_SECRET_KEY,
        e.OURS_SCHEDULER_AUTUMN_ORG_ID, e.OURS_AUTUMN_ORG_ID, e.AUTUMN_SECRET_KEY, e.OURS_BILLING_MODE,
        e.STRIPE_SECRET_KEY, e.STRIPE_PUBLISHABLE_KEY, e.OURS_STRIPE_SECRET_KEY, e.OURS_STRIPE_ALLOW_LIVE,
        e.OURS_STRIPE_WEBHOOK_SECRET, e.OURS_STRIPE_STANDARD_PRICE_ID, e.OURS_STANDARD_LIVE_SALES, e.OURS_STANDARD_TEST_SALES].some(value => value !== undefined)) return;
  const access = installation.getStore();
  const stripe = access?.stripe;
  if ((stripe?.planOrigin !== undefined && stripe.planOrigin !== OWNER_LOOPBACK) ||
      e.FRONTEND_URL !== planOrigin(stripe)) return;
  if (stripe && (!stripe.organizationId || !stripe.ownerId || !/^acct_[A-Za-z0-9]+$/.test(stripe.account) ||
      !/^price_[A-Za-z0-9]+$/.test(stripe.priceId) || !/^whsec_[A-Za-z0-9]{16,256}$/.test(stripe.signingSecret) ||
      typeof stripe.exchange !== 'function')) return;
  return access;
}

export function withOwnerAccess<T>(access: OwnerAccess | undefined, run: () => Promise<T>) {
  const current = access?.stripe ? { ...access, stripe: Object.freeze({ ...access.stripe }) } : access;
  return installation.run(current, run);
}

// Keep a misconfigured installation isolated even if legacy settings appear.
export const localStripeRequested = () => !!installation.getStore()?.stripe;

export function openingScope() {
  if (process.env.OURS_OWNER_STANDARD_FIXTURE === undefined) return null;
  if (!ownerAccess()) throw new Error('Invalid offline Standard installation');
  return OWNER_SCOPE;
}

type Owner = { organizationId: string; ownerId: string };
export async function consumed(tx: Tx, owner: Owner) {
  const row = await tx.oursHostedAdmission.findUnique({
    where: { slot: 'STANDARD', ...owner, hostedScope: OWNER_SCOPE, outcome: 'consumed',
      mailState: 'sent', workspaceReservedAt: { not: null }, closedAt: { not: null } },
    include: { events: true },
  });
  if (!row || row.closedAt >= row.deadline) return null;
  const account = await tx.user.findFirst({
    where: { id: owner.ownerId, providerName: 'LOCAL', activated: true, deletedAt: null,
      organizations: { some: { organizationId: owner.organizationId, role: 'SUPERADMIN', disabled: false } } },
    select: { email: true },
  });
  if (!account || createHash('sha256').update(account.email).digest('hex') !== row.emailDigest) return null;
  return row;
}

// Only called after successful local password verification and JWT creation.
// Redis onboarding hints neither prove nor invalidate a login.
export async function recordOwnerLogin(ownerId: string) {
  const offline = ownerAccess();
  if (!offline) return;
  await offline.db.$transaction(async tx => {
    const slot = await tx.oursHostedAdmission.findUnique({
      where: { slot: 'STANDARD', ownerId, hostedScope: OWNER_SCOPE }, select: { organizationId: true },
    });
    if (!slot?.organizationId) return;
    const row = await consumed(tx, { ownerId, organizationId: slot.organizationId });
    if (!row) return;
    const action = row.events.some(e => e.action === 'firstLogin') ? 'returnLogin' : 'firstLogin';
    await tx.oursAdmissionEvent.createMany({
      data: [{ openingId: row.openingId, action, actor: ownerId, reason: 'Authenticated owner', changedAt: new Date() }],
      skipDuplicates: true,
    });
  });
}

export async function ownerSession(tx: Tx, owner: Owner, token: string | undefined) {
  if (!token || !ownerAccess()) return false;
  const user = await tx.user.findFirst({
    where: { id: owner.ownerId, activated: true, deletedAt: null,
      organizations: { some: { organizationId: owner.organizationId, role: 'SUPERADMIN', disabled: false } } },
    select: { sessionsValidAfter: true },
  });
  try {
    // A session token is signed from an object: its payload, never a complete Jwt.
    const payload = AuthService.verifyJWT(token) as string | JwtPayload;
    return !!user && typeof payload === 'object' && payload.id === owner.ownerId && payload.activated === true &&
      payload.providerName === 'LOCAL' && Number.isInteger(payload.iat) && Number.isInteger(payload.exp) &&
      !AuthService.issuedBefore(payload, user.sessionsValidAfter);
  } catch {
    return false;
  }
}

export async function readyForSale(tx: Tx, owner: Owner) {
  const { organizationId, ownerId } = owner;
  const row = await consumed(tx, { organizationId, ownerId });
  if (!row || !ownerAccess()) return false;
  const event = (action: string) => row.events.find(e => e.action === action);
  const first = event('firstLogin'), back = event('returnLogin');
  if (!event('closureReviewed') || !first || !back || first.actor !== ownerId || back.actor !== ownerId ||
      first.changedAt < row.closedAt || back.changedAt < first.changedAt) return false;

  const grant = await lockOwnerGrant(tx, owner);
  if (!grant) return false;
  const { integrationId, pageId } = grant;
  const where = { organizationId, ownerId, integrationId, pageId };
  const intent = await tx.oursFacebookIntent.findFirst({
    where: { ...where, grantId: grant.id, state: 'CONFIRMED', createdAt: { gte: row.closedAt } },
    orderBy: { createdAt: 'asc' },
  });
  if (!intent ||
      !await tx.oursFacebookPilot.count({ where: { ...where, heldPostId: null } })) return false;
  const { postId, saveId } = intent;
  const claim = await tx.oursFacebookPublish.findFirst({
    where: { organizationId, postId, saveId, workflowId: 'post_' + postId, confirmedAt: { not: null } },
  });
  return !!claim?.releaseId && !!claim.releaseURL &&
    !!await tx.oursCalendarSave.count({ where: { organizationId, integrationId, saveId } }) &&
    !!await tx.post.count({ where: { organizationId, integrationId, id: postId, group: intent.postGroup,
      state: 'PUBLISHED', deletedAt: null, releaseId: claim.releaseId, releaseURL: claim.releaseURL,
      publishedAt: claim.confirmedAt } }) && { ownerGrantId: grant.id };
}

// Revocation writes this grant and reconnect rotates the scope generation.
// Keep both locked until the reservation, URL release or paid interval commits.
export async function lockOwnerGrant(tx: Tx, { organizationId, ownerId }: Owner) {
  const boot = pilotBoot();
  if (!ownerAccess() || !boot || boot !== process.env.OURS_MANAGED_BOOT) return null;
  const [grant] = await tx.$queryRaw<{ id: string; integrationId: string; pageId: string }[]>`
    SELECT g.id, g."integrationId", g."pageId" FROM ours_facebook_grant g
    JOIN ours_facebook_scope s ON s."organizationId" = g."organizationId"
      AND s."ownerId" = g."ownerId" AND s.generation = g.generation AND s.customer
    JOIN ours_facebook_pilot p ON p."organizationId" = g."organizationId" AND p."ownerId" = g."ownerId"
      AND p."integrationId" = g."integrationId" AND p."pageId" = g."pageId"
    WHERE g."organizationId" = ${organizationId} AND g."ownerId" = ${ownerId}
      AND g.boot = ${boot} AND g.active = 'PILOT' AND g."revokedAt" IS NULL
    FOR SHARE OF g, s`;
  return grant;
}
