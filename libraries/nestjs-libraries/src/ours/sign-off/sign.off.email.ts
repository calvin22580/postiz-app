// OURS (2026-12-27): the emails about posts waiting for the owner's yes. The
// business and people's names and notes are typed by customers, so they are
// always escaped. A post's own words are never in an email.
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { businessLabel } from '@gitroom/nestjs-libraries/ours/team/team.invite.email';

const NOTE = 500;
const link = (text: string) => `<p><a href="${escapeHtml(`${process.env.FRONTEND_URL}/approvals`)}">${text}</a></p>`;
const posts = (count: number) => (count === 1 ? '1 post' : `${count} posts`);
const listOf = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] || '');
const short = (text: string) => {
  const letters = [...text];
  return letters.length > NOTE ? letters.slice(0, NOTE - 1).join('').trimEnd() + '…' : text;
};

export const waitingEmail = ({ business, from, count }: { business: string; from: string[]; count: number }) => ({
  subject: `${posts(count)} waiting for your yes`,
  html:
    `<p>${listOf(from.map(escapeHtml))} sent you ${posts(count)} to check for ${escapeHtml(businessLabel(business))}.</p>` +
    link('Check and approve') +
    `<p>${count === 1 ? 'It won’t' : 'They won’t'} go out until you say yes.</p>`,
  footer: `You’re getting this because you chose to check your team’s posts on ${escapeHtml(brandName())}. You can change that in Settings, Teams.`,
});

export const dueSoonEmail = ({ business, count }: { business: string; count: number }) => ({
  subject: `${posts(count)} due soon still ${count === 1 ? 'needs' : 'need'} your yes`,
  html:
    `<p>${posts(count)} for ${escapeHtml(businessLabel(business))} ${count === 1 ? 'is' : 'are'} planned for the next three hours, and ${count === 1 ? 'is' : 'are'} still waiting for you.</p>` +
    link('Check and approve') +
    `<p>Without your yes, ${count === 1 ? 'it won’t' : 'they won’t'} go out. You can still approve ${count === 1 ? 'it' : 'them'} later.</p>`,
  footer: `You’re getting this because you chose to check your team’s posts on ${escapeHtml(brandName())}. You can change that in Settings, Teams.`,
});

export const noteEmail = ({ business, from, notes }: { business: string; from: string; notes: string[] }) => ({
  subject: `${from} left you ${notes.length === 1 ? 'a note' : `${notes.length} notes`} about a post`,
  html:
    `<p>${escapeHtml(from)} wrote about a post for ${escapeHtml(businessLabel(business))}:</p>` +
    notes.map((note) => `<blockquote>${escapeHtml(short(note)).replace(/\n/g, '<br>')}</blockquote>`).join('') +
    link('Open the post'),
  footer: `You’re getting this because the post is waiting to be approved on ${escapeHtml(brandName())}.`,
});
