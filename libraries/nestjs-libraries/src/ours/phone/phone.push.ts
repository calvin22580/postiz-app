// OURS (2026-12-27): hands a notification to Apple's and Google's own push
// services. No service in between sees it.
// Apple: https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
// Google: https://firebase.google.com/docs/cloud-messaging/send/v1-api
import { connect } from 'node:http2';
import { JWT } from 'google-auth-library';
import { sign } from 'jsonwebtoken';
import { appleKeys, googleKeys, type AppleKeys, type GoogleKeys } from '@gitroom/nestjs-libraries/ours/phone/phone.config';

export interface PhoneNotice {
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
  return status === 410 || (status === 400 && /BadDeviceToken|DeviceTokenNotForTopic/.test(body)) ? 'gone' : 'failed';
};

const APPLE = 'https://api.push.apple.com';
const APPLE_DEVELOPMENT = 'https://api.sandbox.push.apple.com';

export function sendToApple(host: string, keys: AppleKeys, tokens: string[], notice: PhoneNotice): Promise<PushResult[]> {
  const session = connect(host);
  // every request below fails with it
  session.on('error', () => {});
  const payload = JSON.stringify({ aps: { alert: { title: notice.title, body: notice.body }, sound: 'default' }, ...notice.data });
  const one = (token: string) => new Promise<PushResult>((resolve) => {
    const request = session.request({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${appleToken(keys)}`,
      'apns-topic': keys.bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + KEEP_SECONDS),
    });
    let status = 0;
    let body = '';
    request.setEncoding('utf8');
    request.setTimeout(TIMEOUT_MS, () => request.close());
    request.on('response', (headers) => { status = Number(headers[':status']); });
    request.on('data', (part) => { body += part; });
    request.on('error', () => resolve('failed'));
    request.on('close', () => resolve(appleResult(status, body)));
    request.end(payload);
  });
  return Promise.all(tokens.map(one)).finally(() => session.close());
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
            android: { priority: 'HIGH', ttl: `${KEEP_SECONDS}s`, notification: { channel_id: notice.data.type } },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return googleResult(response.status, await response.text());
    } catch {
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
      const failed = results.filter((result) => result === 'failed').length;
      if (failed) console.error(`${failed} of ${list.length} phone notifications could not be sent`);
      return list.filter((_, i) => results[i] === 'gone');
    } catch (err: any) {
      console.error(`Phone notifications could not be sent: ${err?.message}`);
      return [];
    }
  }));
  return gone.flat();
}
