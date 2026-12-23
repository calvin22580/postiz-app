// OURS: photo touch-ups. A live check of the photo editor before the
// feature goes on: each of the five touch-ups once on a test photo, through
// the same editor (createPhotoEditor) and the same clean-up of the result
// (cleanResult) as PhotoService.runEdit, with each call's tokens, cost and time.
// The touched-up photos are saved next to the summary, so a person can look
// at them. With OURS_GEMINI_API_KEY set it calls Google's Nano Banana 3
// (about $0.05 to $0.08 a touch-up); without it the free demo editor runs,
// which checks the plumbing.
//   ours/eval/photos/run.sh --set sample
// The "sample" set is a made-up test picture drawn here (a dim shelf with a
// mug and a small red box), so no real photo is needed or committed. A set
// folder with a photos/ folder of JPEG or PNG files uses those instead.
// Fails (exit 1) when a touch-up errors, so a wrong request shape shows up
// here rather than on the live site.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createPhotoEditor, UNCHANGED_MESSAGES } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { cleanResult, cleanUpload, looksUnchanged } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { PHOTO_EDIT_KEYS, PhotoEditKind } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { PhotoEditorError } from '@gitroom/nestjs-libraries/ours/photos/editors/photo.editor';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const setName = arg('set', 'sample')!;

// run from the repo root (run.sh does)
const evalRoot = path.join(process.cwd(), 'ours/eval/photos');
const runDir = path.join(evalRoot, 'runs', `${new Date().toISOString().replace(/[:.]/g, '-')}-${setName}`);
mkdirSync(runDir, { recursive: true });

// what each touch-up is asked for, as an owner would
const NOTES: Partial<Record<PhotoEditKind, string>> = {
  remove: 'the small red box on the right',
  ask: 'Blur the background a little and make the light warmer',
};
// an error row where no model ran (the photo was refused, or the call never got an answer)
const NO_MODEL = '(no model ran)';
const BACKGROUND = '#FFFFFF';

// A dim, slightly blue test picture: a shelf, a mug and a small red box.
const testPicture = () =>
  sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
      <rect width="1200" height="900" fill="#3b4250"/>
      <rect y="600" width="1200" height="300" fill="#5a4a3c"/>
      <rect x="430" y="380" width="260" height="240" rx="24" fill="#d9dde3"/>
      <rect x="680" y="430" width="70" height="120" rx="35" fill="none" stroke="#d9dde3" stroke-width="22"/>
      <rect x="880" y="520" width="110" height="90" fill="#b3261e"/>
    </svg>`)
  )
    .jpeg({ quality: 82 })
    .toBuffer();

const photos = async (): Promise<{ name: string; bytes: Buffer }[]> => {
  const dir = path.join(evalRoot, 'sets', setName, 'photos');
  if (existsSync(dir)) {
    const files = readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f));
    if (!files.length) throw new Error(`No JPEG or PNG photos in ${path.relative(process.cwd(), dir)}`);
    // the extension stays in the name as it is, so shelf.jpg, shelf.JPG and
    // shelf.png don't overwrite each other
    return files.map((f) => {
      const { name, ext } = path.parse(f);
      return { name: `${name}-${ext.slice(1)}`, bytes: readFileSync(path.join(dir, f)) };
    });
  }
  if (setName !== 'sample') throw new Error(`No photos in ${path.relative(process.cwd(), dir)}`);
  return [{ name: 'test-picture', bytes: await testPicture() }];
};

interface Row {
  photo: string;
  kind: PhotoEditKind;
  // 'unchanged': the app would tell the owner so, and not keep or count it
  status: 'ok' | 'unchanged' | 'error';
  model: string;
  seconds: number;
  size?: string;
  usage?: AiCallUsage[];
  costUsd: number;
  // a model with no price: the cost shown leaves it out
  unpriced?: boolean;
  error?: string;
}

// what the calls cost, and whether any had no known price (never shown as free)
const priced = (usages: AiCallUsage[]) => {
  const costs = usages.map((u) => costUsd(u.model, u));
  return {
    costUsd: costs.reduce<number>((sum, c) => sum + (c || 0), 0),
    ...(costs.some((c) => c === null) ? { unpriced: true } : {}),
  };
};

(async () => {
  const editor = createPhotoEditor();
  console.log(`Editor: ${editor.name}`);
  const rows: Row[] = [];
  for (const photo of await photos()) {
    // as the service stores an upload: re-encoded, no metadata, at most 2048 px
    let clean;
    try {
      clean = await cleanUpload(photo.bytes);
    } catch (e) {
      // a photo the app would refuse: recorded, and the rest of the set still runs
      for (const kind of PHOTO_EDIT_KEYS) {
        rows.push({ photo: photo.name, kind, status: 'error', model: NO_MODEL, seconds: 0, costUsd: 0, error: `not a usable photo: ${(e as Error).message}` });
      }
      console.log(`${photo.name}: not a usable photo (${(e as Error).message})`);
      continue;
    }
    writeFileSync(path.join(runDir, `${photo.name}.original.jpg`), clean.jpeg);
    for (const kind of PHOTO_EDIT_KEYS) {
      const started = Date.now();
      // kept when a later step fails, so the row still shows what was billed
      let billed: AiCallUsage[] = [];
      let model = NO_MODEL;
      try {
        const out = await editor.edit({
          kind,
          jpeg: clean.jpeg,
          width: clean.width,
          height: clean.height,
          ...(NOTES[kind] ? { note: NOTES[kind] } : {}),
          ...(kind === 'background' ? { background: BACKGROUND } : {}),
        });
        billed = out.usages;
        model = out.model;
        const result = await cleanResult(out.image, out.cutout ? BACKGROUND : '#FFFFFF');
        writeFileSync(path.join(runDir, `${photo.name}.${kind}.jpg`), result.jpeg);
        rows.push({
          photo: photo.name,
          kind,
          status:
            editor.name !== 'demo' && UNCHANGED_MESSAGES[kind] && (await looksUnchanged(clean.jpeg, result.jpeg)) ? 'unchanged' : 'ok',
          model: out.model,
          seconds: Math.round((Date.now() - started) / 100) / 10,
          size: `${result.width}x${result.height}`,
          usage: out.usages,
          ...priced(out.usages),
        });
      } catch (e) {
        const usages = e instanceof PhotoEditorError ? e.usages : billed;
        rows.push({
          photo: photo.name,
          kind,
          status: 'error',
          // the model that ran, if any: a billed failure names it in its usage
          model: usages.length ? usages[usages.length - 1].model : model,
          seconds: Math.round((Date.now() - started) / 100) / 10,
          usage: usages,
          ...priced(usages),
          error: (e as Error).message,
        });
      }
      const last = rows[rows.length - 1];
      console.log(`${photo.name} ${kind}: ${last.status}${last.error ? ` (${last.error})` : ''} in ${last.seconds}s, $${last.costUsd.toFixed(4)}${last.unpriced ? ' + unpriced calls' : ''}`);
    }
  }

  const total = rows.reduce((sum, r) => sum + r.costUsd, 0);
  const incomplete = rows.some((r) => r.unpriced);
  writeFileSync(path.join(runDir, 'results.json'), JSON.stringify(rows, null, 2));
  writeFileSync(
    path.join(runDir, 'summary.md'),
    `# Photo touch-up check: ${setName}\n\nEditor: ${editor.name}. The touched-up photos are in this run's folder.\n\n` +
      `| Photo | Touch-up | Status | Model | Seconds | Size | Cost (USD) |\n| --- | --- | --- | --- | --- | --- | --- |\n` +
      rows
        .map(
          (r) =>
            `| ${r.photo} | ${r.kind} | ${r.status}${r.error ? `: ${r.error}` : ''} | ${r.model} | ${r.seconds} | ${r.size || ''} | ${Math.round(r.costUsd * 10000) / 10000}${r.unpriced ? ' + unpriced' : ''} |`
        )
        .join('\n') +
      `\n\nTotal cost: $${Math.round(total * 10000) / 10000}${incomplete ? ' (incomplete: some calls used a model with no price)' : ''}\n`
  );
  console.log(`Total cost: $${Math.round(total * 10000) / 10000}. Results in ${path.relative(process.cwd(), runDir)}`);
  if (rows.some((r) => r.status === 'error')) {
    console.error('A touch-up failed.');
    process.exit(1);
  }
})();
