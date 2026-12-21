'use client';
// OURS: what upstream's password reset page (components/auth/forgot-return.tsx)
// shows when a reset does not go through. forgot-return.tsx reads the API's
// answer with oursResetRefusal and marks anything but a reset with a root form
// error of that type, so the form stays and this notice explains it:
// - 'refused': the API answered reset: false. The link was already used, a
//   newer link replaced it, or it expired. The password is unchanged, and the
//   owner gets a way to ask for a fresh link.
// - 'failed': no usable answer (offline, a timeout, a non-2xx reply or one
//   that is not JSON). We cannot tell what happened, so we only ask the owner
//   to try again, and never claim the link has expired.
import Link from 'next/link';
import { useFormContext } from 'react-hook-form';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export type OursResetRefusal = 'refused' | 'failed';

// Settles for every outcome (it never throws), so the caller can always clear
// its loading state. Undefined means the password was reset.
export async function oursResetRefusal(
  request: Promise<Response>
): Promise<OursResetRefusal | undefined> {
  try {
    const response = await request;
    if (!response.ok) return 'failed';
    const body = await response.json();
    if (body?.reset === true) return undefined;
    return body?.reset === false ? 'refused' : 'failed';
  } catch {
    return 'failed';
  }
}

export const OursResetLinkNotice = () => {
  const t = useT();
  const { formState } = useFormContext();
  const type = formState.errors.root?.type;
  if (!type) return null;
  if (type !== 'refused') {
    return (
      <div role="alert" className="mt-4 text-[14px] text-red-400">
        {t('ours_reset_failed', 'Something went wrong, please try again.')}
      </div>
    );
  }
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
