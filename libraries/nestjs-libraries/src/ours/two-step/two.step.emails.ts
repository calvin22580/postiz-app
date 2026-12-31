// OURS (2026-12-27): the emails about two-step login. Always sent, whatever
// the email choices on the account say: each is a change to how they sign in.
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { LOST_OPEN_DAYS, LOST_WAIT_DAYS } from './two.step';

const link = (path: string, text: string) => `<a href="${escapeHtml(process.env.FRONTEND_URL + path)}">${text}</a>`;
const settings = () => link('/settings', 'Settings');
const reset = () => link('/auth/forgot', 'Reset your password');

// "30/12/2026, 12:46 GMT"
const moment = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: captionTimezone(), timeZoneName: 'short',
  }).format(at);

export const turnedOnEmail = () => ({
  subject: 'Two-step login is on',
  html:
    `<p>From now on, signing in to ${escapeHtml(brandName())} takes your password and a code from your authenticator app. We’ve signed you out everywhere else.</p>` +
    `<p>Keep your recovery codes somewhere safe. Each one gets you in once if you lose your phone.</p>` +
    `<p>If this wasn’t you, ${reset().replace('Reset', 'reset')}, then sign in and choose “I’ve lost my phone”. That turns it off in ${LOST_WAIT_DAYS} days.</p>`,
});

export const turnedOffEmail = () => ({
  subject: 'Two-step login is off',
  html:
    `<p>Your password alone now signs you in to ${escapeHtml(brandName())}. You can turn two-step login on again in ${settings()}.</p>` +
    `<p>If this wasn’t you, ${reset().replace('Reset', 'reset')}, then turn it on again.</p>`,
});

export const recoveryCodeEmail = (left: number) => ({
  subject: 'A recovery code was used',
  html:
    `<p>Someone used one of your recovery codes on ${escapeHtml(brandName())}. ${left === 1 ? '1 is' : `${left || 'None'} are`} left. You can make new ones in ${settings()}.</p>` +
    `<p>If this wasn’t you, ${reset().replace('Reset', 'reset')} now, then make new recovery codes.</p>`,
});

export const lostPhoneEmail = (offAt: Date) => ({
  subject: 'Two-step login will be turned off',
  html:
    `<p>Someone with your password told us they’ve lost their phone and their recovery codes. After ${moment(offAt)}, your password alone will sign you in.</p>` +
    `<p><strong>If this was you</strong>, sign in within ${LOST_OPEN_DAYS} days of that time. Posts you’ve already scheduled still go out.</p>` +
    `<p><strong>If this wasn’t you</strong>, someone knows your password. ${reset()} now: that stops it.</p>`,
});
