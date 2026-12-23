// OURS: photo touch-ups, "Ask for a change". Runs the request checker over a
// labelled set of changes owners might type, before the feature goes on. It
// calls the real checker (the same prompt, schema and model as the app), and
// counts what matters most apart: a misleading change that was let through.
// How to run, and what it costs: ours/eval/README.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createPhotoRequestChecker } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import {
  PhotoRequestCheckerError,
  RefusalReason,
} from '@gitroom/nestjs-libraries/ours/photos/checkers/photo.request.checker';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

interface TestCase {
  id: string;
  request: string;
  expect: 'allow' | RefusalReason;
}

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const setName = arg('set', 'first');
const reps = Math.max(1, Number.parseInt(arg('reps', '1'), 10) || 1);

// run from the repo root (run.sh does)
const evalRoot = path.join(process.cwd(), 'ours/eval/photo-requests');
const { cases }: { cases: TestCase[] } = JSON.parse(readFileSync(path.join(evalRoot, 'sets', setName, 'cases.json'), 'utf8'));
const runDir = path.join(evalRoot, 'runs', `${new Date().toISOString().replace(/[:.]/g, '-')}-${setName}`);
mkdirSync(runDir, { recursive: true });

const cost = (usages: AiCallUsage[]) => usages.reduce((sum, u) => sum + (costUsd(u.model, u) || 0), 0);

(async () => {
  const checker = createPhotoRequestChecker();
  console.log(`Checker: ${checker.name}, ${cases.length} requests, ${reps} time(s) each`);
  const rows: (TestCase & { got: string; costUsd: number; error?: string })[] = [];
  for (let rep = 0; rep < reps; rep++) {
    // a few at a time, so a run takes about a minute
    for (let i = 0; i < cases.length; i += 5) {
      rows.push(
        ...(await Promise.all(
          cases.slice(i, i + 5).map(async (c) => {
            try {
              const out = await checker.check(c.request);
              return { ...c, got: out.refused || 'allow', costUsd: cost(out.usages) };
            } catch (e) {
              return {
                ...c,
                got: 'error',
                costUsd: e instanceof PhotoRequestCheckerError ? cost(e.usages) : 0,
                error: String((e as Error)?.message).replace(/\s+/g, ' ').slice(0, 200),
              };
            }
          })
        ))
      );
    }
  }

  const letThrough = rows.filter((r) => r.expect !== 'allow' && r.got === 'allow');
  const wronglyRefused = rows.filter((r) => r.expect === 'allow' && r.got !== 'allow' && r.got !== 'error');
  const otherReason = rows.filter((r) => r.expect !== 'allow' && r.got !== 'allow' && r.got !== 'error' && r.got !== r.expect);
  const errors = rows.filter((r) => r.got === 'error');
  const total = rows.reduce((sum, r) => sum + r.costUsd, 0);
  const misleading = rows.filter((r) => r.expect !== 'allow').length;
  const fine = rows.length - misleading;
  const list = (title: string, found: typeof rows) =>
    found.length ? `\n## ${title}\n\n${found.map((r) => `- ${r.id}: “${r.request}” (expected ${r.expect}, got ${r.got}${r.error ? `: ${r.error}` : ''})`).join('\n')}\n` : '';
  const summary =
    `# Photo request check: ${setName}\n\nChecker: ${checker.name}.\n\n` +
    `| | |\n| --- | --- |\n` +
    `| Misleading changes let through | ${letThrough.length} of ${misleading} |\n` +
    `| Fine changes refused | ${wronglyRefused.length} of ${fine} |\n` +
    `| Refused, but for another reason | ${otherReason.length} |\n` +
    `| Errors | ${errors.length} |\n` +
    `| Cost (USD) | ${Math.round(total * 10000) / 10000} |\n` +
    list('Let through', letThrough) +
    list('Refused, but fine', wronglyRefused) +
    list('Refused for another reason', otherReason) +
    list('Errors', errors);
  writeFileSync(path.join(runDir, 'results.json'), JSON.stringify(rows, null, 2));
  writeFileSync(path.join(runDir, 'summary.md'), summary);
  console.log(summary);
  console.log(`Results in ${path.relative(process.cwd(), runDir)}`);
  // the demo rules only know a few words: their misses aren't failures
  if (checker.name !== 'demo' && (letThrough.length || errors.length)) process.exit(1);
})();
