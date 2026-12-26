import { Injectable } from '@nestjs/common';
import { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';
import { ResendProvider } from '@gitroom/nestjs-libraries/emails/resend.provider';
import { EmptyProvider } from '@gitroom/nestjs-libraries/emails/empty.provider';
import { NodeMailerProvider } from '@gitroom/nestjs-libraries/emails/node.mailer.provider';
import { SesProvider } from '@gitroom/nestjs-libraries/emails/ses.provider';
import { TemporalService } from 'nestjs-temporal-core';
import { timer } from '@gitroom/helpers/utils/timer';
import { randomUUID } from 'crypto';
import { rebrandText } from '@gitroom/nestjs-libraries/ours/brand/brand'; // OURS (2026-11-15)
import { oursEmailLayout } from '@gitroom/nestjs-libraries/ours/email/email.layout'; // OURS (2026-11-20)

@Injectable()
export class EmailService {
  emailService: EmailInterface;
  constructor(private _temporalService: TemporalService) {
    this.emailService = this.selectProvider(process.env.EMAIL_PROVIDER!);
    console.log('Email service provider:', this.emailService.name);
    for (const key of this.emailService.validateEnvKeys) {
      if (!process.env[key]) {
        console.error(`Missing environment variable: ${key}`);
      }
    }
  }

  hasProvider() {
    return !(this.emailService instanceof EmptyProvider);
  }

  selectProvider(provider: string) {
    switch (provider) {
      case 'resend':
        return new ResendProvider();
      case 'nodemailer':
        return new NodeMailerProvider();
      case 'ses':
        return new SesProvider();
      default:
        return new EmptyProvider();
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    addTo: 'top' | 'bottom',
    replyTo?: string
  ) {
    if (!to || !subject) {
      return;
    }

    return this._temporalService.client
      .getRawClient()
      ?.workflow.start('sendSingleEmailWorkflow', {
        taskQueue: 'main',
        workflowId: `send_email_${randomUUID()}`,
        args: [{ to, subject, html, replyTo, addTo }],
      });
  }

  async sendEmailSync(
    to: string,
    subject: string,
    html: string,
    replyTo?: string,
    privateDelivery = false, // OURS (2026-12-12): provider responses and errors can contain the recipient
    onFailure?: (err: unknown) => void // OURS (2026-12-26): why a try failed, each time, for a caller that tries again later
  ) {
    [subject, html] = [rebrandText(subject), rebrandText(html)]; // OURS (2026-11-15): our brand name in every email
    if (to.indexOf('@') === -1) {
      return;
    }

    if (!process.env.EMAIL_FROM_ADDRESS || !process.env.EMAIL_FROM_NAME) {
      console.log(
        'Email sender information not found in environment variables'
      );
      return;
    }

    const settingsUrl = `${process.env.FRONTEND_URL}/settings`;
    // Mail clients show an unsubscribe link next to the sender, it opens the
    // settings where the email notifications can be turned off
    const headers = process.env.FRONTEND_URL
      ? { 'List-Unsubscribe': `<${settingsUrl}>` }
      : undefined;

    // OURS (2026-11-20): Story Mode email frame (ours/email/email.layout.ts); upstream's frame below if it returns null
    const modifiedHtml = oursEmailLayout({ subject, html, settingsUrl }) ?? `
    <div style="
        background: linear-gradient(to bottom right, #e6f2ff, #f0e6ff);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 2rem;
    ">
        <div style="
            background-color: rgba(255, 255, 255, 0.9);
            backdrop-filter: blur(4px);
            border-radius: 0.5rem;
            box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
            max-width: 48rem;
            width: 100%;
            padding: 2rem;
        ">
            <h1 style="
                font-size: 1.875rem;
                font-weight: bold;
                margin-bottom: 1.5rem;
                text-align: left;
                color: #1f2937;
            ">${subject}</h1>
            
            <div style="
                margin-bottom: 2rem;
                color: #374151;
            ">
                ${html}
            </div>
            
            <div style="
                display: flex;
                align-items: center;
                border-top: 1px solid #e5e7eb;
                padding-top: 1.5rem;
            ">
                <div>
                    <h2 style="
                        font-size: 1.25rem;
                        font-weight: 600;
                        color: #1f2937;
                        margin: 0;
                    ">${process.env.EMAIL_FROM_NAME}</h2>
                    <div style="font-size: 12px">
                      You can change your notification preferences in your <a href="${settingsUrl}">account settings.</a>
                     </div>
                </div>
            </div>
        </div>
    </div>
    `;

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const sends = await this.emailService.sendEmail(
          to,
          subject,
          modifiedHtml,
          process.env.EMAIL_FROM_NAME,
          process.env.EMAIL_FROM_ADDRESS,
          replyTo,
          headers
        );
        if (!privateDelivery) console.log(sends); // OURS (2026-12-12): keep private recipients out of logs
        return true; // OURS (2026-12-23): accepted, so a caller can tell it from a failure
      } catch (err) {
        lastErr = err;
        onFailure?.(err); // OURS (2026-12-26)
        if (!privateDelivery) console.log(`Email attempt ${attempt + 1}/3 failed:`, err); // OURS (2026-12-12): provider errors can contain addresses
        if (attempt < 2) {
          await timer(700);
        }
      }
    }
    // OURS (2026-12-12): report the failure without naming the recipient.
    if (privateDelivery) {
      console.warn('Private email delivery failed after 3 attempts.');
      return;
    }
    console.log(`Email to ${to} failed after 3 attempts:`, lastErr);
  }
}
