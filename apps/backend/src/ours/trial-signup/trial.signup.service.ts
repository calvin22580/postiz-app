// OURS: the public trial sign-up. Step one emails a code to the address and
// stores nothing but its digest: no account, workspace or password. Step two
// spends the code and only then creates a new, activated local owner of a new
// organisation, through upstream's own nested create. Its ordinary free trial
// starts when the plan is first read. No invitations, payment, tracking,
// newsletter or session, and it never reads into, changes or joins an
// existing account.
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
import { TrialCompleteDto } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.dto';
import {
  TRIAL_CODE_MINUTES, TrialAttemptKind, TrialSignupRepository,
} from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';

const SEND_TIMEOUT = 10000;

// Dedicated service-level row in OursUsageCounter, outside real organisation
// UUIDs and real plan periods/metrics. Durable across restarts and deletions,
// never resets monthly.
export const TRIAL_CAP_COUNTER = {
  organizationId: 'ours:service:trial-signup',
  period: 'lifetime',
  metric: 'trialWorkspaces',
} as const;

// Prisma Int (PostgreSQL int4) upper bound, so used < cap and increment: 1
// stay within 32-bit signed Int range.
export const TRIAL_CAP_MAX = 2_147_483_647;

const CANONICAL_CAP = /^(0|[1-9]\d*)$/;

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

@Injectable()
export class TrialSignupService {
  constructor(
    private trials: TrialSignupRepository,
    private auth: AuthService,
    private users: UsersService,
    private organisations: OrganizationRepository,
    private mail: EmailService,
    private plans: PlanRepository
  ) {}

  private check(email: string): number | null {
    if (!publicTrialsOn()) throw new NotFoundException();
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
    const cap = trialWorkspaceCap();
    if (process.env.DISALLOW_PLUS && email.includes('+')) throw new BadRequestException();
    return cap;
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
  private async assertCapRoom(cap: number) {
    let used: number;
    try {
      const usage = await this.plans.getUsage(
        TRIAL_CAP_COUNTER.organizationId,
        TRIAL_CAP_COUNTER.period
      );
      used = usage[TRIAL_CAP_COUNTER.metric] ?? 0;
    } catch {
      throw new ServiceUnavailableException();
    }
    if (!Number.isSafeInteger(used) || used < 0) {
      throw new ServiceUnavailableException();
    }
    if (used >= cap) throw new ForbiddenException();
  }

  // Atomic durable reservation strictly after the code is verified and the
  // address is confirmed new, before createOrgAndUser. No automatic refunds:
  // a failed or timed-out create may still have committed on Postgres, so
  // giving a slot back could under-count real workspaces and breach the cap.
  private async reserveCapSlot(cap: number) {
    if (cap === 0) {
      await this.assertCapRoom(0);
      throw new ForbiddenException();
    }
    let reserved: boolean;
    try {
      reserved = await this.plans.claim(
        TRIAL_CAP_COUNTER.organizationId,
        TRIAL_CAP_COUNTER.period,
        TRIAL_CAP_COUNTER.metric,
        cap
      );
    } catch {
      throw new ServiceUnavailableException();
    }
    if (!reserved) throw new ForbiddenException();
  }

  // Step one, and every resend. One answer whether or not the address has
  // an account, so the form cannot be used to find out who has one. An
  // existing account is never emailed or changed. Codes already sent stay
  // usable. At capacity, every address gets the same 403 before any account
  // lookup or email.
  async request(email: string, source: string) {
    const cap = this.check(email);
    await this.count('code', source, email);
    if (cap !== null) await this.assertCapRoom(cap);
    if (await this.taken(email)) return { sent: true };
    const code = await this.trials.issue(email);
    if (!(await this.deliver(email, code))) throw new ServiceUnavailableException();
    return { sent: true };
  }

  // Step two. Spend the code first and never restore it: a failure after
  // this point needs a new code.
  async complete(body: TrialCompleteDto, ip: string, userAgent: string) {
    const { email, code, company, password } = body;
    const cap = this.check(email);
    if (!(await this.trials.consume(email, code))) throw new BadRequestException();

    // Only someone holding a code sent to this address learns that it has
    // an account (one created since the code was sent).
    if (await this.taken(email)) throw new ConflictException();
    if (cap !== null) await this.reserveCapSlot(cap);
    let created: Awaited<ReturnType<OrganizationRepository['createOrgAndUser']>>;
    try {
      // Upstream's nested create hashes the password and makes the owner of
      // the new organisation only. The address is already proved, so no
      // activation email is due: hasEmail false stores the account activated
      // in the same write. Nothing is enrolled, tracked or attributed.
      created = await this.organisations.createOrgAndUser(
        { email, company, password, provider: Provider.LOCAL, datafast_visitor_id: '' },
        false,
        ip,
        userAgent
      );
    } catch {
      // Another sign-up for the address won the unique constraint. Database
      // errors can include the address: never pass them on. Any reserved
      // cap slot is retained: an uncertain failure may still have committed.
      if (await this.taken(email)) throw new ConflictException();
      throw new ServiceUnavailableException();
    }
    if (created.users[0]?.user.activated !== true) throw new ServiceUnavailableException();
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
    try {
      if (await this.auth.canRegister(Provider.LOCAL)) throw new Error();
      return !!(await this.users.getUserByEmail(email));
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
