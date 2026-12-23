import { Context } from '@temporalio/activity';
import type { PrismaClient } from '@prisma/client';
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

// OURS (2026-12-23): a channel can word its own notice for a post that went
// out (QA R21-004: a Sandbox test is recorded, never published). The frozen
// workflows word it "Your post has been published on …" for every channel.
export type SentNotice = { sentNotice(releaseURL: string): { subject: string; message: string } };
const hasSentNotice = (provider: unknown): provider is SentNotice =>
  typeof (provider as Partial<SentNotice> | undefined)?.sentNotice === 'function';

async function channelSentNotice(
  db: PrismaClient, organizationId: string, id: string, provider: (identifier: string) => unknown
) {
  const post = await db.post.findFirst({
    where: { organizationId, id },
    select: { releaseURL: true, integration: { select: { providerIdentifier: true } } },
  });
  const channel = post?.integration && provider(post.integration.providerIdentifier);
  return hasSentNotice(channel) ? channel.sentNotice(post?.releaseURL || '') : undefined;
}

// The workflows don't pass the post, but their run is named after it.
export async function runNotice(
  db: PrismaClient, organizationId: string, subject: string, message: string, type: string,
  provider?: (identifier: string) => unknown
) {
  const notice = deliveryNotice(subject, message, type);
  const sent = type === 'success' && subject.startsWith('Your post has been published on ');
  if (type === 'success' && (!sent || !provider)) return notice;
  try {
    const { workflowId } = Context.current().info.workflowExecution;
    const id = workflowId.startsWith('post_') && await runRoot(db, organizationId, workflowId);
    if (sent) return (id && provider && await channelSentNotice(db, organizationId, id, provider)) || notice;
    const post = id && await db.post.findFirst({ where: { organizationId, id }, select: { content: true } });
    return post ? { ...notice, message: nameThePost(notice.message, post.content) } : notice;
  } catch {
    return notice;
  }
}
