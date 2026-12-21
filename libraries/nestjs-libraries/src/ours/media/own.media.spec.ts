// OURS (2026-12-21): media refresh uses only the post's own organisation's
// media records.
import { describe, expect, it, vi } from 'vitest';
import { ownMedia } from './own.media';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';

const record = (organizationId: string) => ({
  id: 'm1', organizationId, name: 'fresh.jpg', path: '/uploads/fresh.jpg', status: 'ready',
});

describe('ownMedia', () => {
  it('keeps a record of the same organisation, or any record when no organisation is given', () => {
    expect(ownMedia(record('org-1'), 'org-1')).toEqual(record('org-1'));
    expect(ownMedia(record('org-2'))).toEqual(record('org-2'));
  });

  it('treats another organisation’s record, or none, as not found', () => {
    expect(ownMedia(record('org-2'), 'org-1')).toBeNull();
    expect(ownMedia(null, 'org-1')).toBeNull();
    expect(ownMedia(undefined, 'org-1')).toBeNull();
  });
});

describe('PostsService.updateMedia', () => {
  const service = (media: ReturnType<typeof record>) => {
    const posts = Object.create(PostsService.prototype) as PostsService & Record<string, unknown>;
    const updateImages = vi.fn(async () => undefined);
    Object.assign(posts, {
      _mediaService: { getMediaById: vi.fn(async () => media) },
      _postRepository: { updateImages },
    });
    return { posts, updateImages };
  };

  it('never takes another organisation’s file, with or without a path', async () => {
    const { posts, updateImages } = service(record('org-2'));
    const withPath = await posts.updateMedia('post-1', [{ id: 'm1', name: 'mine.jpg', path: '/uploads/mine.jpg' }], false, true, 'org-1');
    expect(withPath.map((m: { path: string }) => m.path)).toEqual([expect.stringContaining('mine.jpg')]);
    // as for a record that doesn't exist: the item is left as it was
    const withoutPath = await posts.updateMedia('post-1', [{ id: 'm1' }], false, true, 'org-1');
    expect(withoutPath).toEqual([{ id: 'm1' }]);
    expect(updateImages).not.toHaveBeenCalled();
  });

  it('still refreshes the organisation’s own file', async () => {
    const { posts, updateImages } = service(record('org-1'));
    const media = await posts.updateMedia('post-1', [{ id: 'm1', name: 'old.jpg', path: '/uploads/old.jpg' }], false, true, 'org-1');
    expect(media.map((m: { path: string }) => m.path)).toEqual([expect.stringContaining('fresh.jpg')]);
    expect(updateImages).toHaveBeenCalledWith('post-1', expect.stringContaining('fresh.jpg'), 'org-1');
  });
});
