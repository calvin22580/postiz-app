// OURS (2026-12-15): use only AuthMiddleware's resolved user and organisation
// and the session it verified (the browser cookie takes precedence).
import { ConflictException } from '@nestjs/common';
import type { Organization, User } from '@prisma/client';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';

export function displayedLogin(req: Request, user: User, org: Organization) {
  const auth = req?.cookies?.auth || req?.headers?.auth;
  const email = user?.email;
  if (typeof auth !== 'string' || !auth || !user?.id || !org?.id || !org.name?.trim() ||
      !email || !/^[^@\s]+@[^@\s]+$/.test(email)) return undefined;

  // The label helps the owner recognise the account. It is never an identifier.
  const account = Array.from(email)[0] + '…' + email.slice(email.indexOf('@'));
  const check = createHmac('sha256', auth)
    .update(JSON.stringify(['assistant-consent', user.id, user.email, org.id, org.name]))
    .digest('hex');
  return { account, check };
}

export function requireDisplayedLogin(choice: unknown, req: Request, user: User, org: Organization) {
  const expected = displayedLogin(req, user, org);
  if (!expected || !choice || typeof choice !== 'object' || !('consentCheck' in choice) ||
      typeof choice.consentCheck !== 'string' || !/^[a-f0-9]{64}$/.test(choice.consentCheck) ||
      !timingSafeEqual(Buffer.from(expected.check), Buffer.from(choice.consentCheck))) {
    throw new ConflictException('Reload to check your sign-in and business before allowing access.');
  }
}
