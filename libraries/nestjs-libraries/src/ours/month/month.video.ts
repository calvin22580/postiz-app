// OURS: turns a video idea's scenes into a finished MP4 for the phone screen.
// Nothing is filmed and no AI is paid: each scene is a drawn card
// (month.card.ts) or the owner's own photo, its parts come in one after
// another, and ffmpeg joins them. There is no sound yet, only a silent track,
// because some platforms refuse a video without one.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CardLayer, DrawnCard } from '@gitroom/nestjs-libraries/ours/month/month.card';

const FPS = 30;
// how long one scene takes to push the last one away
const CHANGE = 0.35;
const MAX_RENDER_MS = 3 * 60_000;

const ffmpegPath = () => process.env.OURS_FFMPEG_PATH || 'ffmpeg';

const run = (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: MAX_RENDER_MS });
    let errors = '';
    child.stderr.on('data', (d) => (errors = (errors + d).slice(-2000)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}: ${errors}`))));
  });

// When each part of a card comes in, in seconds: the line first, then the
// drawing, then a list one by one.
// The first scene's line and drawing are there from the start: they are what
// stops the thumb, and some apps use the first frame as the cover.
const arrivals = (layers: CardLayer[], first: boolean) => {
  let point = 0;
  return layers.map((l) => {
    if (l.role === 'words') return first ? -1 : 0.12;
    if (l.role === 'art') return first ? -1 : 0.3;
    if (l.role === 'point') return 0.5 + 0.42 * point++;
    return 0;
  });
};

export const renderVideo = async (scenes: { card: DrawnCard; seconds: number }[]): Promise<Buffer> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ours-month-video-'));
  try {
    const inputs: string[] = [];
    const filters: string[] = [];
    let index = 0;
    const input = async (image: Buffer, seconds: number) => {
      const file = path.join(dir, `${index}.png`);
      await writeFile(file, image);
      inputs.push('-loop', '1', '-framerate', String(FPS), '-t', seconds.toFixed(2), '-i', file);
      return index++;
    };
    for (const [n, { card, seconds }] of scenes.entries()) {
      const length = seconds + (n < scenes.length - 1 ? CHANGE : 0);
      const background = await input(card.background, length);
      const starts = arrivals(card.layers, !n);
      filters.push(`[${background}:v]format=gbrp,setsar=1[s${n}_0]`);
      for (const [i, layer] of card.layers.entries()) {
        const at = starts[i] + (n ? CHANGE * 0.6 : 0);
        const file = await input(layer.input, length);
        const still = layer.role === 'name' || at < 0;
        // each part rises a little as it appears, and a drawing keeps drifting
        const rise = `${layer.top}+54*pow(1-clip((t-${at.toFixed(2)})/0.5\\,0\\,1)\\,3)`;
        const y = still ? String(layer.top) : layer.role === 'art' ? `${rise}+7*sin(t*1.6)` : rise;
        filters.push(`[${file}:v]format=rgba${still ? '' : `,fade=t=in:st=${at.toFixed(2)}:d=0.3:alpha=1`}[l${n}_${i}]`);
        filters.push(`[s${n}_${i}][l${n}_${i}]overlay=x=${layer.left}:y='${y}':eval=frame:format=gbrp[s${n}_${i + 1}]`);
      }
      filters.push(`[s${n}_${card.layers.length}]fps=${FPS},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,settb=AVTB[v${n}]`);
    }
    let last = 'v0';
    let offset = 0;
    for (let n = 1; n < scenes.length; n++) {
      offset += scenes[n - 1].seconds;
      filters.push(`[${last}][v${n}]xfade=transition=slideup:duration=${CHANGE}:offset=${offset.toFixed(2)}[x${n}]`);
      last = `x${n}`;
    }
    const total = scenes.reduce((sum, s) => sum + s.seconds, 0);
    const out = path.join(dir, 'video.mp4');
    await run([
      '-y', '-loglevel', 'error', ...inputs,
      '-f', 'lavfi', '-t', total.toFixed(2), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      '-filter_complex', filters.join(';'),
      '-map', `[${last}]`, '-map', `${index}:a`,
      '-t', total.toFixed(2), '-r', String(FPS),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

