// OURS (2026-12-15): assistant consent lasts for one membership of one business.
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { OAuthAuthorization, Prisma } from '@prisma/client';
import type { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';

type MembershipReader = Pick<OAuthRepository, 'connectorMembership'>;
type Grant = Pick<OAuthAuthorization, 'userId' | 'organizationId'>;

// No role filter. An enabled team member can still give the same consent.
export function enabledMember(userId: string, organizationId: string): Prisma.UserOrganizationWhereInput {
  return {
    userId, organizationId, disabled: false,
    organization: { deletedAt: null },
    user: { activated: true, deletedAt: null },
  };
}

// OURS (2026-12-15): ordinary and assistant codes share the same cloud row.
// Only ordinary grants use null. Assistant grants must still match the exact
// enabled membership at consumption, even after the earlier verification.
export type CloudCode = Grant & { authorizationCode: string; membershipId: string | null };

export function cloudCodeWhere(
  id: string, { membershipId, ...code }: CloudCode
): Prisma.OAuthAuthorizationWhereUniqueInput {
  const current: Prisma.OAuthAuthorizationWhereUniqueInput = {
    id, ...code, revokedAt: null, codeExpiresAt: { gt: new Date() },
  };
  // OURS (2026-12-16): ordinary billing roles also require active membership at exchange.
  const member = membershipId === null
    ? { userId: code.userId, disabled: false }
    : { ...enabledMember(code.userId, code.organizationId), id: membershipId };
  return {
    ...current,
    organization: { users: { some: member } },
  };
}

// The complete opaque value is still matched against encrypted storage.
// Salt the membership fingerprint with each random code or bearer so the
// membership ID is neither exposed nor a stable identifier across clients.
export function bindMembership(value: string, id: string) {
  return value + '.' + createHash('sha256').update(value + ':' + id).digest('base64url');
}

export async function currentMember(repository: MembershipReader, grant: Grant, value: string) {
  if (!grant.userId || !grant.organizationId) return null;
  const member = await repository.connectorMembership(grant.userId, grant.organizationId);
  if (!member) return null;
  const separator = value.indexOf('.');
  // OURS (2026-12-15): no inferred consent from the age of a membership.
  return separator > 0 && bindMembership(value.slice(0, separator), member.id) === value ? member : null;
}

export async function bindConsent(
  repository: MembershipReader, userId: string, organizationId: string, code: string, expectedId: string
) {
  const member = userId && organizationId && await repository.connectorMembership(userId, organizationId);
  if (!member || member.id !== expectedId) throw new BadRequestException({ error: 'invalid_grant' });
  return bindMembership(code, member.id);
}
