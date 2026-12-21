// OURS: upstream's password reset and activation resend, counted against
// attempt limits of their own (apart from the verification codes and from
// each other), whether or not the public trial sign-up is on.
// TrialRecoveryInterceptor calls it before upstream's handler runs.
import { Injectable } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { isEmail } from 'class-validator';
import { TrialAttemptKind, TrialSignupRepository } from './trial.signup.repository';

@Injectable()
export class RecoveryLimitService {
  constructor(private _attempts: TrialSignupRepository) {}

  // One attempt; 429 when a limit is full, 503 without Redis.
  async count(kind: Exclude<TrialAttemptKind, 'code'>, email: unknown, source: string) {
    // Upstream's validation checks the address exactly as sent, untrimmed,
    // and refuses anything else before sending: nothing to count.
    if (typeof email !== 'string' || !isEmail(email)) return;
    // Upstream finds the account whatever the letter case.
    if (!(await this._attempts.attempt(kind, source, email.toLowerCase()))) {
      throw new ThrottlerException('Too many attempts. Please try again later.');
    }
  }
}
