'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useReturnUrl } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';

const field = 'block mt-1 w-full rounded-lg bg-newBgColor p-3 text-base focus:ring-2 focus:ring-white';

export function OwnerRegistration() {
  const fetch = useFetch();
  const router = useRouter();
  const returnUrl = useReturnUrl();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      // An earlier sign-in may have saved a team-join redirect for activation.
      returnUrl.getAndClear();
      const data = new FormData(form);
      const response = await fetch('/auth/owner-invite', {
        method: 'POST',
        body: JSON.stringify({
          code: data.get('code'), email: data.get('email'),
          company: data.get('company'), password: data.get('password'),
        }),
      });
      if (response.ok && (await response.json()).activate === true) {
        form.reset();
        router.replace('/auth/activate');
        return;
      }
    } catch {
      // A lost response may mean the account is already awaiting activation.
    }
    setError('Check your inbox for an activation email. If none arrives, check the code and invited address in a fresh private window or contact us.');
    setBusy(false);
  }

  return (
    <form method="post" onSubmit={submit} autoComplete="off" className="flex w-full flex-col gap-4 text-sm">
      <h1 className="text-3xl font-semibold">Create your workspace</h1>
      <p>Use your invitation to set up a separate space for your business. We’ll email you a link to verify your address.</p>
      <label>Invitation code
        <input name="code" type="password" autoComplete="off" pattern="[a-f0-9]{64}" required className={field} />
      </label>
      <label>Invited email address
        <input name="email" type="email" required className={field} />
      </label>
      <label>Business name
        <input name="company" minLength={3} maxLength={128} required className={field} />
      </label>
      <label>New password (12–64 characters)
        <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={64} required className={field} />
      </label>
      <p className="text-xs">By registering you agree to our <a className="underline" href={legalPaths.terms}>terms of service</a> and <a className="underline" href={legalPaths.privacy}>privacy policy</a>.</p>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="rounded-full p-3 text-base font-semibold focus:ring-2 disabled:opacity-60" style={{ backgroundColor: brand.colour }}>
        {busy ? 'Creating your workspace…' : 'Create my workspace'}
      </button>
    </form>
  );
}
