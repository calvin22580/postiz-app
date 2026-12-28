import { Context } from '@temporalio/activity';
import type { PrismaClient } from '@prisma/client';
import { runRoot } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { platformName, sentence } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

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
  return { subject: namePlatform(subject), message: namePlatform(message) };
}

// OURS (2026-12-27): a post started on an upstream workflow finishes there, and
// a repeating one starts itself on it again. They write 'linkedin-page' or
// 'Linkedin-page' after these words. Ours already name the platform.
const BEFORE_NAME = /^(We couldn't post to|We couldn't confirm your post on|Your post was sent to|Error posting(?: comments)? on|An error occurred while posting(?: comments)? on|Your post has been published on|A note about your post on) ([\w-]+)/;
const namePlatform = (text: string) =>
  text.replace(BEFORE_NAME, (_, before, name) => `${before} ${platformName(name.toLowerCase())}`);

// OURS (2026-12-22): "check before posting again" only helps when the owner
// knows which post. Notices are shown and emailed as HTML, so only plain
// characters of the owner's text go in.
export function nameThePost(message: string, content?: string | null) {
  const text = (content || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/[<>&"]/g, '')
    .replace(/\s+/g, ' ').trim();
  if (!text) return message;
  return `${sentence(message)} The post: “${text.length > 60 ? text.slice(0, 60).trimEnd() + '…' : text}”`;
}

// The workflows don't pass the post, but their run is named after it.
export async function runNotice(db: PrismaClient, organizationId: string, subject: string, message: string, type: string) {
  const notice = deliveryNotice(subject, message, type);
  if (type === 'success') return notice;
  try {
    const { workflowId } = Context.current().info.workflowExecution;
    const id = workflowId.startsWith('post_') && await runRoot(db, organizationId, workflowId);
    const post = id && await db.post.findFirst({ where: { organizationId, id }, select: { content: true } });
    return post ? { ...notice, message: nameThePost(notice.message, post.content) } : notice;
  } catch {
    return notice;
  }
}
