// OURS (2026-12-21): media refresh uses only the post's own organisation's
// media records.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ownMedia } from './own.media';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';

const record = (organizationId: string, over: Record<string, unknown> = {}) => ({
  id: 'm1', organizationId, name: 'fresh.jpg', path: '/uploads/fresh.jpg', status: 'ready', ...over,
});

describe('ownMedia', () => {
  it('keeps only a record of the given organisation', () => {
    expect(ownMedia(record('org-1'), 'org-1')).toEqual(record('org-1'));
  });

  it('treats another organisation’s record, no record, or no organisation as not found', () => {
    expect(ownMedia(record('org-2'), 'org-1')).toBeNull();
    expect(ownMedia(null, 'org-1')).toBeNull();
    expect(ownMedia(undefined, 'org-1')).toBeNull();
    expect(ownMedia(record('org-1'))).toBeNull();
    expect(ownMedia(record('org-1'), '')).toBeNull();
  });
});

describe('PostsService.updateMedia', () => {
  const uploads = process.env.UPLOAD_DIRECTORY;
  beforeEach(() => {
    process.env.UPLOAD_DIRECTORY = '/srv/uploads';
  });
  afterEach(() => {
    if (uploads === undefined) delete process.env.UPLOAD_DIRECTORY;
    else process.env.UPLOAD_DIRECTORY = uploads;
  });

  const service = (records: Record<string, ReturnType<typeof record>>) => {
    const posts = Object.create(PostsService.prototype) as PostsService & Record<string, unknown>;
    const updateImages = vi.fn(async () => undefined);
    Object.assign(posts, {
      _mediaService: { getMediaById: vi.fn(async (id: string) => records[id] ?? null) },
      _postRepository: { updateImages },
    });
    return { posts, updateImages };
  };
  const paths = (media: { path: string }[]) => media.map((m) => m.path);

  it('never takes another organisation’s file, with or without a path', async () => {
    const { posts, updateImages } = service({ m1: record('org-2') });
    const withPath = await posts.updateMedia('post-1', [{ id: 'm1', name: 'mine.jpg', path: '/mine.jpg' }], false, true, 'org-1');
    expect(withPath).toMatchObject([{ name: 'mine.jpg', path: '/srv/uploads/mine.jpg' }]);
    expect(updateImages).not.toHaveBeenCalled();
    const withoutPath = await posts.updateMedia('post-1', [{ id: 'm1' }], false, true, 'org-1');
    expect(withoutPath).toEqual([]);
    expect(JSON.stringify(updateImages.mock.calls)).not.toContain('fresh.jpg');
  });

  it('still refreshes the organisation’s own files when another item is not found', async () => {
    const { posts, updateImages } = service({ m1: record('org-2'), m2: record('org-1', { id: 'm2', path: '/fresh2.jpg' }) });
    const media = await posts.updateMedia(
      'post-1',
      [{ id: 'm1' }, { id: 'm2', name: 'old.jpg', path: '/old.jpg' }],
      false, true, 'org-1'
    );
    expect(paths(media)).toEqual(['/srv/uploads/fresh2.jpg']);
    expect(updateImages).toHaveBeenCalledWith('post-1', expect.stringContaining('fresh2.jpg'), 'org-1');
  });

  it('fills in a missing path from the organisation’s own record and saves it', async () => {
    const { posts, updateImages } = service({ m1: record('org-1', { path: '/fresh.jpg' }) });
    const media = await posts.updateMedia('post-1', [{ id: 'm1' }], false, true, 'org-1');
    expect(paths(media)).toEqual(['/srv/uploads/fresh.jpg']);
    expect(updateImages).toHaveBeenCalledWith('post-1', expect.stringContaining('fresh.jpg'), 'org-1');
  });

  it('keeps the original file while the organisation’s own record is still processing', async () => {
    const { posts, updateImages } = service({ m1: record('org-1', { status: 'processing', path: '/new.jpg' }) });
    const media = await posts.updateMedia('post-1', [{ id: 'm1', name: 'old.jpg', path: '/old.jpg' }], false, true, 'org-1');
    expect(paths(media)).toEqual(['/srv/uploads/old.jpg']);
    expect(updateImages).not.toHaveBeenCalled();
  });

  it('is told the organisation by every caller', () => {
    const root = join(__dirname, '../../../../..');
    // the arguments of each call (one level of nested brackets, as in JSON.parse(...))
    const calls = (file: string) =>
      [...readFileSync(join(root, file), 'utf8').matchAll(/\.updateMedia\(((?:[^()]|\([^()]*\))*)\)/g)].map((m) => m[1]);
    // every file that calls it, found with git so a new caller after an
    // upstream sync is checked too
    const files = execFileSync('git', ['grep', '-l', '\\.updateMedia(', '--', 'apps', 'libraries'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && !f.endsWith('.spec.ts'));
    expect(files.sort()).toEqual([
      'apps/orchestrator/src/activities/post.activity.ts',
      'libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts',
    ]);
    const args = files.flatMap(calls);
    expect(args).toHaveLength(3);
    for (const call of args) expect(call).toMatch(/organizationId/);
  });
});
