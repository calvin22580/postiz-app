// OURS (2026-12-27): a business always keeps an owner.
import { HttpException } from '@nestjs/common';

export const ONLY_OWNER_MESSAGE = 'The only owner of a business can’t be removed from it.';

type Team = { users: { role: string; disabled: boolean; user: { id: string } }[] } | null;

export const assertKeepsOwner = (team: Team, removing: string) => {
  const owners = (team?.users || []).filter((p) => p.role === 'SUPERADMIN');
  if (
    owners.some((p) => p.user.id === removing) &&
    !owners.some((p) => p.user.id !== removing && !p.disabled)
  ) {
    throw new HttpException(ONLY_OWNER_MESSAGE, 400);
  }
};
