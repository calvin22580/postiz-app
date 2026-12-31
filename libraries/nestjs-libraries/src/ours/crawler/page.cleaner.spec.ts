import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PageCleaner } from '@gitroom/nestjs-libraries/ours/crawler/page.cleaner';

// Stands in for the built page.cleaner.worker.js: the page says what to do.
const WORKER = `
const { parentPort, threadId } = require('worker_threads');
let read = 0;
parentPort.on('message', ({ html, url, options }) => {
  if (html === 'never ends') for (;;);
  if (html === 'falls over') process.exit(1);
  if (html === 'breaks') throw new Error('broke');
  if (html === 'refuses') return parentPort.postMessage({ error: 'no words' });
  parentPort.postMessage({ page: { title: html, text: [threadId, ++read, url, !!options.ownWordsOnly].join(' ') } });
});
`;

describe('reading pages outside the app’s own thread', () => {
  let folder: string;
  let file: string;

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'page-cleaner-'));
    file = join(folder, 'worker.js');
    writeFileSync(file, WORKER);
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const url = 'https://bakery.example/';

  it('reads the page itself where the thread’s file isn’t built', async () => {
    const page = await new PageCleaner(join(folder, 'missing.js')).clean('<title>Bakery</title><p>We bake bread.</p>', url);
    expect(page).toMatchObject({ title: 'Bakery', text: 'We bake bread.' });
  });

  it('gives each caller their own page, one after another in one thread', async () => {
    const cleaner = new PageCleaner(file);
    const pages = await Promise.all([
      cleaner.clean('one', url),
      cleaner.clean('two', url, { ownWordsOnly: true }),
      cleaner.clean('three', url),
    ]);
    expect(pages.map((p) => p.title)).toEqual(['one', 'two', 'three']);
    const [thread] = pages[0].text.split(' ');
    expect(pages.map((p) => p.text)).toEqual([
      `${thread} 1 ${url} false`,
      `${thread} 2 ${url} true`,
      `${thread} 3 ${url} false`,
    ]);
  });

  it('says how long a page waited for others', async () => {
    const cleaner = new PageCleaner(file, 300);
    const waited: number[] = [];
    await Promise.allSettled(['never ends', 'next'].map((html) => cleaner.clean(html, url, {}, (ms) => waited.push(ms))));
    expect(waited).toEqual([expect.closeTo(0, -2), expect.closeTo(300, -3)]);
    expect(waited[1]).toBeGreaterThanOrEqual(290);
  });

  it.each(['never ends', 'falls over', 'breaks'])('gives up on a page that %s and reads the next one', async (html) => {
    const cleaner = new PageCleaner(file, 500);
    const [bad, next] = await Promise.allSettled([cleaner.clean(html, url), cleaner.clean('next', url)]);
    expect(bad).toMatchObject({ status: 'rejected', reason: new Error('too much to read') });
    expect(next).toMatchObject({ status: 'fulfilled', value: { title: 'next' } });
  });

  it('passes on why a page couldn’t be read, and keeps the thread', async () => {
    const cleaner = new PageCleaner(file);
    await expect(cleaner.clean('refuses', url)).rejects.toThrow('no words');
    await expect(cleaner.clean('next', url)).resolves.toMatchObject({ title: 'next' });
  });

  it('starts a new thread after a quiet spell', async () => {
    const cleaner = new PageCleaner(file, 500, 20);
    const thread = async () => (await cleaner.clean('page', url)).text.split(' ')[0];
    const first = await thread();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await thread()).not.toBe(first);
  });

  it('reads a real page in the real thread', async () => {
    // beside the packages it needs, as in the app
    const cache = resolve('node_modules/.cache');
    mkdirSync(cache, { recursive: true });
    const outDir = mkdtempSync(join(cache, 'page-cleaner-'));
    try {
      await build({
        configFile: false,
        logLevel: 'silent',
        resolve: { alias: [{ find: /^@gitroom\/nestjs-libraries\/(.*)$/, replacement: `${resolve('libraries/nestjs-libraries/src')}/$1` }] },
        build: {
          ssr: join(__dirname, 'page.cleaner.worker.ts'),
          outDir,
          rollupOptions: { output: { format: 'cjs', entryFileNames: 'worker.cjs' } },
        },
      });
      const html = '<title>Bakery</title><p>We bake bread.</p><a href="mailto:50%off@bakery.example">Write to us</a>';
      const cleaner = new PageCleaner(join(outDir, 'worker.cjs'));
      expect(await cleaner.clean(html, url)).toEqual(await new PageCleaner(join(folder, 'missing.js')).clean(html, url));
      expect((await cleaner.clean(html, url)).text).toContain('Write to us (50%off@bakery.example)');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 30_000);
});
