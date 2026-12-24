// OURS: the most clicks on one counted link that count from one network in an
// hour, so nobody can run up an owner's number. In the same atomic step as our
// other limits. Redis only sees a keyed digest that goes after the hour, never
// an IP.
import { Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TRIAL_ATTEMPT, trialSource } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { CLICKS_PER_HOUR } from '@gitroom/nestjs-libraries/ours/brought/brought.config';

const HOUR = 60 * 60;

const digest = (linkId: string, source: string) =>
  createHmac('sha256', process.env.JWT_SECRET || '').update(`kanosena-counted-link-v1\0${linkId}\0${source}`).digest('hex');

@Injectable()
export class ClickLimit {
  private _logger = new Logger(ClickLimit.name);

  // True when the click counts. A click we can't check isn't counted: too few
  // is better than a number we can't stand behind.
  async allow(linkId: string, source?: string) {
    try {
      const key = `ours:counted-link:v1:${digest(linkId, trialSource(source))}`;
      return (await strictRedis(() => ioRedis.eval(TRIAL_ATTEMPT, 1, key, CLICKS_PER_HOUR, HOUR))) === 1;
    } catch (e) {
      this._logger.error(`Could not check a click on link=${linkId}: ${(e as Error)?.message}`);
      return false;
    }
  }
}
