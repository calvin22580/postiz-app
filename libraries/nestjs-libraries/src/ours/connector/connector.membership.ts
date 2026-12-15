// OURS (2026-12-15): assistant consent lasts for one membership of one business.
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { OAuthAuthorization, Prisma } from '@prisma/client';
import type { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';

type MembershipReader = Pick<OAuthRepository, 'connectorMembership'>;
type Grant = Pick<OAuthAuthorization, 'userId' | 'organizationId' | 'createdAt'>;

// No role filter. An enabled team member can still give the same consent.
export function enabledMember(userId: string, organizationId: string): Prisma.UserOrganizationWhereInput {
  return {
    userId, organizationId, disabled: false,
    organization: { deletedAt: null },
    user: { activated: true, deletedAt: null },
  };
}

export type ConnectorConsent = {
  authorizationCode: string;
  userId: string;
  organizationId: string;
  membershipId: string;
};

// Check the very same membership again in the conditional write. A removal,
// replacement or disable between verification and consumption must fail.
export function connectorConsentWhere(
  id: string, { membershipId, ...consent }: ConnectorConsent
): Prisma.OAuthAuthorizationWhereUniqueInput {
  const member = enabledMember(consent.userId, consent.organizationId);
  return {
    id, ...consent, revokedAt: null,
    organization: { users: { some: { ...member, id: membershipId } } },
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
  if (separator !== -1) {
    return bindMembership(value.slice(0, separator), member.id) === value ? member : null;
  }
  // Historical grants (including pos_) have no fingerprint. Only trust a
  // membership older than the authorisation row. Exchange can advance
  // updatedAt after a re-invitation. Ambiguous cases need fresh consent.
  return member.createdAt < grant.createdAt ? member : null;
}

export async function bindConsent(
  repository: MembershipReader, userId: string, organizationId: string, code: string
) {
  const member = userId && organizationId && await repository.connectorMembership(userId, organizationId);
  if (!member) throw new BadRequestException({ error: 'invalid_grant' });
  return bindMembership(code, member.id);
}
