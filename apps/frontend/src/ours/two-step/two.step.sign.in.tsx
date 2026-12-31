'use client';
// OURS (2026-12-27): the code after the password, in place of upstream's
// sign-in form (components/auth/login.tsx) for someone who has two-step login
// on. Same page and address, so a saved return (the assistants' approval
// page, checkout) still works. ours/docs/two-step-login.md
import { FC, useCallback, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { LOST_OPEN_DAYS, LOST_WAIT_DAYS, RECOVERY_CODES } from '@gitroom/nestjs-libraries/ours/two-step/two.step';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { CONNECTION_LOST, SERVER_UNAVAILABLE } from '@gitroom/frontend/ours/sign-in/connection.lost';
import { formatMoment } from '@gitroom/frontend/ours/two-step/two.step.hooks';

interface Asked {
  ticket: string;
  offAt: string | null;
}

// What login.tsx needs: whether this answer asks for a code, and the screen
// that asks for it. Going back shows why, in the password form.
export const useTwoStepSignIn = (onBack: (message: string) => void) => {
  const [asked, setAsked] = useState<Asked | null>(null);
  const back = useCallback((message?: string) => {
    setAsked(null);
    if (message) onBack(message);
  }, [onBack]);
  const asks = useCallback(async (response: Response | null) => {
    if (response?.status !== 403) return false;
    const answer = await response.clone().json().catch((): null => null);
    if (answer?.twoStep !== true || !answer.ticket) return false;
    setAsked({ ticket: answer.ticket, offAt: answer.offAt || null });
    return true;
  }, []);
  return { asks, screen: asked && <TwoStepSignIn {...asked} back={back} /> };
};

const link = 'underline underline-offset-2 cursor-pointer';

const TwoStepSignIn: FC<Asked & { back: (message?: string) => void }> = ({ ticket, back, ...asked }) => {
  const fetch = useFetch();
  const [show, setShow] = useState<'app' | 'recovery' | 'lost'>('app');
  const [offAt, setOffAt] = useState(asked.offAt);
  const [emailed, setEmailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const form = useForm({ defaultValues: { code: '' } });

  const open = (next: typeof show) => () => {
    form.reset();
    setProblem('');
    setShow(next);
  };
  // The answer when it worked, or the reason shown.
  const send = async (path: string, body: object) => {
    setBusy(true);
    setProblem('');
    const res = await fetch(path, { method: 'POST', body: JSON.stringify(body) }).catch((): null => null);
    if (res?.ok) return res;
    setBusy(false);
    const message = res ? (await readError(res)) || SERVER_UNAVAILABLE : CONNECTION_LOST;
    if (res?.status === 410) back(message);
    else setProblem(message);
    return null;
  };
  const signIn = form.handleSubmit(async ({ code }) => {
    if (!code.trim() || busy) return;
    // once it worked the page itself reloads, as after upstream's sign-in
    if (!(await send('/ours/two-step/sign-in', { ticket, code }))) form.setFocus('code');
  });
  const lost = async () => {
    const res = await send('/ours/two-step/lost', { ticket });
    if (!res) return;
    setBusy(false);
    setOffAt((await res.json()).offAt);
    setEmailed(true);
  };

  if (show === 'lost') {
    return (
      <div className="flex flex-col flex-1 gap-[20px]" data-testid="two-step-lost">
        <h1 className="text-[40px] font-[500] -tracking-[0.8px] leading-[1.15]">Lost your phone?</h1>
        {offAt ? (
          <p className="text-[14px] leading-[1.6]" role="status">
            Two-step login turns off on {formatMoment(offAt)}. Sign in with just your password in the {LOST_OPEN_DAYS} days after
            that.{emailed && ' We’ve emailed you about it.'} Posts you’ve already scheduled still go out.
          </p>
        ) : (
          <>
            <p className="text-[14px] leading-[1.6]">
              If you saved your recovery codes, use one of those to get in now.
            </p>
            <p className="text-[14px] leading-[1.6]">
              If not, we can turn two-step login off in {LOST_WAIT_DAYS} days. We wait, and email you first, in case it isn’t you
              asking. Posts you’ve already scheduled still go out.
            </p>
          </>
        )}
        {problem && <p className="text-[14px] text-red-400" role="alert">{problem}</p>}
        <Button type="button" className="rounded-[10px] !h-[52px]" onClick={open('recovery')}>Use a recovery code</Button>
        {!offAt && (
          <Button type="button" secondary={true} className="rounded-[10px] !h-[52px]" loading={busy} onClick={lost}>
            Turn it off in {LOST_WAIT_DAYS} days
          </Button>
        )}
        <p className="text-sm text-center">
          <button type="button" className={link} onClick={open('app')}>Back</button>
        </p>
      </div>
    );
  }

  const recovery = show === 'recovery';
  return (
    <FormProvider {...form}>
      <form method="post" className="flex flex-col flex-1 gap-[20px]" onSubmit={signIn} data-testid="two-step-sign-in">
        <h1 className="text-[40px] font-[500] -tracking-[0.8px] leading-[1.15]">
          {recovery ? 'Enter a recovery code' : 'Enter your code'}
        </h1>
        <p className="text-[14px] leading-[1.6]">
          {recovery
            ? `Type one of the ${RECOVERY_CODES} codes you saved when you turned on two-step login. Each one works once.`
            : `Open your authenticator app and type the 6-digit code for ${brand.name}.`}
        </p>
        {offAt && (
          <p className="text-[14px] leading-[1.6] border border-newTableBorder rounded-[8px] p-[12px]">
            Two-step login is due to turn off on {formatMoment(offAt)}. If you sign in with a code, it stays on.
          </p>
        )}
        <Input
          key={show}
          label={recovery ? 'Recovery code' : 'Code'}
          name="code"
          autoFocus
          autoComplete={recovery ? 'off' : 'one-time-code'}
          autoCapitalize="characters"
          spellCheck={false}
          inputMode={recovery ? 'text' : 'numeric'}
          placeholder={recovery ? 'XXXXX-XXXXX' : '123456'}
          error={problem}
        />
        <Button type="submit" className="rounded-[10px] !h-[52px]" loading={busy}>Sign in</Button>
        <div className="flex flex-col items-center gap-[16px] text-sm">
          <button type="button" className={link} onClick={open(recovery ? 'app' : 'recovery')}>
            {recovery ? 'Use my authenticator app' : 'Use a recovery code'}
          </button>
          <button type="button" className={link} onClick={open('lost')}>I’ve lost my phone</button>
          <button type="button" className={link} onClick={() => back()}>Back to sign in</button>
        </div>
      </form>
    </FormProvider>
  );
};
