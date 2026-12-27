// OURS (2026-12-27): hands a notification to Apple's and Google's own push
// services. No service in between sees it.
// Apple: https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
// Google: https://firebase.google.com/docs/cloud-messaging/send/v1-api
import { connect } from 'node:http2';
import { Logger } from '@nestjs/common';
import { JWT } from 'google-auth-library';
import { sign } from 'jsonwebtoken';
import { appleKeys, googleKeys, type AppleKeys, type GoogleKeys } from '@gitroom/nestjs-libraries/ours/phone/phone.config';

export interface PhoneNotice {
  // the same for the same news, so a second try replaces it on the phone
  id: string;
  title: string;
  body: string;
  // read by the app when the notification is tapped
  data: Record<string, string>;
}
export interface Phone {
  token: string;
  platform: 'IPHONE' | 'ANDROID';
  development: boolean;
}
// "gone": the app was removed from that phone, so its token can be deleted
export type PushResult = 'sent' | 'gone' | 'failed';

const logger = new Logger('PhonePush');
const TIMEOUT_MS = 10_000;
// a day later the news is old
const KEEP_SECONDS = 24 * 60 * 60;

// Apple wants the same signed token for at least 20 minutes and refuses one
// older than an hour.
const RENEW_MS = 40 * 60 * 1000;
let signed: { by: string; at: number; token: string } | undefined;
export const appleToken = ({ key, keyId, teamId }: AppleKeys, now = Date.now()) => {
  if (signed?.by !== keyId + key || now - signed.at > RENEW_MS) {
    const token = sign({ iss: teamId, iat: Math.floor(now / 1000) }, key, { algorithm: 'ES256', keyid: keyId });
    signed = { by: keyId + key, at: now, token };
  }
  return signed.token;
};

export const appleResult = (status: number, body: string): PushResult => {
  if (status === 200) return 'sent';
  // not "DeviceTokenNotForTopic": a wrong app id of ours would delete every phone
  return status === 410 || (status === 400 && body.includes('BadDeviceToken')) ? 'gone' : 'failed';
};

// Their reason code for us, never the token or the words.
const refused = (service: string, status: number, body: string) => {
  const reason = /"(?:reason|errorCode)"\s*:\s*"(\w+)"/.exec(body)?.[1] || /"status"\s*:\s*"(\w+)"/.exec(body)?.[1];
  logger.error(`${service} didn't take a phone notification: ${status || 'no answer'}${reason ? ` ${reason}` : ''}`);
};

const APPLE = 'https://api.push.apple.com';
const APPLE_DEVELOPMENT = 'https://api.sandbox.push.apple.com';

export function sendToApple(
  host: string, keys: AppleKeys, tokens: string[], notice: PhoneNotice, timeout = TIMEOUT_MS
): Promise<PushResult[]> {
  // Apple takes one request until it has seen the signed token, then says how many
  const session = connect(host, { peerMaxConcurrentStreams: 1 });
  // every request below fails with it
  session.on('error', () => {});
  // for all of it, a connection that never comes up included
  const timer = setTimeout(() => session.destroy(), timeout);
  const payload = JSON.stringify({ aps: { alert: { title: notice.title, body: notice.body }, sound: 'default' }, ...notice.data });
  const one = (token: string) => new Promise<PushResult>((resolve) => {
    const request = session.request({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${appleToken(keys)}`,
      'apns-topic': keys.bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-collapse-id': notice.id,
      'apns-expiration': String(Math.floor(Date.now() / 1000) + KEEP_SECONDS),
    });
    let status = 0;
    let body = '';
    request.setEncoding('utf8');
    request.on('response', (headers) => { status = Number(headers[':status']); });
    request.on('data', (part) => { body += part; });
    request.on('error', () => {});
    request.on('close', () => {
      const result = appleResult(status, body);
      if (result === 'failed') refused('Apple', status, body);
      resolve(result);
    });
    request.end(payload);
  });
  return Promise.all(tokens.map(one)).finally(() => {
    clearTimeout(timer);
    session.close();
  });
}

let google: { by: string; client: JWT } | undefined;
const googleClient = ({ email, key }: GoogleKeys) => {
  if (google?.by !== email + key) {
    google = { by: email + key, client: new JWT({ email, key, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] }) };
  }
  return google.client;
};

export const googleResult = (status: number, body: string): PushResult => {
  if (status === 200) return 'sent';
  return status === 404 && body.includes('UNREGISTERED') ? 'gone' : 'failed';
};

async function sendToGoogle(keys: GoogleKeys, tokens: string[], notice: PhoneNotice): Promise<PushResult[]> {
  const { token: access } = await googleClient(keys).getAccessToken();
  return Promise.all(tokens.map(async (token): Promise<PushResult> => {
    try {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${keys.projectId}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: notice.title, body: notice.body },
            data: notice.data,
            android: { priority: 'HIGH', ttl: `${KEEP_SECONDS}s`, notification: { channel_id: notice.data.type, tag: notice.id } },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = await response.text();
      const result = googleResult(response.status, body);
      if (result === 'failed') refused('Google', response.status, body);
      return result;
    } catch {
      refused('Google', 0, '');
      return 'failed';
    }
  }));
}

// Sends to every phone it has keys for, and answers with the tokens that are
// gone for good.
export async function pushToPhones(phones: Phone[], notice: PhoneNotice): Promise<string[]> {
  const apple = appleKeys();
  const firebase = googleKeys();
  const groups = [
    { on: apple, tokens: phones.filter((p) => p.platform === 'IPHONE' && !p.development), send: (t: string[]) => sendToApple(APPLE, apple!, t, notice) },
    { on: apple, tokens: phones.filter((p) => p.platform === 'IPHONE' && p.development), send: (t: string[]) => sendToApple(APPLE_DEVELOPMENT, apple!, t, notice) },
    { on: firebase, tokens: phones.filter((p) => p.platform === 'ANDROID'), send: (t: string[]) => sendToGoogle(firebase!, t, notice) },
  ];
  const gone = await Promise.all(groups.map(async ({ on, tokens, send }) => {
    if (!on || !tokens.length) return [];
    const list = tokens.map(({ token }) => token);
    try {
      const results = await send(list);
      return list.filter((_, i) => results[i] === 'gone');
    } catch (err: any) {
      logger.error(`Phone notifications could not be sent: ${err?.message}`);
      return [];
    }
  }));
  return gone.flat();
}
