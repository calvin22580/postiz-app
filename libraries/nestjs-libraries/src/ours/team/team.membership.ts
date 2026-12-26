// OURS (2026-12-24): signing in without a business to open.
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
