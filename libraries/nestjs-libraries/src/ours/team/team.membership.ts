// OURS (2026-12-24): signing in without a business to open.
import { Response } from 'express';
import { COMPANY } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { teamInvitesOn } from './team.invites';

// Someone who joined by invitation has no business of their own, so once they
// are removed or paused there is nothing to open. Signing in with an email and
// password says so. Only while our invitations are on.
export const NO_BUSINESS_MESSAGE =
  `You aren’t in a business at the moment. Ask the person who invited you, or email ${COMPANY.contactEmail}.`;
export const assertInBusiness = async (load: () => Promise<{ users: { disabled: boolean }[] }[]>) => {
  if (teamInvitesOn() && !(await load()).some((org) => !org.users[0]?.disabled)) {
    throw new Error(NO_BUSINESS_MESSAGE);
  }
};

// Removed or paused while signed in: they are signed out like anyone without a
// session, and the body lets the app say why (afterSignedOut, the frontend's
// ours/editor/signed.out.tsx).
export const refuseOutsideBusiness = (res: Response, signOut: (res: Response) => void) => {
  if (!teamInvitesOn()) return false;
  signOut(res);
  res.status(401).json({ noBusiness: true });
  return true;
};
