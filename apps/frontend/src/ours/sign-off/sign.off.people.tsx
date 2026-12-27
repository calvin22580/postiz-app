'use client';
// OURS (2026-12-27): Settings, Teams: the owner chooses whose posts they check
// before they go out. Shown under upstream's list of members, inside our own
// invitations block (team.invite.form.tsx).
import { FC, useCallback, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { Slider } from '@gitroom/react/form/slider';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { SignOffPerson, useSignOff } from '@gitroom/frontend/ours/sign-off/sign.off.hooks';

const Person: FC<{ person: SignOffPerson; organizationId: string; canChoose: boolean }> = ({ person, organizationId, canChoose }) => {
  const fetch = useFetch();
  const toast = useToaster();
  const { mutate } = useSignOff();
  const [busy, setBusy] = useState(false);
  const change = useCallback(
    async (value: 'on' | 'off') => {
      if (busy) return;
      setBusy(true);
      const res = await fetch(`/ours/sign-off/people/${person.id}`, {
        method: 'PUT', body: JSON.stringify({ waits: value === 'on', organizationId }),
      }).catch(() => null);
      if (res?.ok) {
        toast.show(
          value === 'on' ? `Posts from ${person.email} now wait for your yes` : `${person.email} can schedule posts without your yes`
        );
      } else toast.show((res && (await readError(res))) || 'Could not save that. Please try again.', 'warning');
      await mutate();
      setBusy(false);
    },
    [busy, fetch, person, organizationId, toast, mutate]
  );
  return (
    <li className="flex items-center gap-[16px]" data-testid="sign-off-person">
      <div className="flex-1 min-w-0">
        <div className="break-all">{person.email}</div>
        <div className="text-[12px] text-textItemBlur">{person.waits ? 'Waits for your yes' : 'Schedules on their own'}</div>
      </div>
      {(canChoose || person.waits) && (
        <div className={busy ? 'opacity-60' : undefined}>
          <Slider value={person.waits ? 'on' : 'off'} fill={true} label={`Check posts from ${person.email} before they go out`} onChange={change} />
        </div>
      )}
    </li>
  );
};

export const SignOffPeople: FC = () => {
  const { data } = useSignOff();
  if (!data?.on || !data.owner || !data.people.length) return null;
  // without a team on the plan there is only turning it off
  if (!data.included && !data.people.some((person) => person.waits)) return null;
  return (
    <div className="flex flex-col gap-[12px] border-t border-newBorder pt-[20px]">
      <h4 className="text-[15px] font-[600]">Check posts before they go out</h4>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        Turn this on for anyone whose posts you want to see first. What they write waits in Approvals until you say yes.
      </p>
      <ul className="flex flex-col gap-[14px]">
        {data.people.map((person) => <Person key={person.id} person={person} organizationId={data.organizationId} canChoose={data.included} />)}
      </ul>
    </div>
  );
};
