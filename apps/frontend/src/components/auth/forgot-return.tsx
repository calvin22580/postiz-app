'use client';
import { useForm, SubmitHandler, FormProvider } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import Link from 'next/link';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useMemo, useState } from 'react';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { OursForgotReturnPasswordDto as ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/ours/sign-in/reset.password.dto'; // OURS (2026-12-19): a new password needs 12 to 64 characters, as at sign-up
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { OursResetLinkNotice, oursResetRefusal } from '@gitroom/frontend/ours/sign-in/reset.link.notice'; // OURS (2026-12-21): says why a reset did not go through
type Inputs = {
  password: string;
  repeatPassword: string;
  token: string;
};
export function ForgotReturn({ token }: { token: string }) {
  const [loading, setLoading] = useState(false);
  const t = useT();
  const [state, setState] = useState(false);
  const resolver = useMemo(() => {
    return classValidatorResolver(ForgotReturnPasswordDto);
  }, []);
  const form = useForm<Inputs>({
    resolver,
    mode: 'onChange',
    defaultValues: {
      token,
    },
  });
  const fetchData = useFetch();
  const onSubmit: SubmitHandler<Inputs> = async (data) => {
    setLoading(true);
    const refusal = await oursResetRefusal( // OURS (2026-12-21): never throws, so a network error or a non-2xx reply cannot leave the button loading
      fetchData('/auth/forgot-return', {
        method: 'POST',
        body: JSON.stringify({
          ...data,
        }),
      })
    );
    if (refusal) {
      // OURS (2026-12-21): a refused link (used, replaced or expired) or a failed request: keep the form and say which (OursResetLinkNotice)
      form.setError('root', { type: refusal });
      setLoading(false);
      return false;
    }
    setState(true);
    setLoading(false);
  };
  return (
    <FormProvider {...form}>
      <form method="post" onSubmit={form.handleSubmit(onSubmit)}>{/* OURS (2026-12-24): the form is sent by POST (QA R36-001) */}
        <div>
          <h1 className="text-3xl font-bold text-start mb-4 cursor-pointer">
            {t('forgot_password_1', 'Forgot Password')}
          </h1>
        </div>
        {!state ? (
          <>
            <div className="space-y-4 text-textColor">
              <Input
                label="New Password"
                translationKey="label_new_password"
                {...form.register('password')}
                type="password"
                placeholder={t('label_password', 'Password')}
              />
              <Input
                label="Repeat Password"
                translationKey="label_repeat_password"
                {...form.register('repeatPassword')}
                type="password"
                placeholder={t('label_repeat_password', 'Repeat Password')}
              />
            </div>
            <OursResetLinkNotice />{/* OURS (2026-12-21): shown only when the reset did not go through */}
            <div className="text-center mt-6">
              <div className="w-full flex">
                <Button type="submit" className="flex-1" loading={loading}>
                  {t('change_password', 'Change Password')}
                </Button>
              </div>
              <p className="mt-4 text-sm">
                <Link href="/auth/login" className="underline cursor-pointer">
                  {t('go_back_to_login', 'Go back to login')}
                </Link>
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="text-start mt-6">
              {t(
                'we_successfully_reset_your_password_you_can_now_login_with_your',
                'We successfully reset your password. You can now login with your'
              )}
            </div>
            <p className="mt-4 text-sm">
              <a href="/auth/logout" className="underline cursor-pointer">{/* OURS (2026-12-27): also clears the old sign-in of someone who was signed in */}
                {t('go_back_to_login', 'Go back to login')}
              </a>
            </p>
          </>
        )}
      </form>
    </FormProvider>
  );
}
