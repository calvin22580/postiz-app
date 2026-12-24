'use client';
// OURS (2026-12-23): what the app shows of a team. Inviting is offered while
// our team invitations are on (the layout's `teamInvites`, from
// libraries/nestjs-libraries/src/ours/team/team.invites.ts) and the plan has
// team members. Otherwise a business nobody else belongs to has no Teams tab.
// One that already has other people keeps it, without the invitation
// controls, so a role can still be changed and someone can still be removed.
import { FC, ReactNode } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

// The same key and value as upstream's Teams screen (teams.component.tsx), so
// the two share one request, and removing the last person updates both.
export const useTeam = (wanted: boolean) => {
  const fetch = useFetch();
  return useSWR<Array<{ user: { id: string; email: string } }>>(
    wanted ? '/api/teams' : null,
    async () => {
      const res = await fetch('/settings/team');
      // Asked again only when the server couldn't answer: a refusal (a role or
      // plan changed since this page loaded) shows its own notice each time.
      if (res.status >= 500) throw new Error('load failed');
      return res.ok ? (await res.json()).users : [];
    },
    { revalidateOnFocus: false }
  );
};

export interface WaitingInvite {
  id: string;
  email: string;
  role: 'USER' | 'ADMIN';
  sentAt: string;
  expiresAt: string;
  canManage: boolean;
}

// Whether the plan has team members, who hasn't answered yet, and who is
// paused because the plan no longer has them (user ids).
export const useTeamInvites = (wanted: boolean) => {
  const fetch = useFetch();
  const { teamInvites } = useVariables();
  const orgId = useUser()?.orgId;
  return useSWR<{ organizationId: string; included: boolean; waiting: WaitingInvite[]; paused: string[] }>(
    wanted && teamInvites && orgId ? ['/ours/team-invites', orgId] : null,
    async () => {
      const res = await fetch('/ours/team-invites');
      if (!res.ok) throw new Error('load failed');
      const data = await res.json();
      if (data.organizationId !== orgId) throw new BusinessSwitchedError();
      return data;
    },
    { revalidateOnFocus: false, shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError) }
  );
};

export const useTeamsShown = () => {
  const { isGeneral, teamInvites } = useVariables();
  const user = useUser();
  // who upstream's settings screen offers Teams to
  const manages =
    !!user?.tier?.team_members && isGeneral && user?.role !== 'USER';
  const { data: invites, error } = useTeamInvites(manages);
  const included = !!invites?.included;
  const { data } = useTeam(manages && !included && (!teamInvites || !!invites || !!error));
  return included || (data || []).length > 1;
};

export const OursIfTeamInvites: FC<{ children: ReactNode }> = ({ children }) =>
  useTeamInvites(true).data?.included ? <>{children}</> : null;

// Turning a channel off or on, and deleting it, are for the owner and admins
// while team members are on (apps/backend/src/ours/team.roles.guard.ts).
export const OursIfManagesChannels: FC<{ children: ReactNode }> = ({ children }) => {
  const { teamInvites } = useVariables();
  const user = useUser();
  return teamInvites && user?.role === 'USER' ? null : <>{children}</>;
};
