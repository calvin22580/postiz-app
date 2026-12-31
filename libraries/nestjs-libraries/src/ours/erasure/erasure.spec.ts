import { beforeEach, describe, expect, it, vi } from 'vitest';

const removeFile = vi.fn();
// stands in for the storage's own check that a picture is one of its files
const isStoredUrl = (url: string) =>
  url.startsWith('/uploads/') || url.startsWith('https://media.example.test/');
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({ removeFile, isStoredUrl }) },
}));

import { ErasureService } from './erasure.service';
import type { ErasureRepository } from './erasure.repository';

type FakeChannel = {
  id: string;
  organizationId: string;
  deletedAt?: Date;
  // the platform's account id; erased channels have an erased_ one
  internalId?: string;
  picture?: string | null;
};

// An in-memory stand-in for the repository: pages of deleted organisations
// and channels, and the set already erased.
const fakeRepository = (state: {
  orgs: string[];
  liveOrgs?: string[];
  channels: FakeChannel[];
  erased?: string[];
  files?: Record<string, string[]>;
  failOrg?: string;
  failLeftovers?: string;
  picturesInUse?: string[];
  // files another organisation (or, for a later try, anyone) also points at
  usedElsewhere?: string[];
  // files an earlier try couldn't remove
  toRemove?: string[];
}) => {
  const waiting = (state.toRemove || []).map((path) => ({ id: path, organizationId: 'o1', path, triedAt: new Date(0), inUse: false }));
  const channels = state.channels.map((c) => ({
    ...c,
    internalId:
      c.internalId ||
      ((state.erased || []).includes(c.id) ? `erased_${c.id}` : `page-${c.id}`),
  }));
  const erasedAt = new Map<string, Date>(
    (state.erased || []).map((id) => [id, new Date('2026-11-01T00:00:00Z')])
  );
  const erased = { has: (id: string) => erasedAt.has(id), get size() { return erasedAt.size; }, ids: () => [...erasedAt.keys()] };
  const page = <T>(items: T[], skip: number) => items.slice(skip, skip + 2);
  return {
    erased,
    waiting,
    repo: {
      fileNotRemoved: vi.fn(async (organizationId: string, path: string, inUse = false) => {
        const file = waiting.find((item) => item.path === path);
        if (file) Object.assign(file, { triedAt: new Date(), inUse });
        else waiting.push({ id: path, organizationId, path, triedAt: new Date(), inUse });
      }),
      filesToRemove: vi.fn(async (since: Date) => page(waiting.filter((file) => file.triedAt < since), 0)),
      filesLeft: vi.fn(async () => ({ _count: waiting.length, _min: { createdAt: waiting.length ? new Date() : null } })),
      fileRemoved: vi.fn(async (_orgId: string, id: string) => {
        waiting.splice(waiting.findIndex((file) => file.id === id), 1);
      }),
      deletedOrganisations: vi.fn(async (skip: number) =>
        page(state.orgs.map((id) => ({ id })), skip)
      ),
      deletedChannels: vi.fn(async (skip: number, orgId?: string) =>
        page(
          channels.filter((c) => !orgId || c.organizationId === orgId),
          skip
        )
      ),
      lastErased: vi.fn(
        async (_kind: string, ids: string[]) =>
          new Map(ids.filter((id) => erasedAt.has(id)).map((id) => [id, erasedAt.get(id)!]))
      ),
      recordErasure: vi.fn(async (_kind: string, _org: string, id: string) => {
        erasedAt.set(id, new Date());
      }),
      isDeletedOrganisation: vi.fn(
        async (id: string) =>
          state.orgs.includes(id) && !(state.liveOrgs || []).includes(id)
      ),
      storedFiles: vi.fn(async (id: string) => state.files?.[id] || []),
      eraseOrganisation: vi.fn(async (id: string) => {
        if (id === state.failOrg) {
          throw new Error('database down');
        }
      }),
      disconnectedChannel: vi.fn(async (orgId: string, id: string) => {
        const channel = channels.find(
          (c) => c.id === id && c.organizationId === orgId
        );
        return channel
          ? {
              internalId: channel.internalId,
              rootInternalId: channel.internalId,
              token: 'token',
              profile: 'handle',
              customInstanceDetails: null,
              picture: channel.picture ?? null,
            }
          : null;
      }),
      pictureInUse: vi.fn(async (_orgId: string, _id: string, picture: string) =>
        (state.picturesInUse || []).includes(picture)
      ),
      filesUsedElsewhere: vi.fn(async (_orgId: string | undefined, paths: string[]) =>
        new Set(paths.filter((p) => (state.usedElsewhere || []).includes(p)))
      ),
      eraseChannel: vi.fn(async () => undefined),
      erasePhones: vi.fn(async () => undefined),
      eraseChannelLeftovers: vi.fn(async (id: string) => {
        if (id === state.failLeftovers) {
          throw new Error('database down');
        }
      }),
    },
  };
};

// how local storage answers for a file that is already gone
const gone = () => Object.assign(new Error('no such file'), { code: 'ENOENT' });

const service = (repo: unknown) =>
  new ErasureService(repo as ErasureRepository);

describe('erasure sweep', () => {
  beforeEach(() => {
    removeFile.mockReset();
  });

  it('erases every deleted organisation and channel, across pages', async () => {
    const { repo, erased } = fakeRepository({
      orgs: ['o1', 'o2', 'o3'],
      channels: [
        { id: 'c1', organizationId: 'o1' },
        { id: 'c2', organizationId: 'o9' },
        { id: 'c3', organizationId: 'o9' },
      ],
    });
    await service(repo).sweep();
    expect(repo.eraseOrganisation.mock.calls.map((c) => c[0])).toEqual([
      'o1',
      'o2',
      'o3',
    ]);
    expect(repo.eraseChannel).toHaveBeenCalledTimes(3);
    expect(erased.ids().sort()).toEqual(['c1', 'c2', 'c3', 'o1', 'o2', 'o3']);
  });

  it('skips what was already erased, so running again does nothing', async () => {
    const { repo } = fakeRepository({
      orgs: ['o1'],
      channels: [{ id: 'c1', organizationId: 'o1' }],
      erased: ['o1', 'c1'],
    });
    await service(repo).sweep();
    expect(repo.eraseOrganisation).not.toHaveBeenCalled();
    expect(repo.eraseChannel).not.toHaveBeenCalled();
  });

  it('erases a channel again when it was reconnected and disconnected again', async () => {
    const { repo } = fakeRepository({
      orgs: [],
      channels: [
        // disconnected before the last erasure: nothing new
        { id: 'c1', organizationId: 'o1', deletedAt: new Date('2026-10-30T00:00:00Z') },
        // disconnected again after it: erase again (only a channel erased
        // before 11/12/2026 kept its account id, so only one can come back)
        {
          id: 'c2',
          organizationId: 'o1',
          deletedAt: new Date('2026-11-10T00:00:00Z'),
          internalId: 'page-c2',
        },
      ],
      erased: ['c1', 'c2'],
    });
    await service(repo).sweep();
    expect(repo.eraseChannel).toHaveBeenCalledTimes(1);
    expect(repo.eraseChannel.mock.calls[0].slice(0, 2)).toEqual(['o1', 'c2']);
  });

  it('never erases an organisation that is still in use', async () => {
    const { repo, erased } = fakeRepository({
      orgs: ['o1'],
      liveOrgs: ['o1'],
      channels: [],
      files: { o1: ['/uploads/a.png'] },
    });
    await service(repo).sweep();
    expect(repo.storedFiles).not.toHaveBeenCalled();
    expect(removeFile).not.toHaveBeenCalled();
    expect(repo.eraseOrganisation).not.toHaveBeenCalled();
    expect(erased.size).toBe(0);
  });

  it('a failure is logged, not recorded, and the others still run', async () => {
    const { repo, erased } = fakeRepository({
      orgs: ['o1', 'o2'],
      channels: [{ id: 'c1', organizationId: 'o2' }],
      failOrg: 'o1',
    });
    await expect(service(repo).sweep()).resolves.toBeUndefined();
    expect(erased.has('o1')).toBe(false);
    expect(erased.has('o2')).toBe(true);
    expect(erased.has('c1')).toBe(true);

    // retried next time
    repo.eraseOrganisation.mockImplementation(async () => undefined);
    await service(repo).sweep();
    expect(erased.has('o1')).toBe(true);
  });

  it('removes stored files first, carrying on past ones that are gone', async () => {
    removeFile.mockRejectedValueOnce(gone());
    const { repo, erased } = fakeRepository({
      orgs: ['o1'],
      channels: [],
      files: { o1: ['/uploads/gone.png', '/uploads/b.png'] },
    });
    await service(repo).sweep();
    expect(removeFile.mock.calls.map((c) => c[0])).toEqual([
      '/uploads/gone.png',
      '/uploads/b.png',
    ]);
    expect(erased.has('o1')).toBe(true);
    expect(repo.fileNotRemoved).not.toHaveBeenCalled();
  });

  it('tries a file it couldn’t remove again until it is gone, though its business is erased', async () => {
    removeFile.mockImplementation(async (path: string) => {
      if (path === '/uploads/a.png') throw new Error('storage is down');
    });
    const { repo, erased, waiting } = fakeRepository({
      orgs: ['o1'],
      channels: [],
      files: { o1: ['/uploads/a.png', '/uploads/b.png'] },
    });
    const erasure = service(repo);
    await erasure.sweep();
    expect(erased.has('o1')).toBe(true);
    expect(waiting).toMatchObject([{ organizationId: 'o1', path: '/uploads/a.png' }]);
    // not again in the same sweep
    expect(removeFile).toHaveBeenCalledTimes(2);

    removeFile.mockReset();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await erasure.sweep();
    expect(removeFile.mock.calls.map((c) => c[0])).toEqual(['/uploads/a.png']);
    expect(waiting).toEqual([]);

    removeFile.mockReset();
    await erasure.sweep();
    expect(removeFile).not.toHaveBeenCalled();
  });

  it('doesn’t erase a business while a file of its own could be forgotten', async () => {
    removeFile.mockRejectedValue(new Error('storage is down'));
    const { repo, erased } = fakeRepository({ orgs: ['o1'], channels: [], files: { o1: ['/uploads/a.png'] } });
    repo.fileNotRemoved.mockRejectedValueOnce(new Error('database down'));
    await service(repo).sweep();
    expect(repo.eraseOrganisation).not.toHaveBeenCalled();
    expect(erased.has('o1')).toBe(false);
  });

  it('gets past files that still can’t be removed, across pages, and keeps what is still used', async () => {
    const { repo, waiting } = fakeRepository({
      orgs: [],
      channels: [],
      toRemove: ['/uploads/1.png', '/uploads/2.png', '/uploads/3.png', '/uploads/4.png', '/uploads/5.png', '/uploads/6.png'],
      usedElsewhere: ['/uploads/4.png', '/uploads/6.png'],
    });
    removeFile.mockImplementation(async (path: string) => {
      if (path === '/uploads/1.png' || path === '/uploads/3.png') throw new Error('storage is down');
      if (path === '/uploads/5.png') throw gone();
    });
    await service(repo).sweep();
    expect(waiting.map((file) => [file.path, file.inUse])).toEqual([
      ['/uploads/1.png', false], ['/uploads/3.png', false], ['/uploads/4.png', true], ['/uploads/6.png', true],
    ]);
    expect(removeFile.mock.calls.map((c) => c[0])).toEqual(['/uploads/1.png', '/uploads/2.png', '/uploads/3.png', '/uploads/5.png']);
    // whoever uses it, not only another business
    expect(repo.filesUsedElsewhere.mock.calls.every(([orgId]) => orgId === undefined)).toBe(true);
  });

  it('stops trying while storage is down, and starts with the others next time', async () => {
    const paths = Array.from({ length: 9 }, (_, i) => `/uploads/${i}.png`);
    const { repo, waiting } = fakeRepository({ orgs: [], channels: [], toRemove: paths });
    removeFile.mockRejectedValue(new Error('storage is down'));
    await service(repo).sweep();
    expect(removeFile.mock.calls.map((c) => c[0])).toEqual(paths.slice(0, 5));
    expect(waiting).toHaveLength(9);
    expect(waiting.filter((file) => file.triedAt.getTime() === 0).map((file) => file.path)).toEqual(paths.slice(5));
  });

  it('leaves the waiting files to the full sweep, not the one after a disconnect', async () => {
    const { repo } = fakeRepository({ orgs: [], channels: [], toRemove: ['/uploads/1.png'] });
    await service(repo).sweep('o1');
    expect(repo.filesToRemove).not.toHaveBeenCalled();
  });

  it('after a disconnect, erases only that organisation\'s channels', async () => {
    const { repo } = fakeRepository({
      orgs: ['o5'],
      channels: [
        { id: 'c1', organizationId: 'o1' },
        { id: 'c2', organizationId: 'o2' },
      ],
    });
    await service(repo).sweep('o1');
    expect(repo.deletedOrganisations).not.toHaveBeenCalled();
    expect(repo.erasePhones).not.toHaveBeenCalled();
    expect(repo.eraseChannel).toHaveBeenCalledTimes(1);
    expect(repo.eraseChannel.mock.calls[0].slice(0, 2)).toEqual(['o1', 'c1']);
  });

  it('erases the phones of deleted accounts in a full sweep, even when the rest fails', async () => {
    const { repo } = fakeRepository({ orgs: [], channels: [] });
    repo.deletedChannels.mockRejectedValueOnce(new Error('database away'));
    await service(repo).sweep();
    expect(repo.erasePhones).toHaveBeenCalledTimes(1);
    repo.erasePhones.mockRejectedValueOnce(new Error('database away'));
    await expect(service(repo).sweep()).resolves.toBeUndefined();
  });

  it('erases what is left of disconnected channels once for each organisation, also when the channel was erased before', async () => {
    const { repo } = fakeRepository({
      orgs: [],
      channels: [
        { id: 'c1', organizationId: 'o1' },
        { id: 'c2', organizationId: 'o1' },
        { id: 'c3', organizationId: 'o2' },
        { id: 'c4', organizationId: 'o3' },
      ],
      erased: ['c3'],
      failLeftovers: 'o1',
    });
    await service(repo).sweep();
    expect(repo.eraseChannelLeftovers.mock.calls.map((c) => c[0])).toEqual(['o1', 'o2', 'o3']);
    // after the channels' own links are gone
    expect(Math.max(...repo.eraseChannel.mock.invocationCallOrder)).toBeLessThan(
      repo.eraseChannelLeftovers.mock.invocationCallOrder[0]
    );

    repo.eraseChannelLeftovers.mockClear();
    await service(repo).sweep('o2');
    expect(repo.eraseChannelLeftovers.mock.calls.map((c) => c[0])).toEqual(['o2']);
  });

  it('runs sweeps one after another, never two at once', async () => {
    const { repo } = fakeRepository({ orgs: [], channels: [] });
    let active = 0;
    let maxActive = 0;
    repo.deletedChannels.mockImplementation(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return [];
    });
    const s = service(repo);
    await Promise.all([s.sweep(), s.sweep('o1'), s.sweep()]);
    // the third joins the first, which had not started yet
    expect(repo.deletedChannels).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  it('joins a sweep that is already waiting instead of queueing more', async () => {
    const { repo } = fakeRepository({ orgs: [], channels: [] });
    let release!: () => void;
    repo.deletedChannels.mockImplementationOnce(
      () => new Promise((r) => (release = () => r([])))
    );
    const s = service(repo);
    const first = s.sweep();
    await new Promise((r) => setTimeout(r, 0));
    const waiting = [s.sweep(), s.sweep(), s.sweep(), s.sweep('o1'), s.sweep('o1')];
    release();
    await Promise.all([first, ...waiting]);
    // the running one, one waiting full sweep, one waiting sweep for o1
    expect(repo.deletedChannels).toHaveBeenCalledTimes(3);
  });

  it('only removes files from our own cloud bucket', async () => {
    process.env.STORAGE_PROVIDER = 'cloudflare';
    process.env.CLOUDFLARE_BUCKET_URL = 'https://media.example.test';
    try {
      const { repo } = fakeRepository({
        orgs: ['o1'],
        channels: [],
        files: { o1: ['https://media.example.test/a.png', 'https://elsewhere.test/a.png'] },
      });
      await service(repo).sweep();
      expect(removeFile.mock.calls.map((c) => c[0])).toEqual(['https://media.example.test/a.png']);
    } finally {
      delete process.env.STORAGE_PROVIDER;
      delete process.env.CLOUDFLARE_BUCKET_URL;
    }
  });

  it('removes only bucket addresses of one file name, and keeps files another organisation uses', async () => {
    process.env.STORAGE_PROVIDER = 'cloudflare';
    process.env.CLOUDFLARE_BUCKET_URL = 'https://media.example.test';
    try {
      const { repo } = fakeRepository({
        orgs: ['o1'],
        channels: [
          { id: 'c1', organizationId: 'o1', picture: 'https://media.example.test/shared-pic.png' },
          { id: 'c2', organizationId: 'o1', picture: 'https://media.example.test/x/other-pic.png' },
          { id: 'c3', organizationId: 'o1', picture: 'https://media.example.test/own-pic.png' },
        ],
        files: { o1: [
          'https://media.example.test/a.png',
          'https://media.example.test/shared.png',
          'https://media.example.test.elsewhere.test/b.png',
          'https://media.example.test/folder/c.png',
          'https://media.example.test/d.png?v=1',
          'https://media.example.test/..',
        ] },
        usedElsewhere: ['https://media.example.test/shared.png', 'https://media.example.test/shared-pic.png'],
      });
      await service(repo).sweep();
      expect(removeFile.mock.calls.map((c) => c[0]).sort()).toEqual([
        'https://media.example.test/a.png',
        'https://media.example.test/own-pic.png',
      ]);
      expect(repo.filesUsedElsewhere).toHaveBeenCalledWith('o1', [
        'https://media.example.test/a.png',
        'https://media.example.test/shared.png',
      ]);
      // looked at again later, for when the other business lets go of them
      expect(repo.fileNotRemoved.mock.calls).toEqual([
        ['o1', 'https://media.example.test/shared.png', true],
        ['o1', 'https://media.example.test/shared-pic.png', true],
      ]);
      expect(repo.eraseChannel).toHaveBeenCalledTimes(3);
    } finally {
      delete process.env.STORAGE_PROVIDER;
      delete process.env.CLOUDFLARE_BUCKET_URL;
    }
  });

  it('with local storage, leaves alone an address with "." or ".." or empty parts', async () => {
    const { repo } = fakeRepository({
      orgs: ['o1'],
      channels: [],
      files: { o1: [
        '/uploads/2026/12/20/a.png',
        '/uploads/2026/12/20/./b.png',
        '/uploads/x/../2026/12/20/c.png',
        'http://localhost:4200/uploads//d.png',
        'http://localhost:4200/uploads/2026/e.png',
        'http://localhost:4200/uploads/2026/f.png/',
        'https://elsewhere.test/g.png',
        '/uploads/',
      ] },
    });
    process.env.FRONTEND_URL = 'http://localhost:4200';
    try {
      await service(repo).sweep();
    } finally {
      delete process.env.FRONTEND_URL;
    }
    expect(removeFile.mock.calls.map((c) => c[0])).toEqual([
      '/uploads/2026/12/20/a.png',
      'http://localhost:4200/uploads/2026/e.png',
    ]);
  });

  it('erases again a channel erased before its name and account id were', async () => {
    const { repo, erased } = fakeRepository({
      orgs: [],
      channels: [
        // erased by the earlier version: still has the platform's account id
        { id: 'c1', organizationId: 'o1', internalId: '1234567890' },
        // erased by this version
        { id: 'c2', organizationId: 'o1' },
      ],
      erased: ['c1', 'c2'],
    });
    await service(repo).sweep();
    expect(repo.eraseChannel).toHaveBeenCalledTimes(1);
    expect(repo.eraseChannel.mock.calls[0].slice(0, 2)).toEqual(['o1', 'c1']);
    expect(erased.has('c1')).toBe(true);
  });

  it('only records a channel that is already erased', async () => {
    const { repo, erased } = fakeRepository({
      orgs: [],
      // erased, but the record was never written (say, the database dropped)
      channels: [{ id: 'c1', organizationId: 'o1', internalId: 'erased_abc' }],
    });
    await service(repo).sweep();
    expect(repo.eraseChannel).not.toHaveBeenCalled();
    expect(erased.has('c1')).toBe(true);
  });

  it('removes a channel\'s stored picture before erasing it, unless something else uses it', async () => {
    const { repo, erased } = fakeRepository({
      orgs: [],
      channels: [
        { id: 'c1', organizationId: 'o1', picture: '/uploads/c1.png' },
        { id: 'c2', organizationId: 'o1', picture: '/uploads/login.png' },
        { id: 'c3', organizationId: 'o1', picture: null },
      ],
      picturesInUse: ['/uploads/login.png'],
    });
    const order: string[] = [];
    removeFile.mockImplementation(async (path: string) => {
      order.push(`remove ${path}`);
    });
    repo.eraseChannel.mockImplementation(async (_org: string, id: string) => {
      order.push(`erase ${id}`);
    });
    await service(repo).sweep();
    expect(order).toEqual(['remove /uploads/c1.png', 'erase c1', 'erase c2', 'erase c3']);
    expect(erased.ids().sort()).toEqual(['c1', 'c2', 'c3']);
  });

  it('a picture that cannot be removed does not stop the erasure', async () => {
    removeFile.mockRejectedValueOnce(new Error('storage is down'));
    const { repo, erased } = fakeRepository({
      orgs: [],
      channels: [{ id: 'c1', organizationId: 'o1', picture: '/uploads/p.png' }],
    });
    await service(repo).sweep('o1');
    expect(repo.fileNotRemoved).toHaveBeenCalledWith('o1', '/uploads/p.png');
    expect(repo.eraseChannel).toHaveBeenCalledTimes(1);
    expect(erased.has('c1')).toBe(true);
  });

  it('never removes a picture that is not a file of our storage', async () => {
    const { repo } = fakeRepository({
      orgs: [],
      channels: [
        // the platform's own address, kept when the upload failed
        { id: 'c1', organizationId: 'o1', picture: 'https://elsewhere.test/p.png' },
        { id: 'c2', organizationId: 'o1', picture: 'https://media.example.test/p.png' },
      ],
    });
    process.env.STORAGE_PROVIDER = 'cloudflare';
    process.env.CLOUDFLARE_BUCKET_URL = 'https://media.example.test';
    try {
      await service(repo).sweep();
    } finally {
      delete process.env.STORAGE_PROVIDER;
      delete process.env.CLOUDFLARE_BUCKET_URL;
    }
    expect(removeFile.mock.calls.map((c) => c[0])).toEqual(['https://media.example.test/p.png']);
    expect(repo.pictureInUse).toHaveBeenCalledTimes(1);
    expect(repo.eraseChannel).toHaveBeenCalledTimes(2);
  });
});
