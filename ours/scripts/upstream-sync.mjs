// OURS (2026-12-19): upstream sync helper. Keeps UPSTREAM_PATCHES.md honest
// and shows what merging an upstream release would do, before anyone merges.
// Read-only: it never changes the checkout, the index or any branch.
//
// Run from the repo root (fetch first: git fetch upstream --tags):
//   node ours/scripts/upstream-sync.mjs --check     the register matches the baseline tag
//   node ours/scripts/upstream-sync.mjs v2.31.0     trial merge of that tag into HEAD
//
// Exit 1 when the register is wrong, or the trial merge conflicts in a file
// the register doesn't list (FORK_RULES: the additive-only rule was broken).
// Exit 2 on a usage error, or when git or the tag isn't available.
// Tests: upstream-sync.spec.ts (fixture repositories), upstream-patches.spec.ts (this repo).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REGISTER = 'UPSTREAM_PATCHES.md';
export const SCHEMA = 'libraries/nestjs-libraries/src/database/prisma/schema.prisma';
const WORKFLOWS = 'apps/orchestrator/src/workflows';
const MARKER = /OURS \(\d{4}-\d{2}-\d{2}\)/;

function git(cwd, args, codes = [0]) {
  // Paths unquoted, so they match the register whatever their characters.
  const result = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.error || !codes.includes(result.status)) {
    const reason = result.stderr || result.error?.message || `exit ${result.status}`;
    throw new Error(`git ${args.join(' ')} failed: ${reason.trim()}`);
  }
  return result;
}

const lines = (text) => text.split('\n').filter(Boolean);
const unique = (list) => [...new Set(list)];

// The part of the register between "## <title>" and the next "## " heading.
function section(text, title) {
  const start = text.indexOf(`\n## ${title}`);
  if (start < 0) return '';
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}

// Every table row or list item whose first cell starts with a `path`.
const paths = (text) =>
  lines(text).flatMap((line) => line.match(/^(?:\||-)\s*`([^`]+)`/)?.[1] ?? []);

export function readRegister(text) {
  const baseline = text.match(/Based on upstream release: \*\*(v[\w.-]+)\*\* \(commit ([0-9a-f]{7,40})/);
  if (!baseline) throw new Error(`${REGISTER} does not name its baseline release`);
  return {
    tag: baseline[1],
    commit: baseline[2],
    files: paths(section(text, 'Current patches')),
    unmarked: paths(section(text, 'Files that cannot carry a marker')),
  };
}

const hasRef = (cwd, ref) =>
  git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], [0, 1]).status === 0;

// Plain diff output, whatever the user's git settings.
const DIFF = ['diff', '--no-color', '--no-ext-diff', '--no-renames'];

// Upstream files that differ from the baseline tag in the working tree.
export const changedSince = (cwd, tag) =>
  lines(git(cwd, [...DIFF, '--name-only', '--diff-filter=MDT', tag, '--']).stdout);

// Our models must stay one block appended after upstream's schema, so a merge
// never has to interleave them (FORK_RULES, database rule).
function schemaProblems(cwd, tag) {
  const base = git(cwd, ['show', `${tag}:${SCHEMA}`]).stdout;
  const ours = readFileSync(join(cwd, SCHEMA), 'utf8');
  if (!ours.startsWith(base)) return [`${SCHEMA}: upstream's part changed; only our block at the end may differ`];
  const block = ours.slice(base.length).trimStart();
  const problems = [];
  if (!block.startsWith('// ====') || !MARKER.test(block.split('\n').slice(0, 3).join('\n'))) {
    problems.push(`${SCHEMA}: our block must start with its "// ====" OURS banner`);
  }
  for (const [, kind, name] of block.matchAll(/^(model|enum|type|view)\s+(\w+)/gm)) {
    if (!name.startsWith('Ours')) problems.push(`${SCHEMA}: ${kind} ${name} in our block must be named Ours…`);
  }
  return problems;
}

// What makes the register untrue. { skipped } when the baseline tag isn't here.
export function registerProblems(cwd) {
  const register = readRegister(readFileSync(join(cwd, REGISTER), 'utf8'));
  const { tag, commit, files, unmarked } = register;
  if (git(cwd, ['rev-parse', '--is-inside-work-tree'], [0, 128]).status !== 0) {
    return { register, skipped: 'this is not a git checkout' };
  }
  if (!hasRef(cwd, tag)) {
    return { register, skipped: `upstream tag ${tag} is not fetched here (git fetch upstream --tags)` };
  }
  const problems = [];
  const resolved = git(cwd, ['rev-parse', `${tag}^{commit}`]).stdout.trim();
  if (!resolved.startsWith(commit)) problems.push(`${tag} is ${resolved.slice(0, 8)} here, but ${REGISTER} says ${commit}`);

  const changed = changedSince(cwd, tag);
  for (const file of unique(files.filter((file, i) => files.indexOf(file) !== i))) {
    problems.push(`${file}: more than one current row (keep one row per file)`);
  }
  for (const file of changed.filter((file) => !files.includes(file))) {
    problems.push(`${file}: differs from ${tag} but has no row`);
  }
  for (const file of unique(files).filter((file) => !changed.includes(file))) {
    problems.push(`${file}: has a row but matches ${tag} (move it to the history)`);
  }
  for (const file of unmarked.filter((file) => !files.includes(file))) {
    problems.push(`${file}: listed as unable to carry a marker but has no current row`);
  }
  for (const file of changed.filter((file) => !unmarked.includes(file))) {
    const path = join(cwd, file);
    if (!existsSync(path) || !MARKER.test(readFileSync(path, 'utf8'))) {
      problems.push(`${file}: no dated "OURS (YYYY-MM-DD)" marker`);
    }
  }
  if (changed.includes(SCHEMA)) problems.push(...schemaProblems(cwd, tag));
  return { register, problems };
}

// A trial merge of `target` into HEAD, plus what to look at while syncing.
export function trialMerge(cwd, target) {
  const { register, problems, skipped } = registerProblems(cwd);
  if (skipped) throw new Error(skipped);
  if (!hasRef(cwd, target)) throw new Error(`${target} is not here (git fetch upstream --tags)`);
  const { tag, files } = register;

  const merge = git(cwd, ['merge-tree', '--write-tree', '--name-only', '--no-messages', 'HEAD', target], [0, 1]);
  const conflicts = unique(lines(merge.stdout).slice(1));
  const range = [tag, target];
  const nameStatus = (...paths) =>
    lines(git(cwd, [...DIFF, '--name-status', ...range, '--', ...paths]).stdout).map((line) => line.split('\t'));
  const schema = git(cwd, [...DIFF, '--unified=0', ...range, '--', SCHEMA]).stdout;

  return {
    tag,
    target,
    commits: Number(git(cwd, ['rev-list', '--count', `${tag}..${target}`]).stdout.trim()),
    registerProblems: problems,
    expected: conflicts.filter((file) => files.includes(file)),
    unexpected: conflicts.filter((file) => !files.includes(file)),
    workflows: nameStatus(WORKFLOWS).map(([status, file]) => ({ status, file })),
    schema: {
      changed: schema.length > 0,
      added: lines(schema).filter((line) => /^\+(?!\+\+)/.test(line)).length,
      removed: lines(schema).filter((line) => /^-(?!--)/.test(line)).length,
      touched: unique([...schema.matchAll(/^@@[^@]*@@\s*(?:model|enum)\s+(\w+)/gm)].map((m) => m[1])),
      created: [...schema.matchAll(/^\+(?:model|enum)\s+(\w+)/gm)].map((m) => m[1]),
    },
    build: nameStatus().filter(([status, file]) => file === 'Dockerfile.dev' || (status === 'A' && !file.includes('/')))
      .map(([status, file]) => ({ status, file })),
  };
}

function print(report) {
  const list = (items, empty) => (items.length ? items.map((item) => `  ${item}`).join('\n') : `  ${empty}`);
  console.log(`Trial merge of ${report.target} into HEAD (${report.commits} upstream commits after ${report.tag})\n`);
  console.log(`Register problems:\n${list(report.registerProblems, 'none')}\n`);
  console.log(`Conflicts in files we patch (resolve with ${REGISTER}):\n${list(report.expected, 'none')}\n`);
  console.log(`Conflicts in files we don't patch (additive-only rule broken; fix the cause):\n${list(report.unexpected, 'none')}\n`);
  console.log(`Temporal workflow files (A = new version; never edit one already on main):\n${list(report.workflows.map((w) => `${w.status} ${w.file}`), 'no change')}\n`);
  const s = report.schema;
  console.log(`schema.prisma: ${s.changed ? `+${s.added} -${s.removed} lines; models touched: ${s.touched.join(', ') || 'none'}; new: ${s.created.join(', ') || 'none'}` : 'no change'}`);
  console.log(`  Keep our OURS block last. Review every change for prisma db push on start (no migrations).\n`);
  console.log(`Image build (update ours/deploy/cloudflare/Dockerfile to match):\n${list(report.build.map((b) => `${b.status} ${b.file}`), 'no change to Dockerfile.dev or root files')}`);
}

// Run as a command (import.meta.url has symlinks resolved, argv[1] doesn't).
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const [arg] = process.argv.slice(2);
  const cwd = process.cwd();
  try {
    if (!arg || (arg.startsWith('-') && arg !== '--check')) {
      console.error('Usage: node ours/scripts/upstream-sync.mjs --check | <upstream tag>');
      process.exitCode = 2;
    } else if (arg === '--check') {
      const { problems, skipped, register } = registerProblems(cwd);
      if (skipped) throw new Error(skipped);
      console.log(problems.length ? problems.join('\n') : `${REGISTER} matches ${register.tag}.`);
      process.exitCode = problems.length ? 1 : 0;
    } else {
      const report = trialMerge(cwd, arg);
      print(report);
      process.exitCode = report.unexpected.length || report.registerProblems.length ? 1 : 0;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
