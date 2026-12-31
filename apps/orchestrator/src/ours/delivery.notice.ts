import { Context } from '@temporalio/activity';
import type { PrismaClient } from '@prisma/client';
import { blogSiteFor } from '@gitroom/nestjs-libraries/ours/blog/blog.sites';
import { runRoot } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { sentence } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

// OURS (2026-12-17): the frozen activity input cannot tell us if dispatch
// started or a receipt committed. Replace only the known Facebook failure.
export function deliveryNotice(subject: string, message: string, type: string) {
  if (type === 'fail' && subject === "We couldn't confirm your post on Facebook" &&
      message.startsWith("Your post was sent to Facebook, but we couldn't confirm it was published. Please check your ") &&
      message.endsWith(' account before posting again to avoid duplicates.')) {
    return {
      subject: 'Check your Facebook post',
      message: 'Check Calendar and the Facebook Page before posting again to avoid a duplicate.',
    };
  }
  return { subject, message };
}

// OURS (2026-12-22): "check before posting again" only helps when the owner
// knows which post. Notices are shown and emailed as HTML, so only plain
// characters of the owner's text go in.
export function nameThePost(message: string, content?: string | null) {
  const text = (content || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/[<>&"]/g, '')
    .replace(/\s+/g, ' ').trim();
  if (!text) return message;
  return `${sentence(message)} The post: “${text.length > 60 ? text.slice(0, 60).trimEnd() + '…' : text}”`;
}

// OURS (2026-12-25): the workflows say "published" for every post that went
// out, also one the owner asked to be saved on their website as a draft, or
// kept from visitors there.
const PUBLISHED = /^Your post has been published on /;
export function unpublishedNotice(subject: string, message: string, draft: boolean) {
  const saved = draft ? 'Your post has been saved as a draft on ' : 'Your post has been sent, but visitors can’t see it yet, on ';
  return { subject: subject.replace(PUBLISHED, saved), message: message.replace(PUBLISHED, saved) };
}

// OURS (2026-12-27): the bell shows only the message, and "Content flagged"
// alone doesn't say that the post isn't out, or where to look. What the owner
// can do depends on the reason, so the message itself says that.
export function nextStep(subject: string, message: string) {
  if (!/^Your post didn’t go out on /.test(subject)) return message;
  return `${message.endsWith('”') ? message : sentence(message)} ${sentence(subject.replace('Your post', 'It'))}${
    process.env.FRONTEND_URL && !message.split(' The post: “')[0].includes('in the calendar') ? ` See it in your calendar: ${process.env.FRONTEND_URL}/launches` : ''}`;
}

// The workflows don't pass the post, but their run is named after it.
export async function runNotice(db: PrismaClient, organizationId: string, subject: string, message: string, type: string) {
  const notice = deliveryNotice(subject, message, type);
  if (type === 'success' && !PUBLISHED.test(subject)) return notice;
  try {
    const { workflowId } = Context.current().info.workflowExecution;
    const id = workflowId.startsWith('post_') && await runRoot(db, organizationId, workflowId);
    const post = id && await db.post.findFirst({
      where: { organizationId, id }, select: { content: true, settings: true, integration: { select: { providerIdentifier: true } } },
    });
    if (type === 'success') {
      const site = post && blogSiteFor(post.integration.providerIdentifier);
      const chosen = site?.read(JSON.parse(post.settings || '{}'));
      return chosen && !chosen.live ? unpublishedNotice(subject, message, chosen.draft) : notice;
    }
    return post ? { ...notice, message: nextStep(notice.subject, nameThePost(notice.message, post.content)) } : notice;
  } catch {
    return notice;
  }
}
