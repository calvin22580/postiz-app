// OURS (2026-12-22): builds a copy of the site for the specs: as it is while
// accounts are by invitation, as it is once sign-up opens, or the live one.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll } from 'vitest';

export const PUBLIC = join(__dirname, '..', 'public');

export function site(signUp?: 'open' | 'invitation', plans?: 'one' | 'all', trialPosts?: number, photos?: 'on' | 'off', list?: 'on' | 'off', freeTry?: 'on') {
  const out = mkdtempSync(join(tmpdir(), 'kanosena-site-'));
  // Leave out the built pages, so the specs fail on a page the build no longer writes.
  cpSync(PUBLIC, out, { recursive: true, filter: (file) => basename(file) !== 'index.html' });
  execFileSync(process.execPath, [join(__dirname, '..', 'build-pages.mjs'), ...(signUp ? ['--sign-up', signUp] : []), ...(plans ? ['--plans', plans] : []), ...(trialPosts === undefined ? [] : ['--trial-posts', String(trialPosts)]), ...(photos ? ['--photos', photos] : []), ...(list ? ['--list', list] : []), ...(freeTry ? ['--free-try', freeTry] : []), '--out', out]);
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  return out;
}
