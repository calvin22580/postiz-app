'use client';

import { useForm, SubmitHandler, FormProvider } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import Link from 'next/link';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useMemo, useState } from 'react';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { GithubProvider } from '@gitroom/frontend/components/auth/providers/github.provider';
import { OauthProvider } from '@gitroom/frontend/components/auth/providers/oauth.provider';
import { GoogleProvider } from '@gitroom/frontend/components/auth/providers/google.provider';
import { AppleProvider } from '@gitroom/frontend/components/auth/providers/apple.provider';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { FarcasterProvider } from '@gitroom/frontend/components/auth/providers/farcaster.provider';
import WalletProvider from '@gitroom/frontend/components/auth/providers/wallet.provider';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { OursIfGoogleSignIn, OursIfSocialSignIn, OursSignUpLabel, OursSignUpLink } from '@gitroom/frontend/ours/sign-in/sign.in.options'; // OURS (2026-12-12): no Google on our hosted app until it is switched on, no empty "Continue With", early access while sign-up is closed
import { CONNECTION_LOST, unusableAnswer } from '@gitroom/frontend/ours/sign-in/connection.lost'; // OURS (2026-12-24): what to say when the request got no usable answer
import { useTwoStepSignIn } from '@gitroom/frontend/ours/two-step/two.step.sign.in'; // OURS (2026-12-27): two-step login
type Inputs = {
  email: string;
  password: string;
  providerToken: '';
  provider: 'LOCAL';
};
export function Login() {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [notActivated, setNotActivated] = useState(false);
  const {
    isGeneral,
    neynarClientId,
    appleClientId,
    billingEnabled,
    genericOauth,
  } = useVariables();
  const resolver = useMemo(() => {
    return classValidatorResolver(LoginUserDto);
  }, []);
  const form = useForm<Inputs>({
    resolver,
    defaultValues: {
      providerToken: '',
      provider: 'LOCAL',
    },
  });
  const fetchData = useFetch();
  const twoStep = useTwoStepSignIn((message) => form.setError('email', { message })); // OURS (2026-12-27): two-step login
  const onSubmit: SubmitHandler<Inputs> = async (data) => {
    setLoading(true);
    setNotActivated(false);
    const login = await fetchData('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        ...data,
        provider: 'LOCAL',
      }),
    }).catch(() => null); // OURS (2026-12-24): no answer (offline)
    if (await twoStep.asks(login)) { setLoading(false); return; } // OURS (2026-12-27): the password was right, now the code
    const problem = unusableAnswer(login); if (!login || problem) { setLoading(false); form.setError('email', { message: problem || CONNECTION_LOST }); return; } // OURS (2026-12-24): offline or an answer that isn't the form's (a 503 during a release): stop the spinner and say so, the fields stay as typed
    if (login.status === 400) {
      const errorMessage = await login.text().catch(() => CONNECTION_LOST); // OURS (2026-12-24): the connection dropped while the message was read
      if (errorMessage === 'User is not activated') {
        setNotActivated(true);
      } else {
        form.setError('email', {
          message: errorMessage,
        });
      }
      setLoading(false);
    }
  };
  if (twoStep.screen) return twoStep.screen; // OURS (2026-12-27): the code, in place of the form
  return (
    <FormProvider {...form}>
      <form method="post" className="flex-1 flex" onSubmit={form.handleSubmit(onSubmit)}>{/* OURS (2026-12-24): the form is sent by POST (QA R36-001) */}
        <div className="flex flex-col flex-1">
          <div>
            <h1 className="text-[40px] font-[500] -tracking-[0.8px] text-start cursor-pointer">
              {t('sign_in', 'Sign In')}
            </h1>
          </div>
          {/* OURS (2026-12-12): no heading with nothing to continue with */}
          <OursIfSocialSignIn gap>
          <div className="text-[14px] mt-[32px] mb-[12px]">
            {t('continue_with', 'Continue With')}
          </div>
          </OursIfSocialSignIn>
          <div className="flex flex-col">
            {isGeneral && genericOauth ? (
              <OauthProvider />
            ) : !isGeneral ? (
              <GithubProvider />
            ) : (
              <div className="gap-[8px] flex">
                <OursIfGoogleSignIn><GoogleProvider /></OursIfGoogleSignIn>{/* OURS (2026-12-12): left out on our hosted app until it is switched on */}
                {!!appleClientId && <AppleProvider />}
                {!!neynarClientId && <FarcasterProvider />}
                {billingEnabled && <WalletProvider />}
              </div>
            )}
            {/* OURS (2026-12-12): no "or" divider with nothing above it */}
            <OursIfSocialSignIn>
            <div className="h-[20px] mb-[24px] mt-[24px] relative">
              <div className="absolute w-full h-[1px] bg-fifth top-[50%] -translate-y-[50%]" />
              <div
                className={`absolute z-[1] justify-center items-center w-full start-0 -top-[4px] flex`}
              >
                <div className="px-[16px]">{t('or', 'or')}</div>
              </div>
            </div>
            </OursIfSocialSignIn>
            <div className="flex flex-col gap-[12px]">
              <div className="text-textColor">
                <Input
                  label="Email"
                  translationKey="label_email"
                  {...form.register('email')}
                  type="email"
                  placeholder={t('email_address', 'Email Address')}
                />
                <Input
                  label="Password"
                  translationKey="label_password"
                  {...form.register('password')}
                  autoComplete="off"
                  type="password"
                  placeholder={t('label_password', 'Password')}
                />
              </div>
              {notActivated && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-[10px] p-4 mb-4">
                  <p className="text-amber-400 text-sm mb-2">
                    {t(
                      'account_not_activated',
                      'Your account is not activated yet. Please check your email for the activation link.'
                    )}
                  </p>
                  <Link
                    href="/auth/activate"
                    className="text-amber-400 underline hover:font-bold text-sm"
                  >
                    {t('resend_activation_email', 'Resend Activation Email')}
                  </Link>
                </div>
              )}
              <div className="text-center mt-6">
                <div className="w-full flex">
                  <Button
                    type="submit"
                    className="flex-1 rounded-[10px] !h-[52px]"
                    loading={loading}
                  >
                    {t('sign_in_1', 'Sign in')}
                  </Button>
                </div>
                <p className="mt-4 text-sm">
                  {t('don_t_have_an_account', "Don't Have An Account?")}&nbsp;
                  {/* OURS (2026-12-14): keep OAuth parameters out of the trial link */}
                  <OursSignUpLink className="underline cursor-pointer">
                    <OursSignUpLabel>{t('sign_up', 'Sign Up')}</OursSignUpLabel>{/* OURS (2026-12-12): "Ask for early access" while sign-up is closed */}
                  </OursSignUpLink>
                </p>
                <p className="mt-4 text-sm">
                  <Link
                    href="/auth/forgot"
                    className="underline hover:font-bold cursor-pointer"
                  >
                    {t('forgot_password', 'Forgot password')}
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
