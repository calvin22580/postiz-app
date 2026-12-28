// OURS: turns pages into words outside the app's own thread, because a big
// page can take seconds and everyone using the app would wait for it. One page
// at a time, in a single thread for the whole app. It is stopped when a page
// takes too long or too much memory, and when there is nothing to do.
import { Logger } from '@nestjs/common';
import { existsSync } from 'fs';
import { join } from 'path';
import { Worker } from 'worker_threads';
import { CleanedPage, cleanHtml, CleanOptions } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
// This import is also what puts the thread's file in the build.
import type { CleanAnswer, PageToClean } from '@gitroom/nestjs-libraries/ours/crawler/page.cleaner.worker';

// Only there once the app is built. Tests and scripts do without it.
const WORKER_FILE = join(__dirname, 'page.cleaner.worker.js');
const LIMIT_MS = 20_000;
// Not for a thread of an app that was itself started with
// --max-old-space-size: Node then gives the thread that limit instead.
const MEMORY_MB = 512;
const IDLE_MS = 60_000;

export const TOO_MUCH = 'too much to read';

export class PageCleaner {
  private _logger = new Logger(PageCleaner.name);
  private _worker: Worker | null = null;
  private _turn: Promise<unknown> = Promise.resolve();
  private _idle?: NodeJS.Timeout;

  constructor(private _file = WORKER_FILE, private _limitMs = LIMIT_MS, private _idleMs = IDLE_MS) {
    if (process.env.NODE_ENV === 'production' && !existsSync(_file)) {
      this._logger.error(`${_file} is missing, so everyone waits while a page is read`);
    }
  }

  // waited: how long other pages went before this one
  async clean(html: string, url: string, options: CleanOptions = {}, waited?: (ms: number) => void): Promise<CleanedPage> {
    if (!existsSync(this._file)) return cleanHtml(html, url, options);
    const since = Date.now();
    const page = this._turn.then(() => {
      waited?.(Date.now() - since);
      return this.ask({ html, url, options });
    });
    this._turn = page.catch(() => undefined);
    return page;
  }

  private ask(page: PageToClean) {
    clearTimeout(this._idle);
    const worker = (this._worker ??= this.start());
    return new Promise<CleanedPage>((resolve, reject) => {
      const answered = (answer: CleanAnswer) => {
        finish();
        this._idle = setTimeout(() => this.stop(), this._idleMs).unref();
        if ('page' in answer) resolve(answer.page);
        else reject(new Error(answer.error));
      };
      const gaveUp = () => {
        finish();
        this.stop();
        reject(new Error(TOO_MUCH));
      };
      const finish = () => {
        clearTimeout(timer);
        worker.off('message', answered).off('exit', gaveUp);
      };
      const timer = setTimeout(gaveUp, this._limitMs);
      worker.on('message', answered).on('exit', gaveUp);
      worker.postMessage(page);
    });
  }

  private start() {
    const worker = new Worker(this._file, { resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB } });
    // "exit" follows and the page is given up. Without this line an error in
    // the thread would end the app too.
    worker.on('error', (e: Error) => this._logger.warn(`Stopped reading a page: ${e.message}`));
    worker.once('exit', () => {
      if (this._worker === worker) this._worker = null;
    });
    // the app can stop without waiting for it
    worker.unref();
    return worker;
  }

  private stop() {
    const worker = this._worker;
    this._worker = null;
    void worker?.terminate();
  }
}
