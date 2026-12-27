// OURS (2026-12-27): every email says a reply reaches us, so each provider must
// send it with our support address, unless the caller gives another.
import { expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => ({ node: vi.fn(async (_: any) => ({})), ses: vi.fn(async (_: any) => ({})), resend: vi.fn(async (_: any) => ({})) }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: sent.node }) } }));
vi.mock('@aws-sdk/client-sesv2', () => ({
  SESv2Client: class { send = sent.ses; },
  SendEmailCommand: class { constructor(public input: any) {} },
}));
vi.mock('resend', () => ({ Resend: class { emails = { send: sent.resend }; } }));

import { NodeMailerProvider } from '@gitroom/nestjs-libraries/emails/node.mailer.provider';
import { ResendProvider } from '@gitroom/nestjs-libraries/emails/resend.provider';
import { SesProvider } from '@gitroom/nestjs-libraries/emails/ses.provider';
import { COMPANY, oursEmailLayout } from './email.layout';

it('sends every email so that a reply reaches our support', async () => {
  for (const [given, expected] of [[undefined, COMPANY.contactEmail], ['agency@example.test', 'agency@example.test']] as const) {
    for (const provider of [new NodeMailerProvider(), new SesProvider(), new ResendProvider()]) {
      await provider.sendEmail('jo@bakery.test', 'Hello', '<p>Hi</p>', 'Kanosena', 'no-reply@example.test', given);
    }
    expect(sent.node.mock.lastCall![0].replyTo).toBe(expected);
    expect(sent.ses.mock.lastCall![0].input.ReplyToAddresses).toEqual([expected]);
    expect(sent.resend.mock.lastCall![0].reply_to).toBe(expected);
  }
});

it('says so at the foot of the email', () => {
  const html = oursEmailLayout({ subject: 'Hello', html: '<p>Hi</p>', settingsUrl: 'https://app.example/settings', footer: 'Its own line' }, {} as NodeJS.ProcessEnv)!;
  expect(html).toContain('Reply to this email');
  expect(html).toContain(`mailto:${COMPANY.contactEmail}`);
});
