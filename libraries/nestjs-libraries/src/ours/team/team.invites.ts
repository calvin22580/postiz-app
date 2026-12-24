// OURS (2026-12-24): inviting people into a business. Off unless
// OURS_TEAM_INVITES=true, and then only for a plan with team members
// (`teamMembers`, ours/plans/plans.config.ts). Our invitations
// (team.invite.service.ts, ours/README.md "Team invitations") replace
// upstream's, which stay off whatever the setting says:
//   - the API refuses to make one
//     (apps/backend/src/ours/team.invites.guard.ts);
//   - one of its links is read as no invitation at all (`org` in the
//     frontend's proxy.ts, `getOrgFromCookie` in auth.service.ts), so signing
//     in or up carries on without joining.
// While ours are off, the app leaves out Settings, Teams, or only its
// invitation controls for a business that already has other people (the
// `teamInvites` variable, from the layout;
// apps/frontend/src/ours/team/team.invites.tsx). People already in a business
// stay in it. No Nest imports here: the frontend's server layout imports this
// file too.
type Env = Record<string, string | undefined>;

export const teamInvitesOn = (env: Env = process.env) =>
  (env.OURS_TEAM_INVITES || '').trim().toLowerCase() === 'true';

// Asked in upstream's own files, so their code stays as it is.
export const upstreamInvitesOn = (): boolean => false;

export const TEAM_INVITES_OFF_MESSAGE =
  'Team invitations are not available on this service.';

export const INVITE_DAYS = 7;
// people waiting to join one business at the same time
export const INVITES_WAITING = 20;

export type TeamRole = 'USER' | 'ADMIN';

// Only someone above a role may give it, withdraw it or keep an invitation to
// it open: the owner invites admins, and an admin invites users. The same
// order as removing a member (organization.service.ts).
const LEVEL = { USER: 0, ADMIN: 1, SUPERADMIN: 2 } as const;
export const mayInvite = (mine: keyof typeof LEVEL | null | undefined, role: TeamRole) =>
  !!mine && LEVEL[mine] > LEVEL[role];

// Someone who joined by invitation has no business of their own, so once they
// are removed or paused there is nothing to open. Signing in says so, instead
// of returning to the form without a word. Only while our invitations are on.
export const NO_BUSINESS_MESSAGE =
  'You aren’t in a business at the moment. Ask the person who invited you, or contact us.';
export const assertInBusiness = async (load: () => Promise<{ users: { disabled: boolean }[] }[]>) => {
  if (teamInvitesOn() && !(await load()).some((org) => !org.users[0]?.disabled)) {
    throw new Error(NO_BUSINESS_MESSAGE);
  }
};
