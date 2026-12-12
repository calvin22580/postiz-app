// OURS: keep the address out of the activation URL, including the readable
// JWT payload. Upstream still verifies the signature, activates and signs in.
import { createHash } from 'node:crypto';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import type { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';

export const ownerInvitesOn = () =>
  process.env.OURS_OWNER_INVITE === 'true' &&
  process.env.DISABLE_REGISTRATION === 'true';

const binding = (id: string, email: string) =>
  createHash('sha256').update(id).update('\0').update(email).digest('hex');

export function ownerActivation(user: { id: string; email: string }) {
  return AuthService.signJWT({
    id: user.id,
    activated: false,
    ownerActivation: binding(user.id, user.email),
  }, { expiresIn: '24h' });
}

// Treat expired and invalid links like a link that has already been used.
// This only verifies the signature. Account lookups still report failures.
export function verifiedActivation(code: string) {
  try {
    return AuthService.verifyJWT(code) as {
      id: string;
      activated: boolean;
      email?: string;
      ownerActivation?: string;
    };
  } catch {
    return null;
  }
}

// Accept previously sent verification links even after the pilot is off.
// An address change or a credential switch invalidates the link.
export async function activationOwner(
  payload: { id: string; activated: boolean; ownerActivation?: string },
  users: UsersService
) {
  if (payload.activated !== false || typeof payload.id !== 'string') return null;
  const account = await users.getUserById(payload.id);
  return account?.providerName === 'LOCAL' && !account.activated &&
    payload.ownerActivation === binding(account.id, account.email)
    ? account : null;
}
