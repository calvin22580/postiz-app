// OURS: new local owners, from the invitation or the public trial sign-up.
// Their switches and prerequisites, and activation links that keep the
// address out of the URL, including the readable JWT payload. Upstream
// still verifies the signature, activates and signs in.
import { createHmac } from 'node:crypto';
import { isEmail } from 'class-validator';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import type { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import type { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { autumnMode, hostedStandardSales } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

export const ownerInvitesOn = () =>
  process.env.OURS_OWNER_INVITE === 'true' &&
  process.env.DISABLE_REGISTRATION === 'true';

// The public trial sign-up needs all three, exactly. DISABLE_REGISTRATION
// keeps upstream's unrestricted registration closed.
// OURS (2026-12-19): while the hosted app sells Standard, OURS_TRIAL_ONLY is
// false so checkout can open. New owners still start on a free trial, and the
// hosted app can only sell them Standard, so sign-up stays open then too.
// OURS (2026-12-21): the same while Autumn bills, which only sells Standard.
export const publicTrialsOn = () =>
  process.env.OURS_PUBLIC_TRIALS === 'true' &&
  (process.env.OURS_TRIAL_ONLY === 'true' || hostedStandardSales() || autumnMode()) &&
  process.env.DISABLE_REGISTRATION === 'true';

// Never create a local owner that could not be verified by email, or on an
// installation with a generic or insecure sign-in. Configuration only.
export function localOwnerReady(mail: EmailService) {
  const env = process.env;
  return !!(
    mail.hasProvider() &&
    mail.emailService.validateEnvKeys.every(key => env[key]?.trim()) &&
    env.EMAIL_FROM_NAME?.trim() && isEmail(env.EMAIL_FROM_ADDRESS || '') &&
    env.FRONTEND_URL?.startsWith('https://') && !env.NOT_SECURED &&
    env.JWT_SECRET?.trim() && !env.POSTIZ_GENERIC_OAUTH && !env.POSTIZ_OAUTH_CLIENT_ID
  );
}

// The signed payload is readable. A keyed binding stops it being used to
// confirm guessed addresses. Reuse the signing configuration with a
// distinct purpose, and never fall back to an unkeyed digest.
const binding = (id: string, email: string) =>
  createHmac('sha256', process.env.JWT_SECRET!)
    .update('kanosena-owner-activation-v1\0')
    .update(id).update('\0').update(email).digest('hex');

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
  if (!process.env.JWT_SECRET || payload.activated !== false || typeof payload.id !== 'string') return null;
  const account = await users.getUserById(payload.id);
  return account?.providerName === 'LOCAL' && !account.activated &&
    payload.ownerActivation === binding(account.id, account.email)
    ? account : null;
}
