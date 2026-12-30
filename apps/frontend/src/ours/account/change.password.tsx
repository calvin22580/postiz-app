'use client';
// OURS (2026-12-27): changing the password while signed in (Settings). It
// emails the same link as "Forgot password", so there is one way to set a
// password and one set of rules, and whoever does it needs the inbox too.
import { useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';

export const OursChangePassword = ({ email }: { email: string }) => {
  const t = useT();
  const fetchData = useFetch();
  const [state, setState] = useState<'ready' | 'sending' | 'sent' | 'failed' | 'enough'>('ready');

  const send = async () => {
    if (state === 'sending') return; // the button still takes Enter while it spins
    setState('sending');
    try {
      const answer = await fetchData('/auth/forgot', { method: 'POST', body: JSON.stringify({ email, provider: 'LOCAL' }) });
      // the answer is the same when the email itself fails (trial.recovery.interceptor.ts),
      // so the button stays on for another try, up to the server's limit
      setState(answer.status === 429 ? 'enough' : answer.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  return (
    <div className="flex items-center justify-between gap-[24px] mobile:flex-col mobile:items-start">
      <div className="text-[14px]">
        <div>{t('ours_password', 'Password')}</div>
        <div role="status" className="text-textItemBlur">
          {state === 'sent'
            ? t('ours_password_link_sent', 'Check your email for the link. It works for 20 minutes.')
            : state === 'failed'
              ? t('ours_password_link_failed', 'We couldn’t send the link. Please try again in a few minutes.')
              : state === 'enough'
                ? t('ours_password_link_enough', 'You’ve asked for a few links already. Use the newest one, or try again tomorrow.')
                : t('ours_password_link', 'We’ll email you a link to choose a new one.')}
        </div>
      </div>
      <Button className="rounded-[8px]" loading={state === 'sending'} onClick={send}>
        {t('ours_change_password', 'Change password')}
      </Button>
    </div>
  );
};
