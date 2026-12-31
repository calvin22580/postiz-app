import { Resend } from 'resend';
import { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';
import { COMPANY } from '@gitroom/nestjs-libraries/ours/email/email.layout'; // OURS (2026-12-27)

const resend = new Resend(process.env.RESEND_API_KEY || 're_132');

export class ResendProvider implements EmailInterface {
  name = 'resend';
  validateEnvKeys = ['RESEND_API_KEY'];
  async sendEmail(
    to: string,
    subject: string,
    html: string,
    emailFromName: string,
    emailFromAddress: string,
    replyTo?: string,
    headers?: Record<string, string>
  ) {
    const sends = await resend.emails.send({
      from: `${emailFromName} <${emailFromAddress}>`,
      to,
      subject,
      html,
      reply_to: replyTo || COMPANY.contactEmail, // OURS (2026-12-27): a reply reaches our support
      ...(headers && { headers }),
    });

    // The SDK returns API errors (like 429 rate limits) instead of throwing,
    // throw so sendEmailSync retries the send
    if (sends.error) {
      throw new Error(`${sends.error.name}: ${sends.error.message}`);
    }

    return sends;
  }
}
