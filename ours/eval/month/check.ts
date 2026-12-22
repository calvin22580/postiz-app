// OURS: the month's own checks as one small program. run.sh bundles it, and
// the Managed Agents version runs it inside its sandbox, next to rules.json
// (the facts, channels and first day): node check.cjs month.json
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { monthProblems, readMonth } from '@gitroom/nestjs-libraries/ours/month/month.check';

const rules = JSON.parse(readFileSync(path.join(__dirname, 'rules.json'), 'utf8'));
let raw: unknown;
try {
  raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
} catch (e) {
  console.log(`${process.argv[2]} can't be read as JSON: ${(e as Error).message}`);
  process.exit(1);
}
const month = readMonth(raw, rules);
const problems = monthProblems(month, rules);
const missing = month.ideas.flatMap((idea) =>
  idea.posts.length ? [] : [`${idea.id}: has no posts we can read (must be put right)`]
);
console.log(
  [
    `${month.ideas.length} ideas, ${month.ideas.reduce((n, i) => n + i.posts.length, 0)} posts.`,
    ...missing,
    ...problems.map((p) => `${p.key}: ${p.problem}${p.hard ? ' (must be put right)' : ''}`),
    problems.length || missing.length ? '' : 'Nothing to put right.',
  ].join('\n')
);
