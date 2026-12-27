// OURS (2026-12-27): the emails that tell people about a change to their
// account. Always sent, whatever the email choices on the account say: they
// are how someone finds out about a change they didn't make. Channel,
// business and assistant names are typed by other people, so they are always
// escaped and kept short.
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { COMPANY, escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { businessLabel } from '@gitroom/nestjs-libraries/ours/team/team.invite.email';

export type AccountEmail = { subject: string; html: string };
export type ChannelLabel = { name: string; platform: string };

const NAME = 60;

const link = (path: string, text: string) => `<a href="${escapeHtml(process.env.FRONTEND_URL + path)}">${text}</a>`;

// "27/12/2026, 23:12 GMT"
const moment = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: captionTimezone(), timeZoneName: 'short',
  }).format(at);

const short = (text: string) => {
  const letters = [...text.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim()];
  return letters.length > NAME ? letters.slice(0, NAME - 1).join('').trimEnd() + '…' : letters.join('');
};

// “Smith & Sons” (Facebook Page), or just Facebook Page when it has no name
const channel = ({ name, platform }: ChannelLabel) =>
  escapeHtml(short(name) ? `“${short(name)}” (${short(platform)})` : short(platform));

const wasntYou = (first: string) =>
  `<p><strong>If this wasn’t you</strong>, ${first} ${link('/help-account-access.html', 'If you think someone got into your account')} has the steps.</p>`;
const reset = () => `${link('/auth/forgot', 'reset your password')} now.`;

export const passwordChangedEmail = (at: Date, assistants: number): AccountEmail => ({
  subject: 'Your password has been changed',
  html:
    `<p>The password for your ${escapeHtml(brandName())} account was changed on ${moment(at)}. We’ve signed you out everywhere, so sign in again with the new one.</p>` +
    (assistants ? `<p>We’ve also disconnected your AI ${assistants === 1 ? 'assistant' : 'assistants'}. You can connect ${assistants === 1 ? 'it' : 'them'} again in ${link('/connect-claude', 'AI assistants')}.</p>` : '') +
    `<p>If this was you, there’s nothing else to do.</p>` +
    wasntYou(reset()),
});

export const channelConnectedEmail = (business: string, channels: ChannelLabel[], at: Date): AccountEmail => ({
  subject: channels.length === 1 ? 'A channel was connected' : `${channels.length} channels were connected`,
  html:
    `<p>${channels.map(channel).join(', ')} ${channels.length === 1 ? 'was' : 'were'} connected to ${escapeHtml(businessLabel(business))} on ${escapeHtml(brandName())}, on ${moment(at)}.</p>` +
    `<p>You can see or remove your channels beside your ${link('/launches', 'calendar')}.</p>` +
    wasntYou(`and nobody you invited did it, ${reset()}`),
});

export const channelRemovedEmail = (business: string, channels: ChannelLabel[], at: Date): AccountEmail => ({
  subject: channels.length === 1 ? 'A channel was disconnected' : `${channels.length} channels were disconnected`,
  html:
    `<p>${channels.map(channel).join(', ')} ${channels.length === 1 ? 'was' : 'were'} disconnected from ${escapeHtml(businessLabel(business))} on ${escapeHtml(brandName())}, on ${moment(at)}. Posts scheduled there won’t go out.</p>` +
    `<p>The account itself is still there, with everything already posted on it. You can connect it again from your ${link('/launches', 'calendar')}.</p>` +
    wasntYou(`and nobody you invited did it, ${reset()}`),
});

export const assistantConnectedEmail = (business: string, assistant: string, at: Date): AccountEmail => ({
  subject: 'An AI assistant was connected',
  html:
    `<p>An AI assistant${short(assistant) ? ` that calls itself “${escapeHtml(short(assistant))}”` : ''} was allowed to use ${escapeHtml(businessLabel(business))} on ${escapeHtml(brandName())}, on ${moment(at)}. It can do only what was agreed to on that screen.</p>` +
    `<p>You can see or disconnect it in ${link('/connect-claude', 'AI assistants')}.</p>` +
    wasntYou(`disconnect it, then ${reset()}`),
});

export const accountDeletedEmail = (at: Date): AccountEmail => ({
  subject: `Your ${brandName()} account has been deleted`,
  html:
    `<p>Your account was deleted on ${moment(at)}. If the business was yours, it was deleted too, with its channels and posts, and scheduled posts won’t go out.</p>` +
    `<p>Posts that are already published stay where they are. We keep a few things, such as billing records. ${link('/data-deletion.html', 'How to delete your data')} lists them, and shows how to remove our access on each platform.</p>` +
    `<p><strong>If this wasn’t you</strong>, email <a href="mailto:${COMPANY.contactEmail}">${COMPANY.contactEmail}</a> as soon as you can.</p>`,
});
