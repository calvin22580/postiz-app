'use client';
// OURS (2026-12-22): the button on /stop-reminders.html. Outside the app's
// layout, so it talks to the backend directly and needs no sign-in.
import { FC, useState } from 'react';

export const StopReminders: FC<{ token: string; backendUrl: string; contactEmail: string }> = ({
  token, backendUrl, contactEmail,
}) => {
  const [state, setState] = useState<'ask' | 'busy' | 'again' | 'done' | 'refused'>(token ? 'ask' : 'refused');
  const stop = async () => {
    setState('busy');
    const status = await fetch(`${backendUrl}/ours/stop-reminders?t=${encodeURIComponent(token)}`, { method: 'POST' })
      .then((response) => response.status)
      .catch(() => 0);
    // 400: the link itself is wrong. Anything else may work on another try.
    setState(status === 200 ? 'done' : status === 400 ? 'refused' : 'again');
  };
  return (
    <div className="flex flex-col gap-[16px]" aria-live="polite">
      {state === 'done' ? (
        <p data-testid="reminders-stopped">
          Done. We won’t send you any more reminders about your first week. Emails about your account and plan still come.
        </p>
      ) : state === 'refused' ? (
        <p data-testid="reminders-not-stopped">
          We couldn’t stop them from this link. Try the link in your latest reminder, or email{' '}
          <a href={`mailto:${contactEmail}`} className="text-btnPrimary underline underline-offset-2">{contactEmail}</a>{' '}
          and we’ll do it for you.
        </p>
      ) : (
        <>
          <p>
            {state === 'again'
              ? 'That didn’t go through. Please try again.'
              : 'We’ll stop the reminders about your first week. Emails about your account and plan still come.'}
          </p>
          <button
            type="button" onClick={stop} disabled={state === 'busy'}
            className="inline-flex min-h-[44px] items-center self-start rounded-full bg-btnPrimary px-[22px] font-[600] text-white focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {state === 'busy' ? 'Stopping…' : 'Stop reminders'}
          </button>
        </>
      )}
    </div>
  );
};
