// OURS (2026-12-22): how a send can end without a verdict from the platform.
// The workflow only sees a failure's type, message and details (send.outcome.ts).
import { ApplicationFailure } from '@temporalio/activity';
import { notSentMessage, partlyLive, platformName, refusalReason } from './send.outcome';

// The post may be live. The same type as upstream's BadBody (which can't be
// imported here: social.abstract.ts imports this file), so every frozen
// workflow stops at it and shows the message.
export class LostAnswer extends ApplicationFailure {
  constructor(identifier: string, hint = '') {
    const name = platformName(identifier);
    super(
      `${name} didn’t confirm this, so it may already be live. Check ${name} first, and only post it again if it isn’t there.${hint}`,
      'bad_body', true, [{ identifier, json: '{}', body: '{}', outcome: 'unconfirmed' }]
    );
  }
}

// Refused, but an earlier part of it is out.
export class PartlyLive extends ApplicationFailure {
  constructor(identifier: string, reason: string) {
    super(partlyLive(identifier, reason), 'bad_body', true, [{ identifier, json: '{}', body: '{}', outcome: 'unconfirmed' }]);
  }
}

// It is out, but the platform refused something that belongs to it, such as
// the cover picture (PublishedWithError).
export class LiveWithError extends ApplicationFailure {
  constructor(identifier: string, reason: string) {
    super(
      `Your post is live on ${platformName(identifier)}, but a part of it was refused: ${refusalReason(identifier, reason)}`,
      'bad_body', true, [{ identifier, json: '{}', body: '{}', outcome: 'unconfirmed' }]
    );
  }
}

export class PlatformBusy extends ApplicationFailure {
  constructor(identifier: string) {
    super(
      `${platformName(identifier)} was too busy to take this, so it wasn’t sent. Post it again a little later.`,
      'platform_busy', true, [{ identifier, outcome: 'busy' }]
    );
  }
}

// Refused by our own rules for this platform, before it was asked.
export class NotAllowed extends ApplicationFailure {
  constructor(identifier: string, reason: string) {
    super(reason, 'bad_body', true, [{ identifier, json: '{}', body: '{}' }]);
  }
}

// Something of ours was down before the platform was asked: as safe to repeat.
export class NotSentYet extends ApplicationFailure {
  constructor(identifier: string) {
    super(notSentMessage, 'platform_busy', true, [{ identifier, outcome: 'busy' }]);
  }
}

// The owner deleted, moved or changed the post before it was sent.
export class PostWithdrawn extends ApplicationFailure {
  constructor(identifier: string) {
    super(
      'This post was changed just as it was about to go out, so it wasn’t sent. Check it in the calendar.',
      'post_withdrawn', true, [{ identifier, outcome: 'withdrawn' }]
    );
  }
}

// The connection was never made, so the platform never saw the request.
const NO_CONNECTION = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'];
export function neverSent(err: any): boolean {
  if (!err || typeof err !== 'object') return false;
  if (Array.isArray(err.errors) && err.errors.length) return err.errors.every(neverSent);
  return NO_CONNECTION.includes(err.code) || neverSent(err.cause);
}
