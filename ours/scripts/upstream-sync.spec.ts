// OURS (2026-12-19): the sync helper on small throwaway repositories with an
// "upstream" tag and a fork branch, using real git (no network).
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// plain .mjs helper (ours/scripts has no TypeScript build)
import { readRegister, registerProblems, SCHEMA, trialMerge } from './upstream-sync.mjs';

const repos: string[] = [];
afterEach(() => repos.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, encoding: 'utf8' });

const write = (cwd: string, file: string, text: string) => {
  mkdirSync(dirname(join(cwd, file)), { recursive: true });
  writeFileSync(join(cwd, file), text);
};

const UPSTREAM_SCHEMA = 'model Post {\n  id String @id\n}\n';
const OUR_BLOCK = '\n// =====\n// OURS (2026-11-15): our models. Keep this block LAST.\n// =====\nmodel OursThing {\n  id String @id\n}\n';

const register = (tag: string, commit: string, rows: string[], unmarked: string[] = []) => `# UPSTREAM_PATCHES.md

Based on upstream release: **${tag}** (commit ${commit.slice(0, 8)}, tagged 01/12/2026).

## Current patches

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
${rows.map((file) => `| \`${file}\` | 01/12/2026 | 01/12/2026 | A patch. |`).join('\n')}

## Files that cannot carry a marker

${unmarked.map((file) => `- \`${file}\``).join('\n')}

## History

- \`gone.ts\` matched upstream again on 02/12/2026.
`;

// v1 upstream, then a fork that patches app.ts and appends our schema block.
function fixture(upstreamFiles: Record<string, string> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'kanosena-sync-'));
  repos.push(cwd);
  git(cwd, 'init', '-q', '-b', 'main');
  Object.entries(upstreamFiles).forEach(([file, text]) => write(cwd, file, text));
  write(cwd, 'app.ts', 'export const a = 1;\n');
  write(cwd, 'other.ts', 'export const b = 1;\n');
  write(cwd, SCHEMA, UPSTREAM_SCHEMA);
  write(cwd, 'apps/orchestrator/src/workflows/post.workflow.v1.ts', 'export const v1 = 1;\n');
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'upstream v1');
  git(cwd, 'tag', 'v1.0.0');
  const commit = git(cwd, 'rev-parse', 'HEAD').trim();

  write(cwd, 'app.ts', 'export const a = 2; // OURS (2026-12-01): ours\n');
  appendFileSync(join(cwd, SCHEMA), OUR_BLOCK);
  write(cwd, 'UPSTREAM_PATCHES.md', register('v1.0.0', commit, ['app.ts', SCHEMA]));
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'fork');
  return { cwd, commit };
}

// v2 upstream: edits app.ts and other.ts, a new workflow version, a new model
// at the end of the schema and a new root file.
function release(cwd: string) {
  git(cwd, 'checkout', '-q', '-b', 'upstream', 'v1.0.0');
  write(cwd, 'app.ts', 'export const a = 3;\n');
  write(cwd, 'other.ts', 'export const b = 2;\n');
  write(cwd, 'apps/orchestrator/src/workflows/post.workflow.v2.ts', 'export const v2 = 1;\n');
  write(cwd, SCHEMA, UPSTREAM_SCHEMA.replace('id String @id', 'id String @id\n  note String?') + '\nmodel Note {\n  id String @id\n}\n');
  write(cwd, 'railway.toml', '[build]\n');
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'upstream v2');
  git(cwd, 'tag', 'v2.0.0');
  git(cwd, 'checkout', '-q', 'main');
}

describe('readRegister', () => {
  it('reads the baseline, the current rows and the unmarked files, not the history', () => {
    expect(readRegister(register('v1.2.3', 'abcdef0123', ['a.ts', 'b/c.tsx'], ['logo.png']))).toEqual({
      tag: 'v1.2.3', commit: 'abcdef01', files: ['a.ts', 'b/c.tsx'], unmarked: ['logo.png'],
    });
    expect(() => readRegister('# No baseline here')).toThrow('does not name its baseline release');
  });
});

describe('registerProblems', () => {
  it('accepts a register that matches the tag', () => {
    expect(registerProblems(fixture().cwd).problems).toEqual([]);
  });

  it('names a changed file without a row, a row for an unchanged file and a duplicate row', () => {
    const { cwd, commit } = fixture();
    write(cwd, 'other.ts', 'export const b = 9; // OURS (2026-12-02): ours\n');
    write(cwd, 'UPSTREAM_PATCHES.md', register('v1.0.0', commit, [SCHEMA, SCHEMA, 'gone.ts']));
    expect(registerProblems(cwd).problems).toEqual([
      `${SCHEMA}: more than one current row (keep one row per file)`,
      'app.ts: differs from v1.0.0 but has no row',
      'other.ts: differs from v1.0.0 but has no row',
      'gone.ts: has a row but matches v1.0.0 (move it to the history)',
    ]);
  });

  it('requires a dated marker unless the file is listed as unable to carry one', () => {
    const { cwd, commit } = fixture({ 'logo.png': 'upstream logo' });
    write(cwd, 'app.ts', 'export const a = 2; // OURS: undated\n');
    write(cwd, 'logo.png', 'our logo');
    const rows = ['app.ts', SCHEMA, 'logo.png'];
    write(cwd, 'UPSTREAM_PATCHES.md', register('v1.0.0', commit, rows, ['logo.png', 'missing.ico']));
    expect(registerProblems(cwd).problems).toEqual([
      'missing.ico: listed as unable to carry a marker but has no current row',
      'app.ts: no dated "OURS (YYYY-MM-DD)" marker',
    ]);
  });

  it('keeps our schema models in one block after upstream, named Ours…', () => {
    const { cwd } = fixture();
    appendFileSync(join(cwd, SCHEMA), 'model Extra {\n  id String @id\n}\n');
    expect(registerProblems(cwd).problems).toEqual([`${SCHEMA}: model Extra in our block must be named Ours…`]);
    write(cwd, SCHEMA, UPSTREAM_SCHEMA.replace('id String', 'id  String') + OUR_BLOCK);
    expect(registerProblems(cwd).problems).toEqual([
      `${SCHEMA}: upstream's part changed; only our block at the end may differ`,
    ]);
    write(cwd, SCHEMA, UPSTREAM_SCHEMA + '\n// ====\n// OURS: our models\nmodel OursThing {\n  id String @id\n}\n');
    expect(registerProblems(cwd).problems).toEqual([
      `${SCHEMA}: no dated "OURS (YYYY-MM-DD)" marker`,
      `${SCHEMA}: our block must start with its "// ====" OURS banner`,
    ]);
  });

  it('notices a tag that moved, and skips when the tag is not fetched', () => {
    const { cwd, commit } = fixture();
    write(cwd, 'UPSTREAM_PATCHES.md', register('v1.0.0', 'deadbeef', ['app.ts', SCHEMA]));
    expect(registerProblems(cwd).problems).toEqual([`v1.0.0 is ${commit.slice(0, 8)} here, but UPSTREAM_PATCHES.md says deadbeef`]);
    write(cwd, 'UPSTREAM_PATCHES.md', register('v9.9.9', commit, ['app.ts', SCHEMA]));
    expect(registerProblems(cwd)).toMatchObject({
      skipped: 'upstream tag v9.9.9 is not fetched here (git fetch upstream --tags)',
    });
  });
});

describe('trialMerge', () => {
  it('sorts conflicts by the register and lists workflows, schema and build changes', () => {
    const { cwd } = fixture();
    release(cwd);
    const before = git(cwd, 'rev-parse', 'HEAD');
    expect(trialMerge(cwd, 'v2.0.0')).toEqual({
      tag: 'v1.0.0',
      target: 'v2.0.0',
      commits: 1,
      registerProblems: [],
      // both sides added to the end of the schema, and git merges this one
      // without a conflict (upstream's model lands above our block). If a
      // merge ever puts upstream's text after our block, upstream-patches.spec.ts refuses it.
      expected: ['app.ts'],
      unexpected: [],
      workflows: [{ status: 'A', file: 'apps/orchestrator/src/workflows/post.workflow.v2.ts' }],
      schema: { changed: true, added: 5, removed: 0, touched: ['Post'], created: ['Note'] },
      build: [{ status: 'A', file: 'railway.toml' }],
    });
    // read-only: nothing in the checkout moved
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(cwd, 'status', '--porcelain')).toBe('');
  });

  it('flags a conflict in a file the register does not list (the additive-only rule was broken)', () => {
    const { cwd, commit } = fixture();
    write(cwd, 'other.ts', 'export const b = 7; // OURS (2026-12-02): unlogged\n');
    git(cwd, 'commit', '-q', '-am', 'unlogged patch');
    release(cwd);
    const report = trialMerge(cwd, 'v2.0.0');
    expect(report.unexpected).toEqual(['other.ts']);
    expect(report.registerProblems).toEqual(['other.ts: differs from v1.0.0 but has no row']);
    expect(readFileSync(join(cwd, 'UPSTREAM_PATCHES.md'), 'utf8')).toContain(commit.slice(0, 8));
  });

  it('refuses a release that has not been fetched', () => {
    expect(() => trialMerge(fixture().cwd, 'v3.0.0')).toThrow('v3.0.0 is not here (git fetch upstream --tags)');
  });
});
