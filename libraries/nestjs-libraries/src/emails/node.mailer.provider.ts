import nodemailer from 'nodemailer';
import { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';
import { COMPANY } from '@gitroom/nestjs-libraries/ours/email/email.layout'; // OURS (2026-12-27)
import { emailPlainText } from '@gitroom/nestjs-libraries/ours/email/plain.text'; // OURS (2026-11-26)
import { mailTimeouts } from '@gitroom/nestjs-libraries/ours/email/mail.ready'; // OURS (2026-12-24)

const transporter = nodemailer.createTransport({
  ...mailTimeouts, // OURS (2026-12-24): a mail server that isn't there fails in seconds, not minutes
  host: process.env.EMAIL_HOST,
  port: +process.env.EMAIL_PORT!,
  secure: process.env.EMAIL_SECURE === 'true',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

export class NodeMailerProvider implements EmailInterface {
  name = 'nodemailer';
  verify = () => transporter.verify(); // OURS (2026-12-24)
  validateEnvKeys = [
    'EMAIL_HOST',
    'EMAIL_PORT',
    'EMAIL_SECURE',
    'EMAIL_USER',
    'EMAIL_PASS',
  ];
  async sendEmail(
    to: string,
    subject: string,
    html: string,
    emailFromName: string,
    emailFromAddress: string,
    replyTo?: string,
    headers?: Record<string, string>
  ) {
    const sends = await transporter.sendMail({
      from: `${emailFromName} <${emailFromAddress}>`, // sender address
      to: to, // list of receivers
      subject: subject, // Subject line
      text: emailPlainText(html), // OURS (2026-11-26): a real plain-text part, not the raw HTML
      html: html, // html body
      ...(headers && { headers }),
      replyTo: replyTo || COMPANY.contactEmail, // OURS (2026-12-27): a reply reaches our support
    });

    return sends;
  }
}
