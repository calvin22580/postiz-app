// OURS (2026-12-27): adds a picture to the media library from its web link.
// The owner's link is untrusted: only public web addresses are fetched, every
// redirect included, and what comes back is kept only if it's a picture. It is
// saved again as a JPEG, so its location and camera details are left behind.
// Off unless OURS_PICTURE_LINKS=true.
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { assertPublicUrl, crawlerAllowsPrivate, normaliseWebsiteUrl, UnsafeUrlError } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { crawlerUserAgent } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { PictureLinkDto } from '@gitroom/nestjs-libraries/ours/media/dtos/picture.link.dto';
import { PHOTO_MIN_SIDE } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { cleanUpload, PhotoImageError } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PhotoStorage } from '@gitroom/nestjs-libraries/ours/photos/photo.storage';

export const pictureLinksOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_PICTURE_LINKS === 'true';

const MAX_MB = 20;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const TIMEOUT_MS = 20_000;

const BUSINESS_SWITCHED =
  'You’ve switched to another business since this page opened. Reload the page, then try again. Nothing was added.';
const NOT_OPENED = 'We couldn’t open that link. Check that it opens in a private browser window, without signing in.';
const A_PAGE = 'That link opens a web page, not a picture. Open the picture by itself, copy its address and paste that instead.';
const NOT_A_PICTURE = 'We can only add JPG, PNG and WebP pictures from a link.';
const TOO_BIG = `That picture is too big. Use one under ${MAX_MB} MB.`;
const TOO_SMALL = `That picture is too small to post well. Use one at least ${PHOTO_MIN_SIDE} pixels on its shortest side.`;

const refuse = (message: string): never => {
  throw new HttpException(message, 400);
};

// What the library calls it: "van-outside.jpg", from the end of the link.
export const pictureName = (url: URL) => {
  let last = url.pathname.split('/').pop() || '';
  try {
    last = decodeURIComponent(last);
  } catch {
    // a stray % is part of the name
  }
  const name = last.replace(/\.[^.]*$/, '').replace(/[\\/\p{Cc}]/gu, '').trim().slice(0, 100);
  return `${name || url.hostname}.jpg`;
};

@Injectable()
export class PictureLinkService {
  private _logger = new Logger(PictureLinkService.name);

  constructor(
    private _mediaService: MediaService,
    private _photoStorage: PhotoStorage
  ) {}

  // The media library asks this each time it opens, so it reads nothing.
  status() {
    return { on: pictureLinksOn() };
  }

  async add(orgId: string, body: PictureLinkDto) {
    if (!pictureLinksOn()) {
      throw new HttpException('Not found', HttpStatus.NOT_FOUND);
    }
    if (body.organizationId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    const url = await this.publicUrl(body.url);
    const picture = await this.clean(await this.download(url));
    const path = await this._photoStorage.store(picture.jpeg);
    try {
      return await this._mediaService.saveFile(orgId, path.split('/').pop()!, path, pictureName(url));
    } catch (e) {
      // no row points at the file: don't leave it in storage
      await this._photoStorage.remove(path);
      throw e;
    }
  }

  private async publicUrl(raw: string) {
    try {
      const url = normaliseWebsiteUrl(raw);
      await assertPublicUrl(url);
      return url;
    } catch (e) {
      if (e instanceof UnsafeUrlError) return refuse(e.message);
      throw e;
    }
  }

  private async download(url: URL) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'user-agent': crawlerUserAgent(), accept: 'image/jpeg,image/png,image/webp' },
        // checks the address of every connection, redirects included
        dispatcher: crawlerAllowsPrivate() ? undefined : ssrfSafeDispatcher,
      } as RequestInit);
      if (!res.ok || !res.body) {
        await res.body?.cancel();
        return refuse(NOT_OPENED);
      }
      if (/html/i.test(res.headers.get('content-type') || '')) {
        await res.body.cancel();
        return refuse(A_PAGE);
      }
      return await this.read(res.body);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      this._logger.warn(`Could not fetch a picture from ${url.hostname}: ${(e as Error)?.message}`);
      return refuse(NOT_OPENED);
    }
  }

  // The size a server gives can be missing or wrong, so the bytes are counted.
  private async read(body: ReadableStream<Uint8Array>) {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return refuse(TOO_BIG);
      }
      chunks.push(value);
    }
  }

  private async clean(file: Buffer) {
    try {
      return await cleanUpload(file);
    } catch (e) {
      return refuse(e instanceof PhotoImageError && e.message.startsWith('too small') ? TOO_SMALL : NOT_A_PICTURE);
    }
  }
}
