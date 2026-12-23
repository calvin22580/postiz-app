// OURS (2026-12-23): inviting people into a business. The Standard plan has no
// team members (`pricing.ts`), so invitations are off unless
// OURS_TEAM_INVITES=true:
//   - the API refuses to make one
//     (apps/backend/src/ours/team.invites.guard.ts);
//   - an invitation link, including one sent earlier, is read as no invitation
//     at all (`org` in the frontend's proxy.ts, `getOrgFromCookie` in
//     auth.service.ts), so signing in or up carries on without joining;
//   - the app leaves out Settings, Teams, or only its invitation controls for a
//     business that already has other people (the `teamInvites` variable, from
//     the layout; apps/frontend/src/ours/team/team.invites.tsx).
// All of them ask this one question. People already in a business stay in it.
// With it on, upstream's behaviour is unchanged. No Nest imports here: the
// frontend's server layout imports this file too.
type Env = Record<string, string | undefined>;

export const teamInvitesOn = (env: Env = process.env) =>
  (env.OURS_TEAM_INVITES || '').trim().toLowerCase() === 'true';

export const TEAM_INVITES_OFF_MESSAGE =
  'Team invitations are not available on this service.';
