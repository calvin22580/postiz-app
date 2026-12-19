'use client';

import { useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

export function OwnerInviteAdmin() {
  const user = useUser();
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  if (!user?.isSuperAdmin || user.impersonate) return <p>Platform administrator access required.</p>;

  async function submit(action: 'issue' | 'revoke', form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setCode('');
    setStatus('');
    try {
      const response = await fetch('/ours/owner-invite/' + action, {
        method: 'POST',
        body: JSON.stringify(form ? { email: new FormData(form).get('email') } : {}),
      });
      if (!response.ok) {
        setStatus(response.status === 409
          ? 'Check for an existing account, a pending code or a code used in the last 24 hours.'
          : 'Could not complete the request. Check the invitation settings.');
        return;
      }
      const result = await response.json();
      if (action === 'revoke') setStatus(result.revoked ? 'Invitation revoked.' : 'No pending invitation.');
      else setCode(result.code);
      form?.reset();
    } catch {
      setStatus('Request unconfirmed. Revoke any pending invitation before trying again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form method="post" autoComplete="off" onSubmit={event => {
      event.preventDefault();
      void submit('issue', event.currentTarget);
    }} className="flex max-w-lg flex-col gap-4 rounded-xl bg-newBgColorInner p-6">
      <h1 className="text-2xl font-semibold">Invite one business owner</h1>
      <p>This creates a separate workspace. No invitation email is sent.</p>
      <label>Owner’s email address
        <input name="email" type="email" required className="mt-1 block w-full rounded-lg bg-newBgColor p-3 focus:ring-2" />
      </label>
      <button disabled={busy || !!code} className="rounded-full bg-btnPrimary p-3 font-semibold text-white disabled:opacity-60">Issue code</button>
      {code && (
        <div className="flex flex-col gap-3">
          <p>Share this code privately, separately from /auth/owner. It expires in 24 hours and can’t be retrieved again.</p>
          <code className="break-all select-all" data-sentry-block="true">{code}</code>
          <button type="button" className="underline" onClick={() => setCode('')}>Hide code</button>
        </div>
      )}
      <button id="revoke" type="button" onClick={() => submit('revoke')} disabled={busy} className="underline">Revoke the pending invitation</button>
      <p role="status">{busy ? 'Working…' : status}</p>
    </form>
  );
}
