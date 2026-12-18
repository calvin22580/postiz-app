// OURS (2026-12-15): a displayed approval is valid only against the grant
// it replaces. No new persistence or shared process state across replicas.
import { ConflictException } from '@nestjs/common';
import type { PrismaClient, OAuthAuthorization } from '@prisma/client';
import { enabledMember } from './connector.membership';

type Storage = Pick<PrismaClient, 'oAuthAuthorization' | 'userOrganization'>;
type Identity = Pick<OAuthAuthorization, 'userId' | 'organizationId'>;
type Previous = Pick<OAuthAuthorization, 'id' | 'accessToken' | 'authorizationCode' | 'revokedAt'>;
export type ConnectorRevision = { membershipId: string; previous: Previous | null };

export async function readRevision(
  db: Storage, clientId: string, userId: string, organizationId: string
): Promise<ConnectorRevision | undefined> {
  if (!clientId || !userId || !organizationId) return undefined;
  const member = await db.userOrganization.findFirst({
    where: enabledMember(userId, organizationId), select: { id: true },
  });
  if (!member) return undefined;
  // These encrypted values stay on the server. Compare the actual grant
  // rather than timestamps, which can coincide for consecutive changes.
  const previous = await db.oAuthAuthorization.findFirst({
    where: { userId, organizationId, oauthApp: { clientId } },
    select: { id: true, accessToken: true, authorizationCode: true, revokedAt: true },
  });
  return { membershipId: member.id, previous };
}

export async function replaceGrant(
  db: Storage,
  data: Identity & Pick<OAuthAuthorization, 'oauthAppId' | 'authorizationCode' | 'codeExpiresAt'> & {
    codeChallenge?: string; codeChallengeMethod?: string; redirectUri?: string;
  },
  { previous, membershipId }: ConnectorRevision
) {
  const { userId, organizationId, oauthAppId, ...fields } = data;
  const select = { id: true };
  try {
    // The existing unique key arbitrates concurrent first approvals. A code
    // remains bound to that exact membership at exchange and on every use.
    if (!previous) return await db.oAuthAuthorization.create({ data, select });
    return await db.oAuthAuthorization.update({
      where: {
        ...previous, userId, organizationId, oauthAppId,
        organization: { users: { some: { ...enabledMember(userId, organizationId), id: membershipId } } },
      },
      data: { ...fields, accessToken: null, revokedAt: null }, select,
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error &&
        (error.code === 'P2002' || error.code === 'P2025')) {
      throw new ConflictException('This connection changed. Reload and review the permissions again.');
    }
    throw error;
  }
}
