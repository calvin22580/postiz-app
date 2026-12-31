// OURS (2026-12-27): the phone apps' server side: off by default, one bad
// push never stops a post, and the settings we send the apps are ones the
// calendar accepts.
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { createServer, type Http2Server } from 'node:http2';
import { createServer as createSilent, type AddressInfo } from 'node:net';
import { Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { decode, verify } from 'jsonwebtoken';
import { allProviders } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/all.providers.settings';
import { connectAgain } from '@gitroom/nestjs-libraries/ours/channels/connect.again';
import { PhoneDto } from './dtos/phone.dto';
import { appleKeys, googleKeys, phoneAppsOn } from './phone.config';
import { PHONE_CHANNEL_NAMES, PHONE_CHANNELS, phoneChannel } from './phone.channels';
import { appleResult, appleToken, googleResult, sendToApple } from './phone.push';
import { phoneNotice, PhoneService } from './phone.service';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const keys = { key, keyId: 'KEY1234567', teamId: 'TEAM123456', bundleId: 'com.example.app' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('switching the phone apps on', () => {
  it('is off unless the setting is exactly "true"', () => {
    expect(phoneAppsOn({})).toBe(false);
    expect(phoneAppsOn({ OURS_PHONE_APPS: '1' })).toBe(false);
    expect(phoneAppsOn({ OURS_PHONE_APPS: 'true' })).toBe(true);
  });

  it('reads the push keys only when they are complete', () => {
    const env = { OURS_APPLE_PUSH_KEY: key.replace(/\n/g, '\\n'), OURS_APPLE_PUSH_KEY_ID: 'a', OURS_APPLE_TEAM_ID: 'b', OURS_IPHONE_APP_ID: 'c' };
    expect(appleKeys(env)?.key).toBe(key.trim());
    expect(appleKeys({ ...env, OURS_APPLE_TEAM_ID: '' })).toBeNull();
    expect(googleKeys({})).toBeNull();
    expect(googleKeys({ OURS_GOOGLE_PUSH_ACCOUNT: 'not json' })).toBeNull();
    expect(googleKeys({ OURS_GOOGLE_PUSH_ACCOUNT: '{"client_email":"a","private_key":"b","project_id":"c"}' }))
      .toEqual({ email: 'a', key: 'b', projectId: 'c' });
  });
});

describe('what the apps ask for on each channel', () => {
  const rules = allProviders();

  it('lists each kind of channel once', () => {
    const all = PHONE_CHANNELS.flatMap(({ providers }) => providers);
    for (const identifier of all) expect(PHONE_CHANNEL_NAMES[identifier]).toBeTruthy();
    expect(new Set(all).size).toBe(all.length);
    expect(phoneChannel('instagram')?.needsMedia).toBe(true);
    expect(phoneChannel('tiktok')).toBeUndefined();
  });

  // a value for everything the owner has to fill in or pick
  const filledIn = (fields: (typeof PHONE_CHANNELS)[number]['fields']) =>
    Object.fromEntries(fields.filter(({ required }) => required).map(({ setting }) => [setting, '123456']));

  it.each(PHONE_CHANNELS.flatMap((info) => info.providers.map((name) => ({ name, info }))))(
    '$name: a new post starts with settings the calendar accepts, and so does every choice',
    async ({ name, info }) => {
      const dto = rules.find((rule) => rule.name === name)?.value;
      // these kinds have no settings of their own to check
      if (!dto) return expect([...info.fields, ...Object.keys(info.settings)]).toEqual([]);
      const problems = async (extra: object) =>
        (await validate(plainToInstance(dto, { ...info.settings, ...filledIn(info.fields), ...extra }) as object, { whitelist: true, forbidNonWhitelisted: true }))
          .map(({ property }) => property);
      expect(await problems({})).toEqual([]);
      for (const { setting, type, options } of info.fields) {
        const values = type === 'choice' ? options!.map(({ value }) => value) : type === 'switch' ? [true, false] : [];
        for (const value of values) expect(await problems({ [setting]: value })).toEqual([]);
      }
    }
  );
});

describe('the words of a notification', () => {
  it('leaves out web addresses and HTML, and keeps which business it is about', () => {
    const subject = 'Your post has been published on Facebook';
    expect(phoneNotice('o1', subject, `${subject} at https://facebook.com/1_2`, 'success')).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/), title: subject, body: 'Tap to see it.', data: { type: 'success', organizationId: 'o1' },
    });
    expect(phoneNotice('o1', 'A <b>note</b>', 'Fish &amp; chips<br/>today', 'info')).toMatchObject({ title: 'A note', body: 'Fish & chips today' });
  });

  it('says which page of ours it is about, and drops the words that only introduced it', () => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com');
    const notice = (message: string) => phoneNotice('o1', 'a', message, 'info');
    const batch = 'https://app.example.com/photo-posts?batch=9b2f';
    expect(notice(`5 posts are scheduled from your photos. See them: ${batch}`)).toMatchObject({
      body: '5 posts are scheduled from your photos.', data: { type: 'info', organizationId: 'o1', page: '/photo-posts?batch=9b2f' },
    });
    expect(notice(`2 posts need a quick look from you first: ${batch}`).body).toBe('2 posts need a quick look from you first.');
    const again = connectAgain({ name: 'Ferry Lane Bakery', providerIdentifier: 'facebook' });
    expect(phoneNotice('o1', again.subject, again.message, 'info')).toMatchObject({
      body: 'Your Facebook channel Ferry Lane Bakery needs connecting again. Posts to it may not go out until you do.', data: { page: '/launches' },
    });
    // another website is no page of ours
    expect(notice('Published at https://app.example.com.evil.test/x').data).toEqual({ type: 'info', organizationId: 'o1' });
    vi.unstubAllEnvs();
  });

  it('never sends an owner to our plan page, which the stores don’t allow', () => {
    const body = (message: string) => phoneNotice('o1', 'Your plan', message, 'info').body;
    expect(body('Your free trial ended on 01/12/2026. Choose a plan on Plan and usage to keep going.')).toBe('Your free trial ended on 01/12/2026.');
    expect(body('Your plan has ended. To carry on, choose Standard on Plan and usage: https://app.example.com/plan')).toBe('Your plan has ended.');
    expect(body('You don’t have a plan. Start one on Plan and usage to schedule posts. Your posts are safe.')).toBe('You don’t have a plan. Your posts are safe.');
    expect(body('See your plan on Plan and usage: https://app.example.com/plan')).toBe('Tap to see it.');
    expect(body('£29.00 is taken on 03/01/2027, and then every month until you cancel.')).toBe('£29.00 is taken on 03/01/2027, and then every month until you cancel.');
  });

  it('is the same notice when it is sent again, and another one for another post', () => {
    const id = (url: string) => phoneNotice('o1', 'Published', `Published at ${url}`, 'success').id;
    expect(id('https://a.test/1')).toBe(id('https://a.test/1'));
    expect(id('https://a.test/1')).not.toBe(id('https://a.test/2'));
  });

  it('is cut to what a lock screen shows, never through an emoji', () => {
    expect(phoneNotice('o1', 'a', `x${'🥚'.repeat(300)}`, 'fail').body).toBe(`x${'🥚'.repeat(179)}…`);
    const { body } = phoneNotice('o1', 'Check your post', 'word '.repeat(100), 'fail');
    expect(body.length).toBeLessThan(185);
    expect(body.endsWith('…')).toBe(true);
  });
});

describe('Apple', () => {
  it('signs with the key and uses the same token until it is due to change', () => {
    const now = Date.now();
    const token = appleToken(keys, now);
    expect(verify(token, publicKey.export({ type: 'spki', format: 'pem' }).toString(), { algorithms: ['ES256'] })).toMatchObject({ iss: 'TEAM123456' });
    expect(decode(token, { complete: true })?.header).toMatchObject({ alg: 'ES256', kid: 'KEY1234567' });
    expect(appleToken(keys, now + 30 * 60_000)).toBe(token);
    expect(appleToken(keys, now + 41 * 60_000)).not.toBe(token);
  });

  it('only forgets a phone Apple says is gone', () => {
    expect(appleResult(200, '')).toBe('sent');
    expect(appleResult(410, '{"reason":"Unregistered"}')).toBe('gone');
    expect(appleResult(400, '{"reason":"BadDeviceToken"}')).toBe('gone');
    expect(appleResult(400, '{"reason":"BadTopic"}')).toBe('failed');
    expect(appleResult(400, '{"reason":"DeviceTokenNotForTopic"}')).toBe('failed');
    expect(appleResult(403, '{"reason":"ExpiredProviderToken"}')).toBe('failed');
    expect(appleResult(0, '')).toBe('failed');
  });

  const withServer = async (test: (host: string, seen: { headers: any; body: string }[]) => Promise<void>) => {
    const seen: { headers: any; body: string }[] = [];
    // as strict as Apple is before it has seen the token
    const server: Http2Server = createServer({ settings: { maxConcurrentStreams: 1 } });
    server.on('stream', (stream, headers) => {
      let body = '';
      stream.on('data', (part) => { body += part; });
      stream.on('end', () => {
        seen.push({ headers, body });
        const gone = String(headers[':path']).endsWith('gone');
        stream.respond({ ':status': gone ? 410 : 200 });
        stream.end(gone ? '{"reason":"Unregistered"}' : '');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await test(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen);
    } finally {
      server.close();
    }
  };

  it('sends one request per phone, in Apple’s format', async () => {
    await withServer(async (host, seen) => {
      const notice = { id: 'n1', title: 'Hello', body: 'There', data: { type: 'fail', organizationId: 'o1' } };
      expect(await sendToApple(host, keys, ['here', 'gone', 'there'], notice)).toEqual(['sent', 'gone', 'sent']);
      expect(seen).toHaveLength(3);
      expect(seen[0].headers).toMatchObject({ ':path': '/3/device/here', 'apns-topic': 'com.example.app', 'apns-push-type': 'alert', 'apns-collapse-id': 'n1' });
      expect(JSON.parse(seen[0].body)).toEqual({
        aps: { alert: { title: 'Hello', body: 'There' }, sound: 'default' }, type: 'fail', organizationId: 'o1',
      });
    });
  });

  it('answers "failed" when Apple can’t be reached', async () => {
    expect(await sendToApple('http://127.0.0.1:1', keys, ['here'], { id: 'n', title: 'a', body: 'b', data: {} })).toEqual(['failed']);
  });

  it('gives up on a connection that never comes up', async () => {
    const silent = createSilent();
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const port = (silent.address() as AddressInfo).port;
    expect(await sendToApple(`https://127.0.0.1:${port}`, keys, ['here', 'there'], { id: 'n', title: 'a', body: 'b', data: {} }, 100))
      .toEqual(['failed', 'failed']);
    silent.close();
  });
});

describe('Google', () => {
  it('only forgets a phone Google says is gone', () => {
    expect(googleResult(200, '')).toBe('sent');
    expect(googleResult(404, '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}')).toBe('gone');
    expect(googleResult(404, '{"error":{"message":"Project not found"}}')).toBe('failed');
    expect(googleResult(401, '')).toBe('failed');
  });
});

describe('the phone service', () => {
  const repository = (over = {}) => ({ save: vi.fn(), remove: vi.fn(), forget: vi.fn(), phonesOf: vi.fn().mockResolvedValue([]), ...over });
  const phone = { token: 'a'.repeat(64), platform: 'IPHONE' as const, onSuccess: true, onFail: true, onInfo: true };

  it('does nothing while the apps are off, but still lets a phone sign out', async () => {
    vi.stubEnv('OURS_PHONE_APPS', '');
    const repo = repository();
    const service = new PhoneService(repo as never);
    expect(service.overview()).toEqual({ on: false });
    await expect(service.savePhone('u1', phone)).rejects.toThrow();
    service.notify('o1', 'a', 'b', 'fail');
    expect(repo.phonesOf).not.toHaveBeenCalled();
    await service.removePhone('u1', phone.token);
    expect(repo.remove).toHaveBeenCalledWith('u1', phone.token);
  });

  it('never throws, whatever goes wrong', async () => {
    vi.stubEnv('OURS_PHONE_APPS', 'true');
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const service = new PhoneService(repository({ phonesOf: vi.fn().mockRejectedValue(new Error('no database')) }) as never);
    expect(service.notify('o1', 'a', 'b', 'fail')).toBeUndefined();
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('no database')));
  });

  it('sends nothing, quietly, without Apple’s and Google’s keys', async () => {
    vi.stubEnv('OURS_PHONE_APPS', 'true');
    const repo = repository({ phonesOf: vi.fn().mockResolvedValue([{ token: 'x', platform: 'IPHONE', development: false }]) });
    const service = new PhoneService(repo as never);
    expect(service.overview()).toMatchObject({ on: true, notifications: { iphone: false, android: false } });
    service.notify('o1', 'a', 'b', 'success');
    await vi.waitFor(() => expect(repo.phonesOf).toHaveBeenCalledWith('o1', 'success'));
    expect(repo.forget).not.toHaveBeenCalled();
  });
});

describe('what a phone may send us', () => {
  const problems = async (body: object) => (await validate(plainToInstance(PhoneDto, body))).map(({ property }) => property);
  const good = { token: 'AbC:_-'.repeat(10), platform: 'ANDROID', onSuccess: true, onFail: true, onInfo: false };

  it('takes a real token and refuses anything that could change the address it is sent to', async () => {
    expect(await problems(good)).toEqual([]);
    expect(await problems({ ...good, token: `${'a'.repeat(30)}/../x` })).toEqual(['token']);
    expect(await problems({ ...good, token: 'a'.repeat(401) })).toEqual(['token']);
    expect(await problems({ ...good, platform: 'WINDOWS' })).toEqual(['platform']);
    expect(await problems({ ...good, onFail: undefined })).toEqual(['onFail']);
  });
});
