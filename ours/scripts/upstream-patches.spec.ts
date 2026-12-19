// OURS (2026-12-19): UPSTREAM_PATCHES.md must stay exactly true against the
// upstream release it names: one row per upstream file we change, each file
// with a dated OURS marker, our Prisma models in one block at the end.
// Needs the tag (git fetch upstream --tags); skips, saying why, without it.
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
// plain .mjs helper, also run by hand: node ours/scripts/upstream-sync.mjs --check
import { registerProblems } from './upstream-sync.mjs';

const result = registerProblems(join(__dirname, '..', '..'));
if (result.skipped) console.warn(`UPSTREAM_PATCHES.md check skipped: ${result.skipped}`);

describe.skipIf(!!result.skipped)(`UPSTREAM_PATCHES.md against ${result.register.tag}`, () => {
  it('lists exactly the upstream files we change, each with a dated OURS marker', () => {
    expect(result.problems).toEqual([]);
  });
});
