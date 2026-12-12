import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
export const dynamic = 'force-dynamic';
import { Register } from '@gitroom/frontend/components/auth/register';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import Link from 'next/link';
import { getT } from '@gitroom/react/translation/get.translation.service.backend';
import { LoginWithOidc } from '@gitroom/frontend/components/auth/login.with.oidc';
import { OursRegistrationClosed } from '@gitroom/frontend/ours/brand/auth.panel'; // OURS (2026-12-10): how to get early access
import { publicTrialsEnabled } from '@gitroom/frontend/ours/sign-in/sign.in.config'; // OURS (2026-12-12): self-service trial sign-up
import { TrialRegistration } from '@gitroom/frontend/ours/trial/trial.registration'; // OURS (2026-12-12): self-service trial sign-up
export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Register`,
  description: '',
};
export default async function Auth(params: {searchParams: Promise<{provider: string}>}) {
  const t = await getT();
  if (process.env.DISABLE_REGISTRATION === 'true') {
    const canRegister = (
      await (await internalFetch('/auth/can-register')).json()
    ).register;
    if (!canRegister && !(await params?.searchParams)?.provider) {
      if (publicTrialsEnabled()) return <TrialRegistration />; // OURS (2026-12-12): self-service trial sign-up when public trials are on
      return (
        <>
          <LoginWithOidc />
          <div className="text-center">
            {t('registration_is_disabled', 'Registration is disabled')}
            <br />
            <Link className="underline hover:font-bold" href="/auth/login">
              {t('login_instead', 'Login instead')}
            </Link>
            <OursRegistrationClosed /> {/* OURS (2026-12-10): how to ask for early access while sign-up is closed */}
          </div>
        </>
      );
    }
  }
  return <Register />;
}
