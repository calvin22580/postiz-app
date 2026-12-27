// OURS (2026-12-27): two-step login (two.step.ts).
//
// Upstream signs every session in one place, AuthService.jwt(). One marked
// line there passes the new session through hold(): someone with two-step
// login on doesn't get it, they get a ticket for it, and signIn() swaps the
// ticket and a code for the session. So no way of signing in can go round it.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { OursTwoStep } from '@prisma/client';
import { Prisma, Provider } from '@prisma/client';
import { Secret, TOTP } from 'otpauth';
import { toDataURL } from 'qrcode';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { LoginLimitService } from '@gitroom/nestjs-libraries/ours/sign-in/login.limit.service';
import { LOGIN_UNAVAILABLE } from '@gitroom/nestjs-libraries/ours/sign-in/unavailable';
import { DAY_MS, LOST_OPEN_DAYS, LOST_WAIT_DAYS, RECOVERY_CODES, twoStepOn } from './two.step';
import { lostPhoneEmail, recoveryCodeEmail, turnedOffEmail, turnedOnEmail } from './two.step.emails';
import { TwoStepNeeded } from './two.step.needed';
import { twoStepDigest, TwoStepRepository } from './two.step.repository';

const PERIOD = 30;
// without I, L, O and U, which are read as something else
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const WRONG_CODE = 'That code isn’t right. It changes every 30 seconds, so try the newest one.';
const WRONG_RECOVERY = 'That recovery code isn’t right, or it’s been used before.';
const TOO_MANY = 'Too many tries. Please try again later.';
const TOO_MANY_CODES = 'Too many codes. Use a recovery code, or try again later.';
const CANT_CHECK = 'We can’t check codes from your app at the moment. Please use a recovery code.';
const START_AGAIN = 'That took too long, or too many codes were wrong. Please sign in again.';
const NOT_ON = 'Two-step login isn’t on.';

type Account = NonNullable<Awaited<ReturnType<TwoStepRepository['account']>>>;

// Spaces, dashes and capitals don't matter, nor do the letters that aren't used.
const typed = (code: string) =>
  code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

const newRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODES }, () =>
    Array.from(randomBytes(10), (byte) => LETTERS[byte % 32]).join('').replace(/^.{5}/, '$&-'));

const recoveryDigest = (code: string) => twoStepDigest('recovery', typed(code));

@Injectable()
export class TwoStepService {
  private _logger = new Logger('TwoStep');

  constructor(
    private _repository: TwoStepRepository,
    private _encryption: EncryptionService,
    private _limits: LoginLimitService,
    private _mail: EmailService
  ) {}

  // Setting it up needs the key that keeps its secret unreadable.
  private available() {
    return twoStepOn() && this._encryption.canEncrypt();
  }

  // The session as it is, or TwoStepNeeded.
  async hold(userId: string, session: string): Promise<string> {
    if (!twoStepOn()) return session;
    const row = await this._repository.find(userId);
    if (!row) return session;
    const offAt = this.offAt(row, await this._repository.account(userId));
    if (offAt && +offAt <= Date.now()) {
      if (!(await this._repository.turnOff(userId, offAt))) return this.hold(userId, session); // changed a moment ago
      await this.tell(userId, turnedOffEmail());
      return session;
    }
    // the session waits in Redis encrypted, or not at all
    if (!this._encryption.canEncrypt()) throw new HttpException(LOGIN_UNAVAILABLE, 503);
    const ticket = randomBytes(32).toString('base64url');
    try {
      await this._repository.saveTicket(ticket, await this._encryption.encrypt(JSON.stringify({ userId, session })));
    } catch {
      throw new HttpException(LOGIN_UNAVAILABLE, 503);
    }
    throw new TwoStepNeeded(ticket, offAt);
  }

  // When a request to turn it off without a code takes effect. It is over
  // once its week has passed, and a new password since then stops it.
  private offAt(row: OursTwoStep, account: Pick<Account, 'sessionsValidAfter'> | null) {
    if (!row.offAt || +row.offAt + LOST_OPEN_DAYS * DAY_MS <= Date.now()) return null;
    return +(account?.sessionsValidAfter ?? 0) > +row.offAt - LOST_WAIT_DAYS * DAY_MS ? null : row.offAt;
  }

  async signIn(ticket: string, code: string): Promise<string> {
    const { userId, session } = await this.held(ticket);
    const row = await this._repository.find(userId);
    if (row) {
      if (!(await this._repository.tryTicket(ticket))) {
        await this._repository.endTicket(ticket);
        throw new HttpException(START_AGAIN, 410);
      }
      await this.check(await this.account(userId), row, code);
    }
    if (!(await this._repository.endTicket(ticket))) throw new HttpException(START_AGAIN, 410);
    return session;
  }

  // The phone and the recovery codes are gone. The password was right a moment
  // ago, which isn't enough on its own, so the owner first gets three days to
  // see the email and stop it.
  async lost(ticket: string) {
    const { userId } = await this.held(ticket);
    const [row, account] = await Promise.all([this._repository.find(userId), this.account(userId)]);
    if (!row) throw new HttpException(START_AGAIN, 410);
    const asked = this.offAt(row, account);
    if (asked) return { offAt: asked };
    const offAt = new Date(Date.now() + LOST_WAIT_DAYS * DAY_MS);
    // so asking many times at once can't send many emails
    if (!(await this._repository.tryTicket(ticket))) throw new HttpException(START_AGAIN, 410);
    // Sent first: without the email nobody would know to stop it.
    if (!(await this.send(account.email, lostPhoneEmail(offAt)))) {
      throw new HttpException('We couldn’t send the email about this, so nothing has changed. Please try again later.', 503);
    }
    await this._repository.setOffAt(userId, offAt);
    return { offAt };
  }

  async status(userId: string) {
    if (!twoStepOn()) return { available: false as const };
    const [row, account] = await Promise.all([this._repository.find(userId), this.account(userId)]);
    if (!row && (!this.available() || account.providerName !== Provider.LOCAL)) return { available: false as const };
    return {
      available: true as const, on: !!row, codesLeft: row?.recoveryCodes.length ?? 0,
      offAt: row ? this.offAt(row, account) : null,
    };
  }

  // The password first, so someone at an unlocked computer can't lock the
  // owner out. It counts as a try to sign in.
  async start(userId: string, password: string, source: string) {
    const account = await this.account(userId);
    if (!this.available() || account.providerName !== Provider.LOCAL || !account.password) {
      throw new HttpException('Two-step login isn’t available for this account.', 400);
    }
    await this.assertOff(userId);
    if (!(await this._limits.allow(source, account.email))) throw new HttpException(TOO_MANY, 429);
    if (!AuthService.comparePassword(password, account.password)) {
      throw new HttpException('That isn’t your password.', 400);
    }
    await this._limits.signedIn(source, account.email);
    const secret = new Secret({ size: 20 });
    await this._repository.saveSetup(userId, await this._encryption.encrypt(secret.base32));
    const address = new TOTP({ issuer: brandName(), label: account.email, secret, period: PERIOD }).toString();
    return { key: secret.base32, picture: await toDataURL(address, { margin: 1, width: 400 }) };
  }

  // The first code shows the app was set up. Every other session ends, so the
  // answer has a new one for this browser.
  async turnOn(userId: string, code: string, current: string) {
    if (!this.available()) throw new HttpException('Two-step login isn’t available for this account.', 400);
    await this.assertOff(userId);
    const account = await this.account(userId);
    const secret = await this._repository.setup(userId);
    if (!secret) throw new HttpException('That took too long. Please start again.', 410);
    if (!(await this._repository.tryCode(account))) throw new HttpException(TOO_MANY, 429);
    const lastStep = await this.step(secret, typed(code));
    if (lastStep === null) throw new HttpException(WRONG_CODE, 400);
    const recoveryCodes = newRecoveryCodes();
    try {
      await this._repository.turnOn(userId, { secret, lastStep, recoveryCodes: recoveryCodes.map(recoveryDigest) });
    } catch (err) {
      // the same button pressed twice
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') await this.assertOff(userId);
      throw err;
    }
    const { iat, exp, ...payload } = AuthService.verifyJWT(current) as Record<string, unknown>;
    await this._repository.endSetup(userId).catch((): void => undefined);
    void this.send(account.email, turnedOnEmail());
    return { recoveryCodes, session: AuthService.signJWT(payload, { expiresIn: '365d' }) };
  }

  async turnOff(userId: string, code: string) {
    const account = await this.checkSignedIn(userId, code);
    if (await this._repository.turnOff(userId)) void this.send(account.email, turnedOffEmail());
  }

  async newCodes(userId: string, code: string) {
    await this.checkSignedIn(userId, code);
    const recoveryCodes = newRecoveryCodes();
    await this._repository.replaceRecoveryCodes(userId, recoveryCodes.map(recoveryDigest));
    return { recoveryCodes };
  }

  // Stops a request to turn it off. Being signed in is enough: it only makes
  // the account safer.
  async keep(userId: string) {
    await this._repository.setOffAt(userId, null);
  }

  private async checkSignedIn(userId: string, code: string) {
    const [row, account] = await Promise.all([this._repository.find(userId), this.account(userId)]);
    if (!row) throw new HttpException(NOT_ON, 409);
    await this.check(account, row, code);
    return account;
  }

  // Six digits are counted before they are checked, so tries sent together
  // can't pass the limit. Recovery codes are too long to guess and aren't
  // counted: they still get the owner in while someone else uses up the tries.
  private async check(account: Account, row: OursTwoStep, code: string) {
    const value = typed(code);
    if (/^\d{6}$/.test(value)) {
      if (!(await this._repository.tryCode(account))) throw new HttpException(TOO_MANY_CODES, 429);
      const step = await this.step(row.secret, value).catch((): never => { throw new HttpException(CANT_CHECK, 503); });
      if (step === null || !(await this._repository.useStep(row.userId, step))) throw new HttpException(WRONG_CODE, 400);
    } else {
      const digest = recoveryDigest(value);
      if (!row.recoveryCodes.includes(digest) || !(await this._repository.useRecoveryCode(row.userId, row.recoveryCodes, digest))) {
        throw new HttpException(value.length > 6 ? WRONG_RECOVERY : WRONG_CODE, 400);
      }
      void this.send(account.email, recoveryCodeEmail(row.recoveryCodes.length - 1));
    }
    await this._repository.clearTries(account).catch((): void => undefined);
  }

  // Which 30 seconds the code belongs to, one either side of now for a phone
  // whose clock is a little out, or null.
  private async step(encrypted: string, code: string) {
    const timestamp = Date.now();
    const totp = new TOTP({ secret: Secret.fromBase32(await this._encryption.decrypt(encrypted)), period: PERIOD });
    const delta = totp.validate({ token: code, window: 1, timestamp });
    return delta === null ? null : totp.counter({ timestamp }) + delta;
  }

  private async held(ticket: string): Promise<{ userId: string; session: string }> {
    const value = twoStepOn() ? await this._repository.ticket(ticket) : null;
    if (!value) throw new HttpException(START_AGAIN, 410);
    const held = JSON.parse(await this._encryption.decrypt(value));
    // a new password since then ends the ticket with the session it holds
    const { sessionsValidAfter } = await this.account(held.userId);
    if (AuthService.issuedBefore(AuthService.verifyJWT(held.session), sessionsValidAfter)) throw new HttpException(START_AGAIN, 410);
    return held;
  }

  private async account(userId: string) {
    const account = await this._repository.account(userId);
    if (!account) throw new HttpException(START_AGAIN, 410);
    return account;
  }

  private async assertOff(userId: string) {
    if (await this._repository.find(userId)) throw new HttpException('Two-step login is already on.', 409);
  }

  private async tell(userId: string, email: { subject: string; html: string }) {
    const account = await this._repository.account(userId);
    if (account) void this.send(account.email, email);
  }

  private async send(to: string, { subject, html }: { subject: string; html: string }) {
    const sent = this._mail.hasProvider() && (await this._mail.sendEmailSync(to, subject, html, undefined, true).catch(() => false));
    if (!sent) this._logger.warn('One email about two-step login could not be sent.');
    return sent === true;
  }
}
