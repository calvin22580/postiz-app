// OURS (2026-12-24): sendEmailSync tries three times in 1.4 seconds and then
// returns as if nothing had happened, so a short email outage lost "your post
// didn't go out" for good. The scheduler now keeps the email and tries again
// for a day, a little less often each time. That is only for an email that was
// certainly not taken: if any of the three tries was refused for good, or may
// have left it with the provider, the email isn't kept, as before.
import { ApplicationFailure, Context } from '@temporalio/activity';
import type { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { canSendAgain } from '@gitroom/nestjs-libraries/ours/email/mail.ready';

const DAY = 24 * 60 * 60 * 1000;
const LONGEST_WAIT = 15;

export async function deliverEmail(
  emails: Pick<EmailService, 'sendEmailSync'>, to: string, subject: string, html: string, replyTo?: string
) {
  const failures: unknown[] = [];
  const sent = await emails.sendEmailSync(to, subject, html, replyTo, false, (err) => { failures.push(err); });
  // no failure and not sent: there was no address or sender to try with
  if (sent || !failures.length) return sent;
  const { attempt, scheduledTimestampMs } = Context.current().info;
  if (!failures.every(canSendAgain) || Date.now() - scheduledTimestampMs > DAY) {
    console.error(`Gave up on an email after ${attempt} tries`);
    return;
  }
  throw ApplicationFailure.create({
    message: 'The email could not be sent yet', type: 'email_not_sent',
    nextRetryDelay: `${Math.min(attempt, LONGEST_WAIT)} minutes`,
  });
}
