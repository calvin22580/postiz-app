// OURS: the public trial sign-up. Step one emails a code to the address and
// stores nothing but its digest: no account, workspace or password. Step two
// spends the code and only then creates a new, activated local owner of a new
// organisation, through upstream's own nested create. Its ordinary free trial
// starts when the plan is first read.
// No invitations, payment, tracking, newsletter or session. Never change
// an existing account or join a team.
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException,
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
import { canSendAgain, EMAIL_UNAVAILABLE, mailReady } from '@gitroom/nestjs-libraries/ours/email/mail.ready';
import { localOwnerReady, publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { hostedStandardMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { TrialChannelRepository } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.repository';
import { AdResultsService } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.service';
import { timer as pause } from '@gitroom/helpers/utils/timer';
import { signupSource, signupSourceOn } from '@gitroom/helpers/ours/signup.source';
import { TrialCompleteDto } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.dto';
import {
  TRIAL_CAP_COUNTER, TRIAL_CODE_COUNTER, TRIAL_CODE_MINUTES, TrialAttemptKind, TrialSignupRepository,
} from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';

export { TRIAL_CAP_COUNTER, TRIAL_CODE_COUNTER };
const SEND_TIMEOUT = 10000;
// OURS (2026-12-24): the visitor has been told that a code is on its way, and it
// lasts ten minutes, so a short email outage is waited out.
const LATER_TRIES = [5_000, 20_000, 60_000];

// Prisma Int (PostgreSQL int4) upper bound, so used < cap and increment: 1
// stay within 32-bit signed Int range.
export const TRIAL_CAP_MAX = 2_147_483_647;

const CANONICAL_CAP = /^(0|[1-9]\d*)$/;

// OURS (2026-12-21): the fewest places a hosted opening may have. The release
// gate has the same minimum and asks for a larger number by name
// (check-controlled-trial.py, PLACES).
const HOSTED_PLACES = 6;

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

// OURS (2026-12-15): the hosted entrypoint always sets the guard. A missing
// allowance must never turn a hosted opening into uncapped self-hosting.
// Validate on both steps. Only issuance spends a unit.
function trialCodeCap(cap: number | null): number | null {
  const { OURS_HOSTED_TRIAL_GUARD: hosted, OURS_TRIAL_CODE_CAP: raw } = process.env;
  if (hosted !== undefined && hosted !== 'true') throw new ServiceUnavailableException();
  if (raw === undefined && hosted === undefined) return null;
  if (
    cap === null || cap < HOSTED_PLACES || typeof raw !== 'string' || !CANONICAL_CAP.test(raw) ||
    Number(raw) < 1 || Number(raw) > TRIAL_CAP_MAX
  ) throw new ServiceUnavailableException();
  return Number(raw);
}

@Injectable()
export class TrialSignupService {
  constructor(
    private trials: TrialSignupRepository,
    private auth: AuthService,
    private users: UsersService,
    private organisations: OrganizationRepository,
    private mail: EmailService,
    private plans: PlanRepository,
    private channels: TrialChannelRepository,
    private adResults: AdResultsService
  ) {}

  private check(email: string | undefined, completing: boolean) {
    if (!publicTrialsOn()) throw new NotFoundException();
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
    const cap = trialWorkspaceCap();
    if (process.env.DISALLOW_PLUS && email?.includes('+')) throw new BadRequestException();
    // Wave codes already sent remain valid if only the wave mail cap is removed.
    const codeCap = completing && cap !== null && cap >= HOSTED_PLACES ? null : trialCodeCap(cap);
    return { cap, codeCap };
  }

  // The settings are read again before each step that spends or creates.
  private admission(email: string, completing = false) {
    const initial = this.check(email, completing);
    const checkSettings = () => {
      const next = this.check(email, completing);
      if (initial.cap !== next.cap || initial.codeCap !== next.codeCap) throw new ServiceUnavailableException();
    };
    checkSettings();
    return { ...initial, checkSettings };
  }

  // Every request counts, whatever happens next.
  private async count(kind: TrialAttemptKind, source: string, email: string) {
    if (!(await this.trials.attempt(kind, source, email))) {
      // OURS (2026-12-28): the page says "tomorrow" for this one, not "a few minutes"
      if (kind === 'code' && (await this.trials.addressFull(kind, email))) {
        throw new HttpException({ statusCode: 429, message: 'Too many attempts. Please try again later.', limit: 'address' }, 429);
      }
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
    const admission = this.admission(normalizedEmail);
    const { cap, codeCap, checkSettings } = admission;
    // OURS (2026-12-24): before anything counts. The answer below can't say
    // later that the code was never sent, and is the same for every address.
    if (!(await mailReady(this.mail.emailService))) throw new ServiceUnavailableException(EMAIL_UNAVAILABLE);
    checkSettings();
    await this.count('code', source, normalizedEmail);
    checkSettings();
    if (cap !== null) {
      await this.assertCapRoom(cap, codeCap);
      checkSettings();
    }
    await this.assertRegistrationClosed();
    checkSettings();
    if (codeCap !== null) {
      // Acknowledge independently of address-specific work. Never replay.
      await this.reserveCapSlot(codeCap, TRIAL_CODE_COUNTER);
      checkSettings();
      // OURS (2026-12-24): an error can include the address, so only say that it failed.
      void this.issueIfNew(normalizedEmail, admission, LATER_TRIES)
        .catch(() => console.error('A sign-up code was asked for but could not be sent.'));
    } else {
      await this.issueIfNew(normalizedEmail, admission);
    }
    return { sent: true };
  }

  private async issueIfNew(
    email: string,
    { cap, codeCap, checkSettings }: ReturnType<TrialSignupService['admission']>,
    laterTries: number[] = []
  ) {
    const exists = await this.hasAccount(email);
    checkSettings();
    if (exists) return;
    if (codeCap !== null) {
      await this.assertCapRoom(cap, codeCap, true);
      checkSettings();
    }
    const code = await this.trials.issue(email);
    checkSettings();
    if (codeCap !== null) {
      await this.assertCapRoom(cap, codeCap, true);
      checkSettings();
    }
    if (!(await this.deliver(email, code, laterTries))) throw new ServiceUnavailableException();
  }

  // Step two. Spend the code first and never restore it.
  async complete(body: TrialCompleteDto, ip: string, userAgent: string) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const { code, company, password } = body;
    const { cap, checkSettings } = this.admission(email, true);
    if (!(await this.trials.consume(email, code))) throw new BadRequestException();
    checkSettings();
    await this.assertRegistrationClosed();
    checkSettings();
    const exists = await this.hasAccount(email);
    checkSettings();
    if (exists) throw new ConflictException();
    if (cap !== null) {
      await this.reserveCapSlot(cap, TRIAL_CAP_COUNTER);
      checkSettings();
    }
    let created: Awaited<ReturnType<OrganizationRepository['createOrgAndUser']>>;
    try {
      // Upstream's nested create hashes the password and makes the owner of
      // the new organisation only. The address is already proved, so no
      // activation email is due: hasEmail false stores the account activated
      // in the same write.
      created = await this.channels.createWorkspace(tx => this.organisations.createOrgAndUser(
        { email, company, password, provider: Provider.LOCAL, datafast_visitor_id: '' },
        false,
        ip,
        userAgent,
        tx
      ), checkSettings, hostedStandardMode(), signupSourceOn() ? signupSource(body.from) : undefined);
    } catch {
      // Another sign-up for the address won the unique constraint. Database
      // errors can include the address: never pass them on. Any reserved
      // cap slot is retained: an uncertain failure may still have committed.
      if (await this.taken(email)) throw new ConflictException();
      throw new ServiceUnavailableException();
    }
    if (created.users[0]?.user.activated !== true) throw new ServiceUnavailableException();
    await this.trials.rememberTrialProfile(created.users[0].user.id);
    // OURS (2026-12-28): an advert brought them, and they said yes to it. Never throws.
    await this.adResults.signedUp(created.id, body.adClick);
    // No session: the page signs in through /auth/login.
    return { created: true };
  }

  // Upstream's password reset and activation resend, while sign-up is on:
  // the same readiness check as step one, before anything counts. An address
  // upstream's validation would refuse is left to it.
  assertRecoveryReady(email: unknown) {
    if (typeof email !== 'string' || !isEmail(email)) return;
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
  }

  // Not sendEmailSync: it holds the visitor up for its own tries and logs the
  // provider's error. The same provider, sender and frame, a time limit on
  // each attempt, nothing logged, and no link to follow.
  private async deliver(email: string, code: string, [wait, ...later]: number[] = []): Promise<boolean> {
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
    } catch (err) {
      // Provider errors can include the address.
      // A slow one may still arrive: never a second email for one code.
      if (wait === undefined || !canSendAgain(err)) return false;
    } finally {
      clearTimeout(timer);
    }
    await pause(wait);
    // An earlier code may have been used meanwhile: an account gets no code.
    if (await this.hasAccount(email)) return true;
    return this.deliver(email, code, later);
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
