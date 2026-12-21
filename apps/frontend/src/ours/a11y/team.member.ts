// OURS (2026-12-21): Teams says which member a role control and a confirmation
// are about (QA R07-005). Upstream's role select had no name, and its "change
// role" and "remove" confirmations said only "this team member", while the
// page behind them is blurred. Each now names the member as their row shows
// them, and the role change names the new role.
import { capitalize } from 'lodash';
import type { useT } from '@gitroom/react/translation/get.transation.service.client';

type T = ReturnType<typeof useT>;

// the name a member's row shows (upstream's rule in teams.component.tsx)
export const teamMemberName = (email: string) =>
  capitalize((email || '').split('@')[0]).split('.')[0];

// QA R08-002: two members whose addresses start the same (helper@a.test and
// helper@b.test) got the same name. Where another member of the team would
// show the same name, the row, its role select and the confirmations add the
// address. The Teams list already sends every member's address to the people
// who can open it (owners and admins); nothing new is fetched.
type Member = { user: { email: string } };
export const teamMemberLabel = (email: string, team?: readonly Member[] | null) => {
  const name = teamMemberName(email);
  const same = (team || []).filter((member) => teamMemberName(member.user?.email) === name);
  return same.length > 1 ? `${name} (${email})` : name;
};

const roleName = (t: T, role: string) =>
  role === 'ADMIN'
    ? t('admin', 'Admin')
    : role === 'USER'
    ? t('user', 'User')
    : t('super_admin', 'Super Admin');

// names are shown as typed, not HTML-escaped: React escapes them itself
const plain = { interpolation: { escapeValue: false } };

export const teamRoleLabel = (t: T, email: string, team?: readonly Member[] | null) =>
  t('team_member_role_of', 'Role of {{name}}', {
    name: teamMemberLabel(email, team),
    ...plain,
  });

export const teamRoleQuestion = (
  t: T,
  email: string,
  role: string,
  team?: readonly Member[] | null
) =>
  t(
    'are_you_sure_change_named_member_role',
    'Are you sure you want to change the role of {{name}} to {{role}}?',
    { name: teamMemberLabel(email, team), role: roleName(t, role), ...plain }
  );

export const teamRemoveQuestion = (t: T, email: string, team?: readonly Member[] | null) =>
  t(
    'are_you_sure_remove_named_team_member',
    'Are you sure you want to remove {{name}} from the team?',
    { name: teamMemberLabel(email, team), ...plain }
  );
