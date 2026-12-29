// OURS: draws every picture and video of a month a run saved, and a page to
// look through it the way its owner would. Free: no AI is called.
//   ours/eval/month/run.sh gallery ours/eval/month/runs/<time>-code/the-crooked-marrow.json --colour "#6B3F2A"
// --colour <hex>: a brand colour other than the one the month was written with
// --photos <folder>: the owner's photos, named <photo id>.jpg, or
//   <photo id>.ai.jpg for one an AI has changed, which the page then says
// --clips <folder>: short clips made from them, named <photo id>.mp4
// --label <text>: the line under the name that says what the month is
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isCaptionPlatform, longDate } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { DEFAULT_BRAND_COLOUR, GRAPHIC_SIZES, textColourOn } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { cardsOf, dateOfDay, monthPlatform, timeOfPost } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { readMonth } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { ideaPicture } from '@gitroom/nestjs-libraries/ours/month/month.card';
import { ideaVideo } from '@gitroom/nestjs-libraries/ours/month/month.video';

const arg = (name: string, fallback = '') => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

(async () => {
  const file = path.resolve(process.argv[2]);
  const { input, output } = JSON.parse(readFileSync(file, 'utf8'));
  const month = readMonth(output.month, input);
  const name = input.facts.find((f: { field: string }) => f.field === 'businessName')?.value || path.basename(file, '.json');
  const brand = { name, colour: arg('colour', input.colour || DEFAULT_BRAND_COLOUR) };
  const filesIn = (folder: string) => (folder && existsSync(folder) ? readdirSync(folder).filter((f) => !f.startsWith('.')).map((f) => path.join(folder, f)) : []);
  const idOf = (f: string) => path.basename(f).replace(/(\.ai)?\.\w+$/, '');
  const photos = new Map(filesIn(arg('photos')).map((f) => [idOf(f), readFileSync(f)]));
  const clips = new Map(filesIn(arg('clips')).map((f) => [idOf(f), readFileSync(f)]));
  const changed = new Set(filesIn(arg('photos')).filter((f) => /\.ai\.\w+$/.test(f)).map(idOf));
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
    const video = await ideaVideo({ month, idea, brand, photos, clips });
    if (video) {
      writeFileSync(path.join(dir, `${idea.id}.mp4`), video);
      media.push(`<video src="${idea.id}.mp4#t=0.01" controls muted playsinline preload="metadata"></video>`);
    }
    if (cardsOf(idea).some((c) => c.photoId && (changed.has(c.photoId) || (video && clips.has(c.photoId))))) media.push('<small>Made with AI from the owner’s photo</small>');
    console.log(`${idea.id}: ${media.length ? (video ? 'video' : 'picture') : 'words only'}`);
    days.push(
      `<article><h3>${longDate(dateOfDay(input.from, idea.day))}</h3>${media.join('')}` +
        idea.posts.map((p) => `<h4>${monthPlatform(p.platform)!.label}, ${timeOfPost(idea, p.platform, input.business)}</h4><p>${html(p.text).replace(/\n/g, '<br>')}</p>`).join('') +
        `</article>`
    );
  }
  const count = (format: string) => month.ideas.filter((i) => i.format === format).length;
  const posts = month.ideas.reduce((n, i) => n + i.posts.length, 0);
  const label = arg('label', 'A sample month for a made-up business. Nothing here has been posted.');
  const weeks = [0, 1, 2, 3]
    .map((w) => {
      const inWeek = days.filter((_, i) => Math.floor(month.ideas[i].day / 7) === w);
      return `<section><h2>Week ${w + 1}</h2><div>${inWeek.join('\n')}</div></section>`;
    })
    .join('\n');
  writeFileSync(
    path.join(dir, 'index.html'),
    `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${html(name)}: a month of posts</title>
<meta name="claude:search" content="Four weeks of social media posts for ${html(name)}, with every picture and video, laid out by week and day to look through.">
<style>:root{color-scheme:light}*{box-sizing:border-box;min-width:0}body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#eceae4;color:#14181c;overflow-x:clip}header{background:${brand.colour};color:${textColourOn(brand.colour)};padding:40px 24px}header>*{max-width:1240px;margin:auto}section{max-width:1288px;margin:auto}header p{margin-top:8px}section{padding:32px 24px 0}section:last-of-type{padding-bottom:48px}section>div{columns:3 320px;column-gap:20px}article{break-inside:avoid;background:#fff;border-radius:14px;padding:18px;margin-bottom:20px}h1{margin:0 auto;font-size:clamp(28px,5vw,44px);line-height:1.1}h2{font-size:22px;margin:0 0 16px}h3{font-size:16px;margin:0 0 12px}h4{font-size:14px;color:#59636b;margin:16px 0 4px}p{margin:0;overflow-wrap:anywhere}small{display:block;margin-top:6px;color:#59636b}img,video{width:100%;border-radius:8px;display:block}</style></head>
<body><header><h1>${html(name)}</h1><p>${longDate(input.from)} to ${longDate(dateOfDay(input.from, 27))}: ${month.ideas.length} ideas, ${posts} posts, ${count('video')} videos and ${count('picture')} pictures.</p><p>${html(label)}</p></header>${weeks}</body></html>`
  );
  console.log(`Written to ${dir}`);
})();
