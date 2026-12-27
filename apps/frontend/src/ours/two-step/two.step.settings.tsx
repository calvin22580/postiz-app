'use client';
// OURS (2026-12-27): Settings, Global Settings: turning two-step login on and
// off, and new recovery codes. Nothing shows until it can be used
// (OURS_TWO_STEP), nor for people who don't sign in with a password.
import { FC, ReactNode, useCallback, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { formatMoment, useTwoStep, useTwoStepChange } from '@gitroom/frontend/ours/two-step/two.step.hooks';

const text = 'text-[14px] leading-[1.6]';
const quiet = 'text-[13px] leading-[1.6] text-textItemBlur';

const useCopy = () => {
  const toast = useToaster();
  return useCallback(async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.show('Copied');
    } catch {
      toast.show('We couldn’t copy that. Select it and copy it yourself.', 'warning');
    }
  }, [toast]);
};

// One question and one button, for the password and for a code.
const Ask: FC<{
  field: 'password' | 'code';
  label: string;
  button: string;
  busy: boolean;
  problem: string;
  send: (value: string) => void;
  children?: ReactNode;
}> = ({ field, label, button, busy, problem, send, children }) => {
  const form = useForm({ defaultValues: { [field]: '' } });
  return (
    <FormProvider {...form}>
      <form
        method="post"
        className="flex flex-col gap-[16px]"
        onSubmit={form.handleSubmit((values) => { if (values[field].trim() && !busy) send(values[field]); })}
      >
        {children}
        <Input
          label={label}
          name={field}
          autoFocus
          type={field === 'password' ? 'password' : 'text'}
          autoComplete={field === 'password' ? 'current-password' : 'one-time-code'}
          error={problem}
        />
        <Button type="submit" className="rounded-[8px]" loading={busy}>{button}</Button>
      </form>
    </FormProvider>
  );
};

const RecoveryCodes: FC<{ codes: string[] }> = ({ codes }) => {
  const copy = useCopy();
  const modals = useModals();
  const file = `${brand.name} recovery codes\nEach one works once.\n\n${codes.join('\n')}\n`;
  return (
    <div className="flex flex-col gap-[16px]" data-testid="recovery-codes">
      <p className={text}>
        Save these recovery codes somewhere safe, away from your phone. Each one signs you in once if you lose it. We can’t show
        them again.
      </p>
      <ul className="grid grid-cols-2 gap-[8px] rounded-[8px] border border-newTableBorder p-[16px] font-mono text-[14px]">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <div className="flex gap-[8px]">
        <Button secondary={true} className="flex-1 rounded-[8px] border border-newTableBorder" onClick={() => copy(file)}>Copy</Button>
        <a
          className="flex-1 rounded-[8px] border border-newTableBorder bg-third h-[40px] flex items-center justify-center"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(file)}`}
          download="recovery-codes.txt"
        >
          Download
        </a>
      </div>
      <Button className="rounded-[8px]" onClick={() => modals.closeAll()}>I’ve saved them</Button>
    </div>
  );
};

const TurnOn: FC = () => {
  const copy = useCopy();
  const { change, busy, problem } = useTwoStepChange();
  const [setup, setSetup] = useState<{ key: string; picture: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <RecoveryCodes codes={codes} />;
  if (!setup) {
    return (
      <Ask
        key="password" field="password" label="Password" button="Continue" busy={busy} problem={problem}
        send={async (password) => setSetup(await change<{ key: string; picture: string }>('start', { password }))}
      >
        <p className={text}>
          You’ll need an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or the one built
          into your password manager. First, your password.
        </p>
      </Ask>
    );
  }
  return (
    <Ask
      key="code" field="code" label="6-digit code" button="Turn on" busy={busy} problem={problem}
      send={async (code) => setCodes((await change<{ recoveryCodes: string[] }>('on', { code }))?.recoveryCodes || null)}
    >
      <p className={text}>Scan this with your authenticator app, then type the code it shows.</p>
      <img src={setup.picture} alt="QR code for your authenticator app" width={200} height={200} className="self-center rounded-[8px]" />
      <div className="flex flex-col gap-[6px]">
        <p className={quiet}>Can’t scan it? Type this key into the app instead.</p>
        <div className="flex items-center gap-[12px]">
          <code className="flex-1 break-all text-[13px]" data-testid="two-step-key">{setup.key.match(/.{1,4}/g)?.join(' ')}</code>
          <Button secondary={true} className="!h-[32px] !px-[12px] rounded-[8px] border border-newTableBorder text-[12px]" onClick={() => copy(setup.key)}>Copy</Button>
        </div>
      </div>
      <p className={quiet}>Turning it on signs you out on your other devices.</p>
    </Ask>
  );
};

const TurnOff: FC = () => {
  const modals = useModals();
  const toast = useToaster();
  const { change, busy, problem } = useTwoStepChange();
  return (
    <Ask
      field="code" label="Code" button="Turn off" busy={busy} problem={problem}
      send={async (code) => {
        if (!(await change('off', { code }))) return;
        toast.show('Two-step login is off');
        modals.closeAll();
      }}
    >
      <p className={text}>Type a code from your authenticator app, or a recovery code. After this, your password alone signs you in.</p>
    </Ask>
  );
};

const NewCodes: FC = () => {
  const { change, busy, problem } = useTwoStepChange();
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <RecoveryCodes codes={codes} />;
  return (
    <Ask
      field="code" label="Code" button="Make new codes" busy={busy} problem={problem}
      send={async (code) => setCodes((await change<{ recoveryCodes: string[] }>('recovery-codes', { code }))?.recoveryCodes || null)}
    >
      <p className={text}>Type a code from your authenticator app, or a recovery code. Your old recovery codes stop working.</p>
    </Ask>
  );
};

export const OursTwoStepSettings: FC = () => {
  const { data } = useTwoStep();
  const { openModal } = useModals();
  const { change, busy, problem } = useTwoStepChange();
  const open = (title: string, children: ReactNode) => () => openModal({ title, children, size: 440, withCloseButton: true });
  if (!data?.available) return null;
  return (
    <div className="my-[16px] bg-sixth border-fifth border rounded-[4px] p-[24px] flex flex-col gap-[24px]" data-testid="two-step-settings">
      <div className="mt-[4px]">Two-step login</div>
      {data.on && data.offAt && (
        <div className="flex flex-col items-start gap-[12px] rounded-[8px] border border-newTableBorder p-[16px]" role="alert">
          <p className={text}>
            Someone with your password said they’d lost their phone, so two-step login turns off on {formatMoment(data.offAt)}. If
            that wasn’t you, keep it on, then reset your password.
          </p>
          <Button loading={busy} className="rounded-[8px]" onClick={() => change('keep')}>Keep it on</Button>
          {problem && <p className="text-[13px] text-red-400">{problem}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-[16px]">
        <div className="flex-1 min-w-[220px] flex flex-col gap-[4px]">
          <div className="text-[14px]">{data.on ? 'On' : 'Off'}</div>
          <div className={quiet}>
            {!data.on
              ? 'Add a code from your phone to your password, so a stolen password isn’t enough to get in.'
              : `Signing in takes your password and a code from your authenticator app. You have ${data.codesLeft} recovery ${data.codesLeft === 1 ? 'code' : 'codes'} left.`}
          </div>
        </div>
        {data.on ? (
          <div className="flex flex-wrap gap-[8px]">
            <Button secondary={true} className="rounded-[8px] border border-newTableBorder" onClick={open('New recovery codes', <NewCodes />)}>New recovery codes</Button>
            <Button secondary={true} className="rounded-[8px] border border-newTableBorder" onClick={open('Turn off two-step login', <TurnOff />)}>Turn off</Button>
          </div>
        ) : (
          <Button className="rounded-[8px]" onClick={open('Turn on two-step login', <TurnOn />)}>Turn on</Button>
        )}
      </div>
    </div>
  );
};
