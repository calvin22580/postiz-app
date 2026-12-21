// OURS (2026-12-21): a member's name in their Teams row (QA R08-002). Where
// another member would show the same name, their address goes underneath,
// wrapping on a phone rather than pushing the role and Remove aside, with a
// gap before the role select.
import { FC } from 'react';
import { teamMemberLabel, teamMemberName } from '@gitroom/frontend/ours/a11y/team.member';

export const TeamMemberName: FC<{
  email: string;
  team?: Parameters<typeof teamMemberLabel>[1];
}> = ({ email, team }) => {
  const name = teamMemberName(email);
  if (teamMemberLabel(email, team) === name) {
    return <>{name}</>;
  }
  return (
    <>
      <div>{name}</div>
      <div className="text-[12px] text-textItemBlur break-all pe-[8px]">{email}</div>
    </>
  );
};
