// OURS (2026-12-22): builds a copy of the site for the specs: as it is while
// accounts are by invitation, as it is once sign-up opens, or the live one.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

export const PUBLIC = join(__dirname, '..', 'public');

export function site(signUp?: 'open' | 'invitation') {
  const out = mkdtempSync(join(tmpdir(), 'kanosena-site-'));
  cpSync(PUBLIC, out, { recursive: true });
  execFileSync(process.execPath, [join(__dirname, '..', 'build-pages.mjs'), ...(signUp ? ['--sign-up', signUp] : []), '--out', out]);
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  return out;
}
