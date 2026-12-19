// OURS: how many times an account, or one network, may try to sign in with
// a password. Cyber Essentials asks for no more than 10 guesses in 5
// minutes. These defaults allow 10 in 15 minutes for one account and 30 in
// 15 minutes for one network (an office or a mobile network can share an
// address, and an IPv6 /64 counts once).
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
];

// Upstream finds the account whatever the letter case.
const account = (email: unknown) => (typeof email === 'string' && email ? email.toLowerCase() : undefined);

@Injectable()
export class LoginLimitService {
  constructor(private _repository: LoginLimitRepository) {}

  allow(source: string, email: unknown) {
    return this._repository.attempt(loginLimits(), source, account(email));
  }

  async signedIn(email: unknown) {
    const address = account(email);
    if (address) await this._repository.clearAccount(address);
  }
}
