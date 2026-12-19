// OURS: how many times an account, or one network, may try to sign in with
// a password. Cyber Essentials asks for no more than 10 guesses in 5
// minutes. In 15 minutes these defaults allow 10 tries at one account from
// one network, 50 at one account from anywhere, and 30 from one network
// across accounts (an office or a mobile network can share an address, and
// an IPv6 /64 counts once). Keying the 10 by network too means someone who
// only knows an owner's address can't keep them out from a network of
// their own: that takes 50 attempts from at least 5 networks every 15
// minutes.
import { Injectable } from '@nestjs/common';
import { LoginLimit, LoginLimitRepository } from './login.limit.repository';

export const LOGIN_WINDOW_MINUTES = 15;

// Whole numbers from 1 to 100000. Anything else keeps the default.
const setting = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 100000 ? n : fallback;
};

export const loginLimits = (env: NodeJS.ProcessEnv = process.env): LoginLimit[] => [
  { name: 'source', limit: setting(env.OURS_LOGIN_SOURCE_LIMIT, 30), seconds: LOGIN_WINDOW_MINUTES * 60 },
  { name: 'account', limit: setting(env.OURS_LOGIN_ACCOUNT_LIMIT, 10), seconds: LOGIN_WINDOW_MINUTES * 60 },
  { name: 'ceiling', limit: setting(env.OURS_LOGIN_CEILING, 50), seconds: LOGIN_WINDOW_MINUTES * 60 },
];

// Upstream finds the account whatever the letter case.
const account = (email: unknown) => (typeof email === 'string' && email ? email.toLowerCase() : undefined);

@Injectable()
export class LoginLimitService {
  constructor(private _repository: LoginLimitRepository) {}

  allow(source: string, email: unknown) {
    return this._repository.attempt(loginLimits(), source, account(email));
  }

  async signedIn(source: string, email: unknown) {
    const address = account(email);
    if (address) await this._repository.clearAccount(address, source);
  }
}
