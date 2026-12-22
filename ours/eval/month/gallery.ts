// OURS: draws every picture and video of a month a run saved, and a page to
// look through it the way its owner would. Free: no AI is called.
//   ours/eval/month/run.sh gallery ours/eval/month/runs/<time>-code/the-crooked-marrow.json --colour "#6B3F2A"
// --photos <folder>: the owner's photos, named <photo id>.jpg
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isCaptionPlatform, longDate } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { DEFAULT_BRAND_COLOUR, GRAPHIC_SIZES } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { dateOfDay, monthPlatform } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { readMonth } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { ideaPicture, ideaVideo } from '@gitroom/nestjs-libraries/ours/month/month.media';

const arg = (name: string, fallback = '') => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

(async () => {
  const file = path.resolve(process.argv[2]);
  const { input, output } = JSON.parse(readFileSync(file, 'utf8'));
  const month = readMonth(output.month, input);
  const name = input.facts.find((f: { field: string }) => f.field === 'businessName')?.value || path.basename(file, '.json');
  const brand = { name, colour: arg('colour', DEFAULT_BRAND_COLOUR) };
  const photoDir = arg('photos');
  const photos = new Map<string, Buffer>(
    photoDir && existsSync(photoDir)
      ? readdirSync(photoDir).map((f) => [path.parse(f).name, readFileSync(path.join(photoDir, f))])
      : []
  );
  const dir = file.replace(/\.json$/, '-gallery');
  mkdirSync(dir, { recursive: true });

  const days: string[] = [];
  for (const idea of month.ideas) {
    const media: string[] = [];
    const sizes = new Map(
      idea.posts.filter((p) => isCaptionPlatform(p.platform)).map((p) => {
        const size = GRAPHIC_SIZES[p.platform as keyof typeof GRAPHIC_SIZES];
        return [`${size.width}x${size.height}`, size];
      })
    );
    for (const [key, size] of sizes) {
      const picture = await ideaPicture({ month, idea, brand, photos, ...size });
      if (!picture) continue;
      writeFileSync(path.join(dir, `${idea.id}-${key}.png`), picture);
      if (!media.length) media.push(`<img src="${idea.id}-${key}.png" alt="${html(idea.picture!.words)}">`);
    }
    const video = await ideaVideo({ month, idea, brand, photos });
    if (video) {
      writeFileSync(path.join(dir, `${idea.id}.mp4`), video);
      media.push(`<video src="${idea.id}.mp4" controls muted playsinline preload="metadata"></video>`);
    }
    console.log(`${idea.id}: ${media.length ? (video ? 'video' : 'picture') : 'words only'}`);
    days.push(
      `<article><h2>${longDate(dateOfDay(input.from, idea.day))}</h2>${media.join('')}` +
        idea.posts.map((p) => `<h3>${monthPlatform(p.platform)!.label}, ${monthPlatform(p.platform)!.time}</h3><p>${html(p.text).replace(/\n/g, '<br>')}</p>`).join('') +
        `</article>`
    );
  }
  writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(name)}</title>
<style>body{font:16px/1.5 system-ui;margin:0;background:#eceae4;color:#14181c}header,main{max-width:1240px;margin:auto;padding:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:24px;align-items:start}article{background:#fff;border-radius:14px;padding:18px}h1{margin:0}h2{font-size:16px;margin:0 0 12px}h3{font-size:13px;color:#59636b;margin:16px 0 4px}p{margin:0}img,video{width:100%;border-radius:8px;display:block}</style>
<header><h1>${html(name)}</h1><p>A sample month for a made-up business. Nothing here has been posted.</p></header><main>${days.join('\n')}</main></html>`
  );
  console.log(`Written to ${dir}`);
})();
