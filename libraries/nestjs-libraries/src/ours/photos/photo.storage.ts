// OURS: photo touch-ups. Photos are files in upstream's storage (local
// folder or R2), like the media library, and the database keeps their public
// paths. A touch-up or a post needs the bytes again, so this reads back only
// files our own storage holds, the same way upstream's LocalStorage resolves
// a path when it removes a file.
import { Injectable, Logger } from '@nestjs/common';
import { readFile, stat } from 'fs/promises';
import { resolve, sep } from 'path';
import { UploadFactory } from '@gitroom/nestjs-libraries/upload/upload.factory';
import { ErasureService } from '@gitroom/nestjs-libraries/ours/erasure/erasure.service';

// larger than any photo we store (a 2048 px JPEG, or a 4K touch-up)
const MAX_READ_BYTES = 40 * 1024 * 1024;

@Injectable()
export class PhotoStorage {
  private _logger = new Logger(PhotoStorage.name);
  private _storage = UploadFactory.createStorage();

  constructor(private _erasureService: ErasureService) {}

  // a public path, as uploadSimple returns it
  store(jpeg: Buffer) {
    return this._storage.uploadSimple('data:image/jpeg;base64,' + jpeg.toString('base64'));
  }

  async read(path: string): Promise<Buffer> {
    if (!this._storage.isStoredUrl(path)) {
      throw new Error('not a file in our storage');
    }
    if ((process.env.STORAGE_PROVIDER || 'local') === 'local') {
      const publicPrefix = process.env.FRONTEND_URL + '/uploads';
      const base = resolve(String(process.env.UPLOAD_DIRECTORY));
      const localPath = resolve(String(process.env.UPLOAD_DIRECTORY) + path.slice(publicPrefix.length));
      if (!localPath.startsWith(base + sep)) {
        throw new Error('unsafe file path');
      }
      if ((await stat(localPath)).size > MAX_READ_BYTES) {
        throw new Error('stored file too large');
      }
      return readFile(localPath);
    }
    const res = await fetch(path, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      throw new Error(`storage answered ${res.status}`);
    }
    // stopped as soon as it is too large, before it fills the memory
    const chunks: Uint8Array[] = [];
    let size = Number(res.headers.get('content-length') || 0);
    if (size <= MAX_READ_BYTES) {
      size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > MAX_READ_BYTES) break;
        chunks.push(chunk);
      }
    }
    if (size > MAX_READ_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error('stored file too large');
    }
    return Buffer.concat(chunks);
  }

  // Never throws: a file that can't be removed is logged, not shown, and the
  // erasure sweep tries it again.
  async remove(orgId: string, path: string | null | undefined) {
    if (!path) return;
    try {
      if (!(await this._erasureService.removeFile(orgId, path, this._storage))) {
        this._logger.warn(`Could not remove stored photo ${path.split('/').pop()} for org=${orgId}, trying again later`);
      }
    } catch (e) {
      this._logger.error(`Could not remove stored photo ${path.split('/').pop()} for org=${orgId}: ${(e as Error)?.message}`);
    }
  }
}
