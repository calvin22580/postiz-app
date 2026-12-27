// OURS (2026-12-24): the two emails about joining a business. The business
// name is typed by whoever signed up, so it is always escaped, kept short and
// left out when it carries a web address (/join-team shows the same).
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { INVITE_DAYS, TeamRole } from './team.invites';

const NAME = 60;

export const businessLabel = (name: string | null | undefined) => {
  const text = (name || '').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
  if (!text || /:\/\/|\bwww\.|[\p{L}\d]\.\p{L}{2,}/iu.test(text)) return 'a business';
  const letters = [...text];
  return letters.length > NAME ? letters.slice(0, NAME - 1).join('').trimEnd() + '…' : text;
};

const asRole = (role: TeamRole) => (role === 'ADMIN' ? 'an admin' : 'a user');

export const inviteEmail = (invite: { business: string; inviter: string; email: string; role: TeamRole; url: string }) => {
  const business = businessLabel(invite.business);
  return {
    subject: `Join ${business} on ${brandName()}`,
    html:
      `<p>${escapeHtml(invite.inviter)} has invited you to help with ${escapeHtml(business)} on ${escapeHtml(brandName())}, as ${asRole(invite.role)}.</p>` +
      `<p><a href="${escapeHtml(invite.url)}">See the invitation</a></p>` +
      `<p>Nothing happens until you choose to join. The link is only for ${escapeHtml(invite.email)}, works once and runs out after ${INVITE_DAYS} days. Please don’t forward it.</p>`,
    footer: 'If you weren’t expecting this, you can ignore it and you won’t be added to anything.',
  };
};

export const joinedEmail = (joined: { business: string; email: string; role: TeamRole }) => {
  const business = businessLabel(joined.business);
  return {
    subject: `${joined.email} has joined ${business}`,
    html:
      `<p>${escapeHtml(joined.email)} accepted your invitation and can now use ${escapeHtml(business)} on ${escapeHtml(brandName())}, as ${asRole(joined.role)}.</p>` +
      `<p>You can change what they may do, or remove them, in <a href="${escapeHtml(`${process.env.FRONTEND_URL}/settings?tab=teams`)}">Settings, Teams</a>.</p>`,
    footer: 'You’re getting this because you invited them.',
  };
};
