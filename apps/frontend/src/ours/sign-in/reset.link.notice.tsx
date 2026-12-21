'use client';
// OURS: what upstream's password reset page (components/auth/forgot-return.tsx)
// shows when the API refuses the link: it was already used, a newer link
// replaced it, or it expired. The password is unchanged, so the form stays and
// the owner gets a way to ask for a fresh link. forgot-return.tsx marks the
// refusal with a root form error.
import Link from 'next/link';
import { useFormContext } from 'react-hook-form';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export const OursResetLinkNotice = () => {
  const t = useT();
  const { formState } = useFormContext();
  if (!formState.errors.root) return null;
  return (
    <div role="alert" className="mt-4 text-[14px] text-red-400">
      {t(
        'ours_reset_link_refused',
        'This link has expired or has already been used, so your password has not changed.'
      )}{' '}
      <Link href="/auth/forgot" className="underline cursor-pointer">
        {t('ours_reset_link_request_new', 'Request a new link.')}
      </Link>
    </div>
  );
};
