// OURS (2026-12-27): a stored file that couldn't be removed is not forgotten,
// shown on a real PostgreSQL and real files.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PhotoStorage } from '../photos/photo.storage';
import { ErasureRepository } from './erasure.repository';
import { ErasureService } from './erasure.service';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('files that couldn’t be removed, on PostgreSQL', () => {
  const org = randomUUID();
  const before = { ...process.env };
  let folder: string;
  let db: PrismaClient;
  let service: ErasureService;
  let photos: PhotoStorage;

  const address = (name: string) => `http://localhost:4200/uploads/${name}`;
  // a folder can't be removed as a file, whoever runs the tests
  const stuck = (name: string) => mkdirSync(join(folder, name));
  const file = (name: string) => writeFileSync(join(folder, name), 'x');
  const waiting = async () =>
    (await db.oursFileRemoval.findMany({ where: { organizationId: org }, orderBy: { createdAt: 'asc' } })).map((row) => row.path);
  const sweep = () => service.sweepFiles(new Date(Date.now() + 1000));

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'erasure-'));
    Object.assign(process.env, { STORAGE_PROVIDER: 'local', UPLOAD_DIRECTORY: folder, FRONTEND_URL: 'http://localhost:4200' });
    db = new PrismaClient({ datasourceUrl: url });
    const model = { model: db } as never;
    service = new ErasureService(new ErasureRepository(model, model, model));
    photos = new PhotoStorage(service);
  });

  afterAll(async () => {
    await db.oursFileRemoval.deleteMany({ where: { organizationId: org } });
    await db.media.deleteMany({ where: { organizationId: org } });
    await db.organization.deleteMany({ where: { id: org } });
    await db.$disconnect();
    rmSync(folder, { recursive: true });
    process.env = before;
  });

  it('removes a deleted photo’s file later when storage fails, listing it once', async () => {
    stuck('photo.jpg');
    file('fine.jpg');
    await photos.remove(org, address('photo.jpg'));
    await photos.remove(org, address('photo.jpg'));
    await photos.remove(org, address('fine.jpg'));
    await photos.remove(org, address('already-gone.jpg'));
    await photos.remove(org, null);
    expect(await waiting()).toEqual([address('photo.jpg')]);
    expect(existsSync(join(folder, 'fine.jpg'))).toBe(false);

    await sweep();
    expect(await waiting()).toEqual([address('photo.jpg')]);

    rmdirSync(join(folder, 'photo.jpg'));
    file('photo.jpg');
    await sweep();
    expect(await waiting()).toEqual([]);
    expect(existsSync(join(folder, 'photo.jpg'))).toBe(false);
  });

  it('leaves a file its business uses again', async () => {
    stuck('picture.png');
    expect(await service.removeFile(org, address('picture.png'))).toBe(false);
    rmdirSync(join(folder, 'picture.png'));
    file('picture.png');
    await db.organization.create({ data: { id: org, name: 'Files' } });
    await db.media.create({ data: { organizationId: org, name: 'picture.png', path: address('picture.png') } });
    await sweep();
    expect(await waiting()).toEqual([]);
    expect(existsSync(join(folder, 'picture.png'))).toBe(true);
  });

  it('never fails the caller when the file can’t be written down either', async () => {
    stuck('lost.jpg');
    const down = new PhotoStorage(new ErasureService({ fileNotRemoved: async () => Promise.reject(new Error('database down')) } as never));
    await expect(down.remove(org, address('lost.jpg'))).resolves.toBeUndefined();
  });
});
