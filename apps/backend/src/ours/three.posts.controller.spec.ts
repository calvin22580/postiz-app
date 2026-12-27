// OURS (2026-12-27): a visitor's photos over real HTTP: what is refused before
// any of the upload is read, and what reaches the service.
import 'reflect-metadata';
import { Module, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { THREE_POSTS_PHOTO_BYTES } from '@gitroom/helpers/ours/three.posts';
import { ThreePostsService } from '@gitroom/nestjs-libraries/ours/three-posts/three.posts.service';
import { ThreePostsController, ThreePostsUploadGuard } from './three.posts.controller';

const service = { mayUpload: vi.fn(), startPhotos: vi.fn() };

@Module({ controllers: [ThreePostsController], providers: [ThreePostsUploadGuard, { provide: ThreePostsService, useValue: service }] })
class PageModule {}

let app: Awaited<ReturnType<typeof NestFactory.create>>;
let url: string;
beforeAll(async () => {
  vi.stubEnv('FRONTEND_URL', 'https://app.example');
  app = await NestFactory.create(PageModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  await app.listen(0, '127.0.0.1');
  url = `${await app.getUrl()}/ours/three-posts/photos`;
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  service.mayUpload.mockReset().mockResolvedValue(undefined);
  service.startPhotos.mockReset().mockResolvedValue({ id: 'one', token: 'made-up' });
});

const send = async (photos: number[], { origin = 'https://app.example', query = '', words = {} } = {}) => {
  const body = new FormData();
  Object.entries({ about: 'Plumber in Leeds', mine: 'true', ...words }).forEach(([key, value]) => body.append(key, value));
  photos.forEach((bytes, i) => body.append('photos', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), `${i}.jpg`));
  const headers = { origin, 'cf-connecting-ip': '192.0.2.7' };
  return (await fetch(url + query, { method: 'POST', body, headers })).status;
};

it('takes up to three photos and the few words, from the page itself', async () => {
  expect(await send([10, 20, 30])).toBe(200);
  expect(service.mayUpload).toHaveBeenCalledWith('192.0.2.7');
  const [body, files] = service.startPhotos.mock.calls[0];
  expect(body).toMatchObject({ about: 'Plumber in Leeds', mine: 'true' });
  expect(files.map((file: Buffer) => file.length)).toEqual([10, 20, 30]);
});

it('refuses another website, a longer address or too large an upload without asking anything', async () => {
  expect(await send([10], { origin: 'https://elsewhere.example' })).toBe(400);
  expect(await send([10], { query: '?from=x' })).toBe(400);
  expect(await send([4, 4, 4].map((mb) => mb * 1024 * 1024))).toBe(413);
  expect(service.mayUpload).not.toHaveBeenCalled();
  expect(service.startPhotos).not.toHaveBeenCalled();
});

it('refuses when there is no room, a fourth photo, one that is too large, and a missing tick', async () => {
  service.mayUpload.mockRejectedValueOnce(new ServiceUnavailableException());
  expect(await send([10])).toBe(503);
  expect(await send([10, 10, 10, 10])).toBe(400);
  expect(await send([THREE_POSTS_PHOTO_BYTES + 1])).toBe(413);
  expect(await send([10], { words: { mine: 'no' } })).toBe(400);
  expect(service.startPhotos).not.toHaveBeenCalled();
});
