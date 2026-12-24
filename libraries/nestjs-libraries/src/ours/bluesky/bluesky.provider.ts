// OURS: Bluesky channel with a connect form an owner can follow safely.
// Bluesky needs no developer app or review: the owner signs in with their
// handle and a password, and upstream keeps that password (encrypted) to log
// in again before each post. Upstream's form says "Identifier" and
// "Password", which invites an owner to type their main Bluesky password.
// This asks for an app password instead (Bluesky: Settings, Privacy and
// security, App passwords), which the owner can revoke on its own at any time
// without changing their real password, and explains the server field.
// A refused login says what to check. Everything else (posting, threads,
// media, analytics) is upstream's BlueskyProvider, unchanged. Registered in
// place of upstream's provider by one marked line in
// integrations/integration.manager.ts.
import { BlueskyProvider } from '@gitroom/nestjs-libraries/integrations/social/bluesky.provider';

export class OursBlueskyProvider extends BlueskyProvider {
  // Upstream's tip is about two-factor sign-in, which an app password avoids.
  override toolTip =
    'Connect with a Bluesky app password, not your main password. Create one in Bluesky under Settings, Privacy and security, App passwords.';

  // Same keys and checks as upstream, so stored channels and upstream's login
  // code read them unchanged. Only the wording the owner sees is ours.
  override async customFields() {
    const fields = await super.customFields();
    const wording: Record<string, { label: string; hint: string }> = {
      service: {
        label: 'Bluesky server',
        hint: 'Leave this as it is unless your account is hosted somewhere other than bsky.social.',
      },
      identifier: {
        label: 'Bluesky handle',
        hint: 'For example yourbusiness.bsky.social. The email address you sign in with works too.',
      },
      password: {
        label: 'App password',
        hint: 'In Bluesky, go to Settings, Privacy and security, App passwords, and add one for us. You can delete it there at any time to stop us posting.',
      },
    };
    return fields.map((field) => ({ ...field, ...wording[field.key] }));
  }

  // Upstream says only "Invalid credentials", which doesn't help an owner who
  // typed their main password. `any`, because upstream's return type lists its
  // exact messages.
  override async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }): Promise<any> {
    const result = await super.authenticate(params);
    return result === 'Invalid credentials'
      ? 'We couldn’t sign in to Bluesky. Check your handle, and use an app password, not the one you sign in with.'
      : result;
  }
}
