'use client';
// OURS (2026-12-23): what the app shows of a team while invitations are off
// (the layout's `teamInvites`, from
// libraries/nestjs-libraries/src/ours/team/team.invites.ts). A business nobody
// else belongs to has no Teams tab. One that already has other people keeps
// it, without the invitation controls, so a role can still be changed and
// someone can still be removed.
import { FC, ReactNode } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

// The same key and value as upstream's Teams screen (teams.component.tsx), so
// the two share one request, and removing the last person updates both.
const useTeam = (wanted: boolean) => {
  const fetch = useFetch();
  return useSWR<Array<{ user: { id: string } }>>(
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

export const useTeamsShown = () => {
  const { isGeneral, teamInvites } = useVariables();
  const user = useUser();
  // who upstream's settings screen offers Teams to
  const manages =
    !!user?.tier?.team_members && isGeneral && user?.role !== 'USER';
  const { data } = useTeam(manages && !teamInvites);
  return !!teamInvites || (data || []).length > 1;
};

export const OursIfTeamInvites: FC<{ children: ReactNode }> = ({ children }) =>
  useVariables().teamInvites ? <>{children}</> : null;
