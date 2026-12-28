export interface EmailInterface {
  name: string;
  validateEnvKeys: string[];
  verify?(): Promise<unknown>; // OURS (2026-12-24): reaches the provider without sending (ours/email/mail.ready.ts)
  sendEmail(
    to: string,
    subject: string,
    html: string,
    emailFromName: string,
    emailFromAddress: string,
    replyTo?: string,
    headers?: Record<string, string>
  ): Promise<any>;
}
