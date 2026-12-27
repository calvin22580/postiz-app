// OURS: erases what upstream leaves behind when an account is deleted or a
// channel is disconnected (see erasure.repository.ts for exactly what).
//
// When it runs:
// - straight after upstream's own delete (ErasureInterceptor in the backend),
// - when the backend starts, and once a day after that, to catch anything a
//   failed or interrupted run left, and anything deleted before this existed.
// Every run is safe to repeat: a target is recorded once it is fully erased,
// and one that fails is retried next time. So is a stored file that couldn't
// be removed, whoever asked for it (`removeFile`).
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { UploadFactory } from '@gitroom/nestjs-libraries/upload/upload.factory';
import {
  ErasureRepository,
  isErasedChannel,
} from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';

const DAY_MS = 24 * 60 * 60 * 1000;

// Storage is taken to be down after this many files in a row can't be removed.
const STORAGE_DOWN_AFTER = 5;

// Storage deletes by the last part of the address, so only an address
// exactly as our storage hands it out is removed: for the cloud bucket, the
// bucket then one file name; for local storage, the app's /uploads/ folder
// then plain folder and file names (no "." or ".." parts, nothing empty).
const SAFE_PART = /^[A-Za-z0-9._-]+$/;
const safeParts = (rest: string) =>
  rest.split('/').every((part) => SAFE_PART.test(part) && part !== '.' && part !== '..');
export const isOurStoredFile = (path: string) => {
  if (process.env.STORAGE_PROVIDER !== 'cloudflare') {
    const site = process.env.FRONTEND_URL || '';
    const local = site && path.startsWith(site + '/uploads/') ? path.slice(site.length) : path;
    return local.startsWith('/uploads/') && safeParts(local.slice('/uploads/'.length));
  }
  // The prefix exactly as upstream's CloudflareStorage builds it.
  const bucket = process.env.CLOUDFLARE_BUCKET_URL || '';
  const name = path.slice(bucket.length + 1);
  return !!bucket && path.startsWith(bucket + '/') && !name.includes('/') && safeParts(name);
};

@Injectable()
export class ErasureService implements OnApplicationBootstrap, OnModuleDestroy {
  private _logger = new Logger(ErasureService.name);
  private _timer?: NodeJS.Timeout;
  private _running?: Promise<void>;
  private _waiting = new Map<string, Promise<void>>();

  constructor(private _repository: ErasureRepository) {}

  onApplicationBootstrap() {
    if (process.env.OURS_ERASURE_SWEEP === 'false') {
      return;
    }
    this.sweep();
    this._timer = setInterval(() => this.sweep(), DAY_MS);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) {
      clearInterval(this._timer);
    }
  }

  // Never throws. Runs one at a time in this process: a sweep asked for while
  // another runs starts when that one ends, and asking again for one that is
  // already waiting joins it instead of queueing another.
  sweep(orgId?: string): Promise<void> {
    const key = orgId || '*';
    const waiting = this._waiting.get(key);
    if (waiting) {
      return waiting;
    }
    const next = (this._running || Promise.resolve()).then(() => {
      this._waiting.delete(key);
      return this.run(orgId);
    });
    this._waiting.set(key, next);
    this._running = next;
    return next;
  }

  private async run(orgId?: string) {
    const started = new Date();
    try {
      if (!orgId) {
        await this.sweepOrganisations();
      }
      await this.sweepChannels(orgId);
      if (!orgId) {
        await this.sweepFiles(started);
      }
    } catch (e) {
      this._logger.error(`Erasure sweep failed: ${(e as Error)?.message}`);
    }
  }

  async sweepOrganisations() {
    let erased = 0;
    for (let skip = 0; ; ) {
      const page = await this._repository.deletedOrganisations(skip);
      if (!page.length) {
        break;
      }
      const done = await this._repository.lastErased(
        'organisation',
        page.map((org) => org.id)
      );
      for (const org of page.filter((item) => !done.has(item.id))) {
        if (await this.eraseOrganisation(org.id)) {
          erased++;
        }
      }
      skip += page.length;
    }
    if (erased) {
      this._logger.log(`Erased ${erased} deleted organisation(s)`);
    }
    return erased;
  }

  async sweepChannels(orgId?: string) {
    let erased = 0;
    for (let skip = 0; ; ) {
      const page = await this._repository.deletedChannels(skip, orgId);
      if (!page.length) {
        break;
      }
      const done = await this._repository.lastErased(
        'channel',
        page.map((channel) => channel.id)
      );
      // a channel connected again and disconnected again needs erasing again,
      // and so does one erased before its name and account id were
      const pending = page.filter((item) => {
        const erasedAt = done.get(item.id);
        return (
          !erasedAt ||
          (!!item.deletedAt && item.deletedAt > erasedAt) ||
          !isErasedChannel(item.internalId)
        );
      });
      for (const channel of pending) {
        try {
          if (await this.eraseChannel(channel.organizationId, channel.id)) {
            await this._repository.recordErasure(
              'channel',
              channel.organizationId,
              channel.id
            );
            erased++;
          }
        } catch (e) {
          this._logger.error(
            `Could not erase channel=${channel.id} org=${channel.organizationId}: ${(e as Error)?.message}`
          );
        }
      }
      skip += page.length;
    }
    if (erased) {
      this._logger.log(`Erased ${erased} disconnected channel(s)`);
    }
    return erased;
  }

  // Removes a file from storage. One that can't be removed just now is written
  // down and tried again by later sweeps, so the caller can forget it: false
  // then. Only throws when it couldn't be written down either.
  async removeFile(
    orgId: string,
    path: string,
    storage = UploadFactory.createStorage()
  ) {
    try {
      await storage.removeFile(path);
    } catch (e) {
      // local storage says so when a file is already gone; the cloud doesn't mind
      if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        await this._repository.fileNotRemoved(orgId, path);
        return false;
      }
    }
    return true;
  }

  // The files written down before this sweep started. One that something else
  // uses by now is left where it is.
  async sweepFiles(started = new Date()) {
    const storage = UploadFactory.createStorage();
    let removed = 0;
    let failedInARow = 0;
    while (failedInARow < STORAGE_DOWN_AFTER) {
      const page = await this._repository.filesToRemove(started);
      if (!page.length) {
        break;
      }
      const shared = new Map<string, Set<string>>();
      for (const orgId of new Set(page.map((file) => file.organizationId))) {
        const paths = page.filter((file) => file.organizationId === orgId).map((file) => file.path);
        shared.set(orgId, await this._repository.filesUsedElsewhere(orgId, paths));
      }
      for (const { id, organizationId, path } of page) {
        const inUse =
          shared.get(organizationId)?.has(path) ||
          (await this._repository.pictureInUse(organizationId, undefined, path));
        if (!inUse) {
          if (!(await this.removeFile(organizationId, path, storage))) {
            if (++failedInARow === STORAGE_DOWN_AFTER) {
              break;
            }
            continue;
          }
          failedInARow = 0;
          removed++;
        }
        await this._repository.fileRemoved(organizationId, id);
      }
    }
    if (removed) {
      this._logger.log(`Removed ${removed} stored file(s) that couldn't be removed before`);
    }
    const left = await this._repository.filesLeft();
    if (left._count) {
      this._logger.error(
        `${left._count} stored file(s) still to be removed, the oldest since ${left._min.createdAt?.toISOString()}`
      );
    }
    return removed;
  }

  // The stored picture is removed before the row is scrubbed, so if the scrub
  // fails the next sweep still knows where it was. A channel that is already
  // erased is only recorded.
  private async eraseChannel(orgId: string, channelId: string) {
    const channel = await this._repository.disconnectedChannel(orgId, channelId);
    if (!channel) {
      return false;
    }
    if (isErasedChannel(channel.internalId)) {
      return true;
    }
    await this.removeChannelPicture(orgId, channelId, channel.picture);
    await this._repository.eraseChannel(orgId, channelId, channel);
    return true;
  }

  private async eraseOrganisation(orgId: string) {
    try {
      // never touch an organisation that is still in use
      if (!(await this._repository.isDeletedOrganisation(orgId))) {
        return false;
      }
      await this.removeFiles(orgId);
      await this._repository.eraseOrganisation(orgId);
      await this._repository.recordErasure('organisation', orgId, orgId);
      return true;
    } catch (e) {
      this._logger.error(
        `Could not erase organisation=${orgId}: ${(e as Error)?.message}`
      );
      return false;
    }
  }

  // The copy of the channel's picture we stored when it was connected. Only a
  // file of our storage is removed, never one something else in this or any
  // other organisation still uses, and one that can't be removed is left to a
  // later sweep.
  private async removeChannelPicture(
    orgId: string,
    channelId: string,
    picture: string | null
  ) {
    if (!picture) {
      return;
    }
    const storage = UploadFactory.createStorage();
    if (
      !storage.isStoredUrl(picture) ||
      !isOurStoredFile(picture) ||
      (await this._repository.pictureInUse(orgId, channelId, picture)) ||
      (await this._repository.filesUsedElsewhere(orgId, [picture])).has(picture)
    ) {
      return;
    }
    if (!(await this.removeFile(orgId, picture, storage))) {
      this._logger.warn(
        `channel=${channelId} org=${orgId}: its stored picture could not be removed, trying again later`
      );
    }
  }

  // A file that can't be removed is left to a later sweep and doesn't stop the
  // rest: the rows that point at it are scrubbed either way. A file another
  // organisation also points at stays.
  private async removeFiles(orgId: string) {
    const files = await this._repository.storedFiles(orgId);
    if (!files.length) {
      return;
    }
    const storage = UploadFactory.createStorage();
    const ours = files.filter(isOurStoredFile);
    const shared = await this._repository.filesUsedElsewhere(orgId, ours);
    let failed = 0;
    for (const file of ours.filter((path) => !shared.has(path))) {
      if (!(await this.removeFile(orgId, file, storage))) {
        failed++;
      }
    }
    if (failed) {
      this._logger.warn(
        `org=${orgId}: ${failed} of ${files.length} stored file(s) could not be removed, trying again later`
      );
    }
  }
}
