// OURS: the public trial sign-up. Step one emails a code to the address and
// stores nothing but its digest: no account, workspace or password. Step two
// spends the code and only then creates a new, activated local owner of a new
// organisation, through upstream's own nested create. Its ordinary free trial
// starts when the plan is first read. The local pilot starts at creation.
// No invitations, payment, tracking, newsletter or session. Never change
// an existing account or join a team.
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Provider } from '@prisma/client';
import { isEmail } from 'class-validator';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { oursEmailLayout } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { localOwnerReady, publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { hostedStandardMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { TrialChannelRepository } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.repository';
import { TrialCompleteDto } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.dto';
import {
  TRIAL_CODE_MINUTES, TrialAttemptKind, TrialSignupRepository,
} from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';

import {
  Envelope, Opening, Stage, TRIAL_CAP_COUNTER, TRIAL_CODE_COUNTER,
} from '@gitroom/nestjs-libraries/ours/trial-signup/hosted.admission';

export { TRIAL_CAP_COUNTER, TRIAL_CODE_COUNTER };
const SEND_TIMEOUT = 10000;

// Prisma Int (PostgreSQL int4) upper bound, so used < cap and increment: 1
// stay within 32-bit signed Int range.
export const TRIAL_CAP_MAX = 2_147_483_647;

const CANONICAL_CAP = /^(0|[1-9]\d*)$/;

const STRICT_UTC_ISO =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/;

const LOWERCASE_SHA256_HEX = /^[0-9a-f]{64}$/;

export type TrialTestRestriction = {
  untilMs: number;
  emailDigest: Buffer;
};

// Strict UTC ISO-8601 timestamp (e.g. 2030-05-21T11:15:00Z, or .000Z).
// Rejects offsets, lowercase t/z, whitespace and calendar rollovers.
export function parseStrictUtcIso(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = STRICT_UTC_ISO.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const millisecond = match[7] ? Number(match[7]) : 0;
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour > 23 || minute > 59 || second > 59
  ) {
    return null;
  }
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second ||
    date.getUTCMilliseconds() !== millisecond
  ) {
    return null;
  }
  return ms;
}

// Absent: no cap (null, never reads or writes the durable counter).
// Explicitly configured: only a canonical base-10 non-negative integer within
// Prisma Int range; 0 pauses new sign-ups. Anything else fails closed 503.
export function trialWorkspaceCap(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = env.OURS_PUBLIC_TRIAL_CAP;
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || !CANONICAL_CAP.test(raw)) {
    throw new ServiceUnavailableException();
  }
  const limit = Number(raw);
  if (!Number.isSafeInteger(limit) || limit > TRIAL_CAP_MAX) {
    throw new ServiceUnavailableException();
  }
  return limit;
}

// OURS (2026-12-17): reserve cap 2 exclusively for a reviewed scheduler pilot.
// It cannot fall back to public admission if both private settings disappear.
// Anything missing, empty, malformed or out of range fails closed with 503.
export function trialTestRestriction(
  cap: number | null,
  env: NodeJS.ProcessEnv = process.env
): TrialTestRestriction | null {
  const untilRaw = env.OURS_TRIAL_TEST_UNTIL;
  const digestRaw = env.OURS_TRIAL_TEST_EMAIL_SHA256;
  if (cap === 2) {
    if (env.OURS_TRIAL_PILOT_APPROVED !== 'true' || env.OURS_HOSTED_TRIAL_GUARD !== 'true' ||
        env.OURS_OWNER_INVITE === 'true' || env.OURS_STRIPE_ALLOW_LIVE === 'true' ||
        env.OURS_SCHEDULER_TEST_ONLY === 'true') throw new ServiceUnavailableException();
  } else {
    if (env.OURS_TRIAL_PILOT_APPROVED !== undefined) throw new ServiceUnavailableException();
    if (untilRaw === undefined && digestRaw === undefined) return null;
  }

  const untilMs = parseStrictUtcIso(untilRaw);
  if (
    untilMs === null ||
    typeof digestRaw !== 'string' ||
    !LOWERCASE_SHA256_HEX.test(digestRaw) ||
    (cap !== 0 && cap !== 1 && cap !== 2)
  ) {
    throw new ServiceUnavailableException();
  }
  return { untilMs, emailDigest: Buffer.from(digestRaw, 'hex') };
}

// OURS (2026-12-15): the hosted entrypoint always sets the guard. A missing
// allowance must never turn a hosted opening into uncapped self-hosting.
// Validate on both steps. Only issuance spends a unit.
function trialCodeCap(cap: number | null): number | null {
  const { OURS_HOSTED_TRIAL_GUARD: hosted, OURS_TRIAL_CODE_CAP: raw } = process.env;
  if (hosted !== undefined && hosted !== 'true') throw new ServiceUnavailableException();
  if (raw === undefined && (
    hosted === undefined || (cap === 1 && process.env.OURS_TRIAL_TEST_UNTIL !== undefined)
  )) return null;
  if (
    (cap !== 6 && cap !== 2) || typeof raw !== 'string' || !CANONICAL_CAP.test(raw) ||
    Number(raw) < 1 || Number(raw) > TRIAL_CAP_MAX
  ) throw new ServiceUnavailableException();
  return Number(raw);
}

const matchesTrialTestEmail = (email: string, expectedDigest: Buffer) => {
  const actualDigest = createHash('sha256')
    .update(email.trim().toLowerCase(), 'utf8')
    .digest();
  return (
    actualDigest.length === expectedDigest.length &&
    timingSafeEqual(actualDigest, expectedDigest)
  );
};

@Injectable()
export class TrialSignupService {
  constructor(
    private trials: TrialSignupRepository,
    private auth: AuthService,
    private users: UsersService,
    private organisations: OrganizationRepository,
    private mail: EmailService,
    private plans: PlanRepository,
    private channels: TrialChannelRepository
  ) {}

  private check(email: string | undefined, completing: boolean) {
    if (!publicTrialsOn()) throw new NotFoundException();
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
    const cap = trialWorkspaceCap();
    if (process.env.OURS_ADMISSION_FIXTURE !== undefined && cap !== 2) throw new ServiceUnavailableException();
    const restriction = trialTestRestriction(cap);
    if (restriction) {
      if (
        cap === 0 ||
        (cap !== 2 && Date.now() >= restriction.untilMs) ||
        (email !== undefined && !matchesTrialTestEmail(email, restriction.emailDigest)) ||
        (cap === 2 && email !== undefined && !email.endsWith('@example.invalid'))
      ) {
        throw new ForbiddenException();
      }
    }
    if (process.env.DISALLOW_PLUS && email?.includes('+')) throw new BadRequestException();
    // Wave codes already sent remain valid if only the wave mail cap is removed.
    const codeCap = completing && cap === 6 ? null : trialCodeCap(cap);
    const envelope: Envelope | undefined = cap === 2 ? {
      deadline: new Date(restriction!.untilMs), emailDigest: restriction!.emailDigest.toString('hex'), codeCap: codeCap!,
    } : undefined;
    return { cap, codeCap, envelope };
  }

  // Only the boolean crosses the API boundary. A failed lookup hides the form.
  async available() {
    try {
      const { envelope } = this.check(undefined, false);
      if (!envelope) return false;
      await this.channels.hostedAdmission().current(envelope);
      return true;
    } catch {
      return false;
    }
  }

  private async guarded<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new ServiceUnavailableException();
    }
  }

  private async admission(email: string, completing = false) {
    const initial = this.check(email, completing);
    const { envelope } = initial;
    const gate = envelope && this.channels.hostedAdmission();
    const opening: Opening | undefined = envelope && await this.guarded(() =>
      gate.current(envelope, completing ? 'sent' : 'unused'));
    const scope = opening && `pilot:${+opening.deadline}:${opening.codeCap}:${opening.openingId}`;
    const checkSettings = () => {
      const next = this.check(email, completing);
      if (initial.cap !== next.cap || initial.codeCap !== next.codeCap ||
          (opening && (+opening.deadline !== +next.envelope.deadline ||
            opening.emailDigest !== next.envelope.emailDigest))) throw new ServiceUnavailableException();
      if (opening && Date.now() >= +opening.deadline) throw new ForbiddenException();
    };
    const recheck = async (stage: Stage) => {
      if (opening) await this.guarded(() => gate.current(opening, stage, opening.openingId));
      checkSettings();
    };
    checkSettings();
    return { ...initial, opening, gate, scope, checkSettings, recheck };
  }

  // Every request counts, whatever happens next.
  private async count(kind: TrialAttemptKind, source: string, email: string) {
    if (!(await this.trials.attempt(kind, source, email))) {
      throw new ThrottlerException('Too many attempts. Please try again later.');
    }
  }

  // Read-only check so step one sends no extra verification email to any
  // address once the durable cap is reached. Identical 403 without personal
  // data for new and existing addresses alike.
  private async assertCapRoom(cap: number, codeCap: number | null = null, reserved = false) {
    let usage: Record<string, number>;
    try {
      usage = await this.plans.getUsage(
        TRIAL_CAP_COUNTER.organizationId,
        TRIAL_CAP_COUNTER.period
      );
    } catch {
      throw new ServiceUnavailableException();
    }
    if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
      throw new ServiceUnavailableException();
    }
    const check = (metric: string, limit: number) => {
      const used = metric in usage ? usage[metric] : 0;
      if (!Number.isSafeInteger(used) || used < 0) throw new ServiceUnavailableException();
      if (used >= limit) throw new ForbiddenException();
    };
    check(TRIAL_CAP_COUNTER.metric, cap);
    if (!reserved && codeCap !== null) check(TRIAL_CODE_COUNTER.metric, codeCap);
  }

  // Never refund either reservation, even if a commit or dispatch is uncertain.
  private async reserveCapSlot(
    cap: number, counter: typeof TRIAL_CAP_COUNTER | typeof TRIAL_CODE_COUNTER
  ) {
    if (cap === 0) {
      await this.assertCapRoom(0);
      throw new ForbiddenException();
    }
    let reserved: boolean;
    try {
      reserved = await this.plans.claim(
        counter.organizationId,
        counter.period,
        counter.metric,
        cap
      );
    } catch {
      throw new ServiceUnavailableException();
    }
    if (reserved === false) throw new ForbiddenException();
    if (reserved !== true) throw new ServiceUnavailableException();
  }

  // Step one, and every resend. One answer whether or not the address has
  // an account, so the form cannot be used to find out who has one. An
  // existing account is never emailed or changed. Codes already sent stay
  // usable. At capacity, every address gets the same 403 before any account
  // lookup or email.
  async request(email: string, source: string) {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const admission = await this.admission(normalizedEmail);
    const { cap, codeCap, opening, gate, checkSettings, recheck } = admission;
    await this.count('code', source, normalizedEmail);
    await recheck('unused');
    if (cap !== null && !opening) {
      await this.assertCapRoom(cap, codeCap);
      checkSettings();
    }
    await this.assertRegistrationClosed();
    await recheck('unused');
    if (codeCap !== null) {
      // Acknowledge independently of address-specific work. Never replay.
      if (opening) await this.guarded(() => gate.transition(opening, 'unused', checkSettings));
      else await this.reserveCapSlot(codeCap, TRIAL_CODE_COUNTER);
      await recheck('reserved');
      void this.issueIfNew(normalizedEmail, admission).catch(() => {});
    } else {
      await this.issueIfNew(normalizedEmail, admission);
    }
    return { sent: true };
  }

  private async issueIfNew(
    email: string,
    { cap, codeCap, scope, opening, gate, checkSettings, recheck }: Awaited<ReturnType<TrialSignupService['admission']>>
  ) {
    let sending = false;
    try {
      const exists = await this.hasAccount(email);
      await recheck('reserved');
      if (exists) return;
      if (codeCap !== null && !opening) {
        await this.assertCapRoom(cap, codeCap, true);
        checkSettings();
      }
      const code = await this.trials.issue(email, scope);
      await recheck('reserved');
      if (opening) {
        await gate.transition(opening, 'reserved', checkSettings);
        await recheck('sending');
        sending = true;
      } else if (codeCap !== null) {
        await this.assertCapRoom(cap, codeCap, true);
        checkSettings();
      }
      const delivered = await this.deliver(email, code);
      if (opening) await gate.finishMail(opening.openingId, delivered ? 'sent' : 'uncertain');
      if (!delivered) throw new ServiceUnavailableException();
    } finally {
      if (opening && !sending) await gate.finishMail(opening.openingId, 'skipped');
    }
  }

  // Step two. Spend the code first and never restore it.
  async complete(body: TrialCompleteDto, ip: string, userAgent: string) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const { code, company, password } = body;
    const { cap, scope, opening, gate, checkSettings, recheck } = await this.admission(email, true);
    if (!(await this.trials.consume(email, code, scope))) throw new BadRequestException();
    await recheck('sent');
    await this.assertRegistrationClosed();
    await recheck('sent');
    const exists = await this.hasAccount(email);
    await recheck('sent');
    if (exists) throw new ConflictException();
    if (cap !== null) {
      if (opening) await this.guarded(() => gate.transition(opening, 'sent', checkSettings));
      else await this.reserveCapSlot(cap, TRIAL_CAP_COUNTER);
      await recheck('creating');
    }
    let created: Awaited<ReturnType<OrganizationRepository['createOrgAndUser']>>;
    try {
      // Upstream's nested create hashes the password and makes the owner of
      // the new organisation only. The address is already proved, so no
      // activation email is due: hasEmail false stores the account activated
      // in the same write. Only the private fixture enrols the trial.
      created = await this.channels.createWorkspace(tx => this.organisations.createOrgAndUser(
        { email, company, password, provider: Provider.LOCAL, datafast_visitor_id: '' },
        false,
        ip,
        userAgent,
        tx
      ), opening, checkSettings, hostedStandardMode());
    } catch {
      // Another sign-up for the address won the unique constraint. Database
      // errors can include the address: never pass them on. Any reserved
      // cap slot is retained: an uncertain failure may still have committed.
      if (await this.taken(email)) throw new ConflictException();
      throw new ServiceUnavailableException();
    }
    if (created.users[0]?.user.activated !== true) throw new ServiceUnavailableException();
    await this.trials.rememberTrialProfile(created.users[0].user.id);
    // No session: the page signs in through /auth/login.
    return { created: true };
  }

  // Upstream's password reset and activation resend, while sign-up is on:
  // the same readiness check and limits as step one, on counters of their
  // own. TrialRecoveryInterceptor then lets upstream's handler run and gives
  // one answer for every account state.
  async limitUpstream(kind: Exclude<TrialAttemptKind, 'code'>, email: unknown, source: string) {
    // Upstream's validation checks the address exactly as sent, untrimmed,
    // and refuses anything else before sending: nothing to count.
    if (typeof email !== 'string' || !isEmail(email)) return;
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
    // Upstream finds the account whatever the letter case.
    await this.count(kind, source, email.toLowerCase());
  }

  // Not sendEmailSync: it retries for seconds and cannot tell its caller
  // that delivery failed. The same provider, sender and frame, one attempt
  // with a time limit, nothing logged, and no link to follow.
  private async deliver(email: string, code: string) {
    const env = process.env;
    const subject = `Your ${brandName()} verification code`;
    const html =
      '<p>Your verification code is:</p>' +
      `<p style="font-size:28px;font-weight:700;letter-spacing:4px;margin:12px 0;">${code}</p>` +
      `<p>It expires in ${TRIAL_CODE_MINUTES} minutes. Do not share it with anyone.</p>` +
      '<p>If you did not ask for this code, you can ignore this email.</p>';
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.mail.emailService.sendEmail(
          email,
          subject,
          oursEmailLayout({ subject, html, settingsUrl: `${env.FRONTEND_URL}/settings` }) ?? html,
          env.EMAIL_FROM_NAME!,
          env.EMAIL_FROM_ADDRESS!
        ),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, SEND_TIMEOUT); }),
      ]);
      return true;
    } catch {
      // Provider errors can include the address.
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // Only once the first workspace exists and upstream registration is
  // closed. Database errors can include the address.
  private async taken(email: string) {
    await this.assertRegistrationClosed();
    return this.hasAccount(email);
  }

  private async assertRegistrationClosed() {
    try {
      if (await this.auth.canRegister(Provider.LOCAL)) throw new Error();
    } catch {
      throw new ServiceUnavailableException();
    }
  }

  private async hasAccount(email: string) {
    try {
      return !!(await this.users.getUserByEmail(email));
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
