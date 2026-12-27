// OURS (2026-12-27): pictures from a web link: what is fetched, what is kept,
// and what the owner is told otherwise.
import 'reflect-metadata';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pictureName, PictureLinkService } from '@gitroom/nestjs-libraries/ours/media/picture.link.service';

vi.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/photos/photo.storage', () => ({ PhotoStorage: class {} }));

const STORED = 'https://media.example/stored.jpg';
const picture = (side: number, format: 'png' | 'jpeg' | 'gif' = 'png') =>
  sharp({ create: { width: side, height: side, channels: 3, background: '#336699' } }).toFormat(format).toBuffer();

let site: http.Server;
let base = '';
beforeAll(async () => {
  const [good, small, gif, located] = await Promise.all([
    picture(400),
    picture(100),
    picture(400, 'gif'),
    sharp(await picture(400, 'jpeg')).withExif({ IFD0: { Copyright: 'camera details' } }).jpeg().toBuffer(),
  ]);
  const answers: Record<string, [number, string, Buffer | string]> = {
    '/good.png': [200, 'image/png', good],
    '/unnamed': [200, 'application/octet-stream', good],
    '/located.jpg': [200, 'image/jpeg', located],
    '/small.png': [200, 'image/png', small],
    '/moving.gif': [200, 'image/gif', gif],
    '/album': [200, 'text/html; charset=utf-8', '<p>An album</p>'],
    '/words.jpg': [200, 'image/jpeg', 'not a picture'],
    '/empty.jpg': [200, 'image/jpeg', ''],
    '/huge.jpg': [200, 'image/jpeg', Buffer.alloc(21 * 1024 * 1024)],
  };
  site = http.createServer((req, res) => {
    if (req.url === '/moved') return res.writeHead(302, { location: '/good.png' }).end();
    const [status, type, body] = answers[req.url!] || [404, 'text/plain', 'no'];
    // chunked, so nothing says how big it is
    res.writeHead(status, { 'content-type': type });
    res.write(body.length ? body : '');
    res.end();
  });
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});
afterAll(() => site.close());

const setup = () => {
  const media = { saveFile: vi.fn(async (_org: string, name: string, path: string, originalName: string) => ({ id: 'm1', name, path, originalName })) };
  const storage = { store: vi.fn(async (_jpeg: Buffer) => STORED), remove: vi.fn() };
  const service = new PictureLinkService(media as any, storage as any);
  return { media, storage, add: (url: string, organizationId = 'org') => service.add('org', { organizationId, url }), service };
};

beforeEach(() => {
  vi.stubEnv('OURS_PICTURE_LINKS', 'true');
  vi.stubEnv('OURS_CRAWLER_ALLOW_PRIVATE', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('adding a picture from a link', () => {
  it('saves a copy for the signed-in business, named after the link', async () => {
    const { add, media, storage } = setup();
    expect(await add(`${base}/good.png`)).toEqual({ id: 'm1', name: 'stored.jpg', path: STORED, originalName: 'good.jpg' });
    expect(media.saveFile).toHaveBeenCalledExactlyOnceWith('org', 'stored.jpg', STORED, 'good.jpg');
    expect(await sharp(storage.store.mock.calls[0][0]).metadata()).toMatchObject({ format: 'jpeg', width: 400, height: 400 });
  });

  it('follows a redirect, and goes by what the file is rather than what it is called', async () => {
    const { add, storage } = setup();
    await add(`${base}/moved`);
    await add(`${base}/unnamed`);
    expect(storage.store).toHaveBeenCalledTimes(2);
  });

  it('leaves location and camera details behind', async () => {
    const { add, storage } = setup();
    await add(`${base}/located.jpg`);
    expect((await sharp(storage.store.mock.calls[0][0]).metadata()).exif).toBeUndefined();
  });

  it.each([
    ['/album', 'opens a web page, not a picture'],
    ['/gone.jpg', 'couldn’t open that link'],
    ['/words.jpg', 'only add JPG, PNG and WebP'],
    ['/empty.jpg', 'only add JPG, PNG and WebP'],
    ['/moving.gif', 'only add JPG, PNG and WebP'],
    ['/small.png', 'at least 320 pixels'],
    ['/huge.jpg', 'under 20 MB'],
  ])('says what is wrong with %s and keeps nothing', async (path, message) => {
    const { add, media, storage } = setup();
    await expect(add(base + path)).rejects.toMatchObject({ status: 400, message: expect.stringContaining(message) });
    expect(storage.store).not.toHaveBeenCalled();
    expect(media.saveFile).not.toHaveBeenCalled();
  });

  it('takes the file away again when it could not be saved', async () => {
    const { add, media, storage } = setup();
    media.saveFile.mockRejectedValueOnce(new Error('database away'));
    await expect(add(`${base}/good.png`)).rejects.toThrow('database away');
    expect(storage.remove).toHaveBeenCalledExactlyOnceWith(STORED);
  });

  it('adds nothing once the session has moved to another business', async () => {
    const { add, storage } = setup();
    await expect(add(`${base}/good.png`, 'other')).rejects.toMatchObject({ status: 409 });
    expect(storage.store).not.toHaveBeenCalled();
  });
});

describe('what may be opened', () => {
  it.each([
    'http://127.0.0.1/a.jpg',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/a.jpg',
    'http://10.0.0.5/a.jpg',
    'http://2130706433/a.jpg',
    'file:///etc/passwd',
    'https://user:secret@example.com/a.jpg',
    'http://1.1.1.1:8080/a.jpg',
    'http://localhost/a.jpg',
  ])('refuses %s without connecting', async (url) => {
    vi.stubEnv('OURS_CRAWLER_ALLOW_PRIVATE', '');
    const fetched = vi.spyOn(globalThis, 'fetch');
    await expect(setup().add(url)).rejects.toMatchObject({ status: 400 });
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it('checks every connection, so a redirect to our own network is refused', async () => {
    vi.stubEnv('OURS_CRAWLER_ALLOW_PRIVATE', '');
    const { ssrfSafeDispatcher } = await import('@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher');
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Blocked IP'));
    await expect(setup().add('http://1.1.1.1/a.jpg')).rejects.toMatchObject({ status: 400, message: expect.stringContaining('couldn’t open') });
    expect(fetched.mock.calls[0][1]).toMatchObject({ dispatcher: ssrfSafeDispatcher });
    fetched.mockRestore();
  });

  it('is not there while switched off', async () => {
    vi.stubEnv('OURS_PICTURE_LINKS', '');
    const { add, service } = setup();
    expect(service.status()).toEqual({ on: false });
    await expect(add(`${base}/good.png`)).rejects.toMatchObject({ status: 404 });
  });
});

describe('pictureName', () => {
  it.each([
    ['https://a.example/x/van%20outside.jpg?w=20', 'van outside.jpg'],
    ['https://a.example/a%2F..%2Fb.png', 'a..b.jpg'],
    ['https://a.example/50%.png', '50%.jpg'],
    ['https://a.example/', 'a.example.jpg'],
  ])('%s is %s', (url, name) => expect(pictureName(new URL(url))).toBe(name));
});
