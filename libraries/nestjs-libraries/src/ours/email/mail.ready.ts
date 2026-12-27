// OURS (2026-12-24): is the email provider there? Sign-up and "Forgot password"
// answer everyone alike, so they can't say afterwards that an email failed: they
// said "sent" while email was down. They now ask this first, before the attempt
// is counted. Only this check decides it, never a failed email: that would tell
// the next visitor about someone else's address.
import type { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';

export const EMAIL_UNAVAILABLE = 'We can’t send emails right now. Please try again in a few minutes.';

// For the SMTP provider. Its own limits (2 minutes and 30 seconds) kept a
// visitor waiting for a minute and a half.
export const mailTimeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000 };

const CHECK_MS = 8_000;
// However many ask, the provider is checked this often at most.
const UP_MS = 30_000;
const DOWN_MS = 15_000;

let known: { up: boolean; until: number } | undefined;
// Refuses nobody until the check has worked once since the app started: where
// it never works, although emails do go out, it must not close sign-up.
let proven = false;
let checking: Promise<boolean> | undefined;

// Connects and signs in, and sends nothing. A provider without a check of its
// own counts as there.
export async function mailReady({ verify }: Pick<EmailInterface, 'verify'>) {
  if (!verify) return true;
  if (known && Date.now() < known.until) return known.up || !proven;
  checking ??= new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), CHECK_MS);
    verify().then(() => resolve(true), () => resolve(false)).finally(() => clearTimeout(timer));
  }).then((up) => {
    if (up && !proven) console.log('The email provider answered our check for the first time since the app started.');
    if (!up) {
      console.error(proven
        ? 'The email provider can’t be reached, so sign-up codes and reset links are refused for now.'
        : 'The email provider hasn’t answered our check since the app started, so nobody is refused because of it.');
    }
    proven ||= up;
    known = { up, until: Date.now() + (up ? UP_MS : DOWN_MS) };
    return up;
  }).finally(() => { checking = undefined; });
  // nobody waits for a check that can't refuse them
  return proven ? checking : true;
}

// Certainly not taken, for a reason that passes: no connection was made, or the
// server said no for now (a daily limit is 451, a wrong password 535). SMTP 550
// to 559 refuse this message or address for good. A connection lost halfway may
// have left the email there, and a provider without these details can't tell.
export const canSendAgain = (err: unknown) => {
  const { responseCode, syscall, timeoutType } =
    (err || {}) as { responseCode?: number; syscall?: string; timeoutType?: string };
  if (responseCode) return responseCode < 550 || responseCode >= 560;
  return ['connect', 'getaddrinfo'].includes(syscall!) || ['CONNECT_TIMEOUT', 'GREETING_TIMEOUT'].includes(timeoutType!);
};

export const forgetMailCheck = () => {
  known = checking = undefined;
  proven = false;
};
