// OURS: photo adverts. A live check of the advert maker before the feature
// goes on: each look once per photo, through the same maker
// (createAdvertMaker) and the same clean-up of the result (cleanResult) as
// AdvertService.run, with each call's cost and time. The adverts are saved
// next to the summary, so a person can look at them. With OURS_FAL_API_KEY
// set it calls fal.ai (about $0.20 a photo for the three looks that use AI);
// without it the free demo maker runs, which checks the plumbing.
//   ours/eval/adverts/run.sh --set sample
// The "sample" set is a made-up test picture drawn here (a mug on a shelf), so
// no real photo is needed or committed. A set folder with a photos/ folder of
// JPEG or PNG files uses those instead.
// Fails (exit 1) when an advert errors, so a wrong request shape shows up here
// rather than on the live site.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.service';
import { AdvertCall, AdvertMakerError } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';
import { ADVERT_LOOK_KEYS, AdvertLook } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import { cleanResult, cleanUpload } from '@gitroom/nestjs-libraries/ours/photos/photo.image';

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const setName = arg('set', 'sample')!;

// run from the repo root (run.sh does)
const evalRoot = path.join(process.cwd(), 'ours/eval/adverts');
const runDir = path.join(evalRoot, 'runs', `${new Date().toISOString().replace(/[:.]/g, '-')}-${setName}`);
mkdirSync(runDir, { recursive: true });

const BRAND_COLOUR = '#1F5F5B';

// A made-up test picture: a mug on a shelf, with space all the way around it.
const testPicture = () =>
  sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
      <rect width="1200" height="1200" fill="#8b93a1"/>
      <rect y="820" width="1200" height="380" fill="#7a634c"/>
      <rect x="430" y="500" width="300" height="340" rx="28" fill="#b3261e"/>
      <rect x="715" y="570" width="90" height="170" rx="45" fill="none" stroke="#b3261e" stroke-width="28"/>
      <rect x="480" y="610" width="200" height="90" rx="8" fill="#f4ead9"/>
    </svg>`)
  )
    .jpeg({ quality: 90 })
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
  look: AdvertLook;
  status: 'ok' | 'error';
  maker: string;
  seconds: number;
  calls: AdvertCall[];
  costUsd: number;
  error?: string;
}

(async () => {
  console.log(`Maker: ${createAdvertMaker('studio').name}`);
  const rows: Row[] = [];
  for (const photo of await photos()) {
    // as the service stores an upload: re-encoded, no metadata, at most 2048 px
    const { jpeg } = await cleanUpload(photo.bytes);
    writeFileSync(path.join(runDir, `${photo.name}.original.jpg`), jpeg);
    for (const look of ADVERT_LOOK_KEYS) {
      const started = Date.now();
      const maker = createAdvertMaker(look);
      let calls: AdvertCall[] = [];
      let error: string | undefined;
      try {
        const out = await maker.make({ look, shape: 'portrait', jpeg, brandColour: BRAND_COLOUR });
        calls = out.calls;
        writeFileSync(path.join(runDir, `${photo.name}.${look}.jpg`), (await cleanResult(out.image)).jpeg);
      } catch (e) {
        if (e instanceof AdvertMakerError) calls = e.calls;
        error = (e as Error).message;
      }
      const costUsd = calls.reduce((sum, c) => sum + c.costUsd, 0);
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      rows.push({ photo: photo.name, look, status: error ? 'error' : 'ok', maker: maker.name, seconds, calls, costUsd, error });
      console.log(`${photo.name} ${look}: ${error ? `error (${error})` : 'ok'} in ${seconds}s, $${costUsd.toFixed(4)}`);
    }
  }

  const total = rows.reduce((sum, r) => sum + r.costUsd, 0).toFixed(4);
  writeFileSync(path.join(runDir, 'results.json'), JSON.stringify(rows, null, 2));
  writeFileSync(
    path.join(runDir, 'summary.md'),
    `# Photo advert check: ${setName}\n\nThe adverts are in this run's folder.\n\n` +
      `| Photo | Look | Status | Maker | Seconds | Cost (USD) |\n| --- | --- | --- | --- | --- | --- |\n` +
      rows
        .map((r) => `| ${r.photo} | ${r.look} | ${r.status}${r.error ? `: ${r.error}` : ''} | ${r.maker} | ${r.seconds} | ${r.costUsd.toFixed(4)} |`)
        .join('\n') +
      `\n\nTotal cost: $${total}\n`
  );
  console.log(`Total cost: $${total}. Results in ${path.relative(process.cwd(), runDir)}`);
  if (rows.some((r) => r.status === 'error')) {
    console.error('An advert failed.');
    process.exit(1);
  }
})();
