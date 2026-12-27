'use client';
// OURS (2026-12-24): Settings, Teams: inviting someone (in upstream's "Add
// Member" pop-up) and the invitations still waiting. The link only goes to
// the person invited, so there is nothing here to copy.
import { FC, useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { TeamInviteDto } from '@gitroom/nestjs-libraries/ours/team/team.invite.dto';
import { INVITE_DAYS } from '@gitroom/nestjs-libraries/ours/team/team.invites';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { Select } from '@gitroom/react/form/select';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { formatDate } from '@gitroom/frontend/ours/plans/plan.ui';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { SignOffPeople } from '@gitroom/frontend/ours/sign-off/sign.off.people';
import { useTeam, useTeamInvites, WaitingInvite } from '@gitroom/frontend/ours/team/team.invites';

type Role = 'USER' | 'ADMIN';

// what each role may do (Sections.ADMIN in permissions.service.ts,
// team.roles.guard.ts, and who may invite or remove whom)
const MAY: Record<Role, string> = {
  USER: 'Can plan, approve and schedule posts, and connect channels. Can’t delete a channel, change the plan or manage the team.',
  ADMIN: 'Can do everything a user can, change the plan and billing, and invite or remove users.',
};

const useSendInvite = () => {
  const fetch = useFetch();
  const toast = useToaster();
  // the business this screen was opened for
  const orgId = useUser()?.orgId;
  const { mutate } = useTeamInvites(true);
  return useCallback(
    async (email: string, role: Role) => {
      const res = await fetch('/ours/team-invites', {
        method: 'POST', body: JSON.stringify({ email, role, organizationId: orgId }),
      }).catch(() => null);
      const sent = !!res?.ok;
      toast.show(
        sent ? `Invitation sent to ${email}` : (res && (await readError(res))) || 'Could not send the invitation',
        sent ? 'success' : 'warning'
      );
      await mutate();
      return sent;
    },
    [fetch, toast, mutate, orgId]
  );
};

export const OursInviteMember: FC = () => {
  const user = useUser();
  const modals = useModals();
  const send = useSendInvite();
  const resolver = useMemo(() => classValidatorResolver(TeamInviteDto), []);
  const form = useForm<TeamInviteDto>({ defaultValues: { email: '', role: 'USER', organizationId: user?.orgId }, resolver });
  const role = useWatch({ control: form.control, name: 'role' });
  // Enter still submits while the button shows it is sending
  const sending = useRef<Promise<void> | null>(null);
  const submit = useCallback(
    async (values: TeamInviteDto) => {
      sending.current ??= send(values.email, values.role)
        .then((sent) => { if (sent) modals.closeAll(); })
        .finally(() => { sending.current = null; });
      await sending.current;
    },
    [send, modals]
  );
  return (
    <FormProvider {...form}>
      <form method="post" onSubmit={form.handleSubmit(submit)}>
        <div className="relative flex gap-[10px] flex-col flex-1 p-[16px] pt-0">
          <Input label="Email" name="email" type="email" autoComplete="off" required />
          <Select label="Role" name="role" hideErrors={true}>
            <option value="USER">User</option>
            {/* only the owner may make someone an admin */}
            {user?.role === 'SUPERADMIN' && <option value="ADMIN">Admin</option>}
          </Select>
          <p className="text-[13px] leading-[1.5] text-textItemBlur">{MAY[role]}</p>
          <p className="text-[13px] leading-[1.5] text-textItemBlur">
            We’ll email them a link that works once, only for that address, for {INVITE_DAYS} days.
          </p>
          <Button type="submit" className="mt-[10px] rounded-[8px]" loading={form.formState.isSubmitting} disabled={form.formState.isSubmitting}>
            Send invitation
          </Button>
        </div>
      </form>
    </FormProvider>
  );
};

const Waiting: FC<{ invite: WaitingInvite }> = ({ invite }) => {
  const fetch = useFetch();
  const toast = useToaster();
  const send = useSendInvite();
  const { mutate } = useTeamInvites(true);
  const [busy, setBusy] = useState(false);
  const again = useCallback(async () => {
    setBusy(true);
    await send(invite.email, invite.role);
    setBusy(false);
  }, [send, invite]);
  const withdraw = useCallback(async () => {
    const sure = await deleteDialog(
      `Withdraw the invitation to ${invite.email}? Their link will stop working.`,
      'Yes, withdraw it',
      'Withdraw invitation',
      'Keep it'
    );
    if (!sure) return;
    setBusy(true);
    const res = await fetch(`/ours/team-invites/${invite.id}`, { method: 'DELETE' }).catch(() => null);
    const answer = res?.ok ? await res.json().catch((): null => null) : null;
    if (!answer) {
      toast.show((res && !res.ok && (await readError(res))) || 'Could not withdraw the invitation', 'warning');
    } else if (answer.withdrawn) {
      toast.show('Invitation withdrawn');
    } else {
      toast.show('That invitation had already been used or replaced', 'warning');
    }
    await mutate();
    setBusy(false);
  }, [fetch, toast, mutate, invite]);
  return (
    <li className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]" data-testid="waiting-invite">
      <div className="flex-1 min-w-[200px]">
        <div className="break-all">{invite.email}</div>
        <div className="text-[12px] text-textItemBlur">
          {invite.role === 'ADMIN' ? 'Admin' : 'User'}, sent {formatDate(invite.sentAt)}, runs out{' '}
          {formatDate(invite.expiresAt)}
        </div>
      </div>
      {invite.canManage && (
        <div className="flex gap-[8px]">
          <Button secondary={true} disabled={busy} onClick={again} className="!h-[32px] !px-[12px] rounded-[8px] text-[12px]" aria-label={`Send again to ${invite.email}`}>
            Send again
          </Button>
          <Button secondary={true} disabled={busy} onClick={withdraw} className="!h-[32px] !px-[12px] rounded-[8px] text-[12px]" aria-label={`Withdraw the invitation to ${invite.email}`}>
            Withdraw
          </Button>
        </div>
      )}
    </li>
  );
};

export const OursTeamInvites: FC = () => {
  const { data } = useTeamInvites(true);
  const { data: team } = useTeam(!!data?.paused.length);
  const paused = (team || []).filter((member) => data?.paused.includes(member.user.id));
  return (
    <>
      {!!data?.included && !!data.waiting.length && (
        <div className="flex flex-col gap-[12px] border-t border-newBorder pt-[20px]">
          <h4 className="text-[15px] font-[600]">Waiting to join</h4>
          <ul className="flex flex-col gap-[14px]">
            {data.waiting.map((invite) => <Waiting key={invite.id} invite={invite} />)}
          </ul>
        </div>
      )}
      {!data?.included && !!paused.length && (
        <p className="text-[14px] leading-[1.6] [overflow-wrap:anywhere]" data-testid="team-paused">
          Your plan doesn’t include team members, so {paused.map((member) => member.user.email).join(', ')} can’t open this business
          at the moment. They’ll be back within a few minutes if you{' '}
          <Link href="/plan" className="underline underline-offset-2">choose a plan with team members</Link>.
        </p>
      )}
      <SignOffPeople />
    </>
  );
};
