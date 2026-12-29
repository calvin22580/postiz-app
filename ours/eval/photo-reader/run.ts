// OURS: a hands-off month, the photo reader. Shows it a folder of photos and
// writes down what it said about each, for a person to hold against the
// photo. It calls the real reader (the same prompt, schema, model and small
// copy as the app). A file whose name starts with a reason ("private--letter.jpg")
// should be left out for that reason, and any other should be used.
// How to run, and what it costs: ours/eval/README.md.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createPhotoReader } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { forReading } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PHOTO_LEFT_OUT, PHOTOS_READ_AT_ONCE } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { PhotoReaderError } from '@gitroom/nestjs-libraries/ours/photos/readers/photo.reader';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const folder = arg('photos', '');
if (!folder) {
  console.error('Say which folder of photos to read: --photos <folder>');
  process.exit(1);
}
const files = readdirSync(folder).filter((f) => /\.jpe?g$/i.test(f)).sort();
if (!files.length) {
  console.error(`No JPEG photos in ${folder}`);
  process.exit(1);
}
const expected = (file: string) => PHOTO_LEFT_OUT.find((l) => file.startsWith(`${l.key}--`))?.key || 'used';

// run from the repo root (run.sh does)
const runDir = path.join(arg('out', path.join(process.cwd(), 'ours/eval/photo-reader/runs')), new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(runDir, { recursive: true });

// models we have no price for, so the total never looks complete without them
const unpriced = new Set<string>();
const cost = (usages: AiCallUsage[]) =>
  usages.reduce((sum, u) => {
    const usd = costUsd(u.model, u);
    if (usd === null) unpriced.add(u.model);
    return sum + (usd || 0);
  }, 0);

(async () => {
  const reader = createPhotoReader();
  const rows: { file: string; expect: string; got: string; shows: string; seconds: number; model: string; costUsd: number }[] = [];
  for (let i = 0; i < files.length; i += PHOTOS_READ_AT_ONCE) {
    rows.push(
      ...(await Promise.all(
        files.slice(i, i + PHOTOS_READ_AT_ONCE).map(async (file) => {
          const at = Date.now();
          const row = (got: string, shows: string, usages: AiCallUsage[]) => ({
            file, expect: expected(file), got, shows, seconds: (Date.now() - at) / 1000, model: usages.map((u) => u.model).join(', '), costUsd: cost(usages),
          });
          try {
            const { shows, leftOut, usages } = await reader.read(await forReading(readFileSync(path.join(folder, file))));
            return row(leftOut || 'used', shows, usages);
          } catch (e) {
            return row('error', (e as Error).message, e instanceof PhotoReaderError ? e.usages : []);
          }
        })
      ))
    );
  }

  const wrong = rows.filter((r) => r.got !== r.expect);
  const total = rows.reduce((sum, r) => sum + r.costUsd, 0);
  const summary =
    `# Photo reader\n\nReader: ${reader.name}, ${rows.length} photos.\n\n` +
    `| | |\n| --- | --- |\n` +
    `| Used and left out as expected | ${rows.length - wrong.length} of ${rows.length} |\n` +
    `| Slowest (seconds) | ${Math.max(0, ...rows.map((r) => r.seconds)).toFixed(1)} |\n` +
    `| Cost (USD) | ${total.toFixed(4)}${unpriced.size ? `, without ${[...unpriced].join(', ')}, which we have no price for` : ''} |\n\n` +
    `| Photo | Expected | Got | What it says is in it | Words | Model |\n| --- | --- | --- | --- | --- | --- |\n` +
    rows.map((r) => `| ${r.file} | ${r.expect} | ${r.got} | ${r.shows.replace(/\|/g, '/')} | ${r.shows.split(/\s+/).filter(Boolean).length} | ${r.model} |`).join('\n') +
    '\n';
  writeFileSync(path.join(runDir, 'results.json'), JSON.stringify(rows, null, 2));
  writeFileSync(path.join(runDir, 'summary.md'), summary);
  console.log(summary);
  console.log(`Results in ${runDir}`);
  if (reader.name !== 'demo' && wrong.length) process.exit(1);
})();
