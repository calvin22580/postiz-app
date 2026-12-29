// OURS: turns a video idea's scenes into a finished MP4 for the phone screen.
// Nothing is filmed and no AI is paid: each scene is a drawn card
// (month.card.ts) or the owner's own photo, which moves in slowly or plays as
// the short clip made from it. Its parts come in one after
// another, and ffmpeg makes the scenes one at a time and joins them. There is
// no sound yet, only a silent track, because some platforms refuse a video
// without one.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CardLayer, drawCard, DrawnCard, MediaInput, mediaOf, PHOTO_SIDES, VIDEO_SIZE } from '@gitroom/nestjs-libraries/ours/month/month.card';

const FPS = 30;
// The finished video's own colours: every part is turned into them once, not
// frame by frame, which takes a small server twice as long.
const COLOURS = 'out_color_matrix=bt709:out_range=tv';
// how long one scene takes to push the last one away
const CHANGE = 0.35;
// for a whole video: a stuck one can't hold up the others for longer
const MAX_RENDER_MS = 3 * 60_000;

const ffmpegPath = () => process.env.OURS_FFMPEG_PATH || 'ffmpeg';

const run = (args: string[], signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { stdio: ['ignore', 'ignore', 'pipe'], signal, killSignal: 'SIGKILL' });
    let errors = '';
    child.stderr.on('data', (d) => (errors = (errors + d).slice(-2000)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}: ${errors}`))));
  });

// When each part of a card comes in, in seconds: the line first, then the
// drawing, then a list one by one, all of it well before the scene ends.
// The first scene's line and drawing are there from the start: they are what
// stops the thumb, and some apps use the first frame as the cover.
const arrivals = (layers: CardLayer[], first: boolean, seconds: number) => {
  const points = layers.filter((l) => l.role === 'point').length;
  const apart = Math.min(0.42, Math.max(0, seconds * 0.5 - 0.5) / Math.max(1, points - 1));
  let point = 0;
  return layers.map((l) => {
    if (l.role === 'words') return first ? -1 : 0.12;
    if (l.role === 'art') return first ? -1 : 0.3;
    if (l.role === 'point') return 0.5 + apart * point++;
    return 0;
  });
};

interface Scene {
  card: DrawnCard;
  seconds: number;
  // plays in the photo's place
  clip?: Buffer | null;
}

// One scene as its own small file, starting with the last scene being pushed
// away. Making them one at a time keeps a long video within a small server's
// memory.
const renderScene = async (dir: string, n: number, { card, seconds, clip }: Scene, signal: AbortSignal) => {
  const inputs: string[] = [];
  const filters: string[] = [];
  let index = 0;
  // a still, opened once and held for as long as it is shown
  const input = async (image: Buffer, format: string, length = seconds + 0.2) => {
    const file = path.join(dir, `${n}-${index}.png`);
    await writeFile(file, image);
    inputs.push('-threads', '1', '-i', file);
    return `[${index++}:v]scale=${COLOURS},format=${format},setsar=1,loop=-1:1,setpts=N/${FPS}/TB,fps=${FPS},trim=duration=${length.toFixed(2)}`;
  };
  const { width, photo } = card;
  const ground = await input(card.background, 'yuv420p');
  if (!photo) {
    filters.push(`${ground}[s0]`);
  } else if (clip) {
    const { room } = photo;
    const file = path.join(dir, `${n}-clip.mp4`);
    await writeFile(file, clip);
    inputs.push('-threads', '1', '-i', file);
    // cut to its room the way the photo is, whatever shape the clip has. One
    // shorter than its scene holds its last frame
    filters.push(
      `[${index++}:v]scale=w='2*ceil(max(${width}\\,min(${room.height}*iw/ih\\,${width * PHOTO_SIDES}))/2)':h=-2:in_color_matrix=bt709:${COLOURS},` +
        `crop=${width}:'min(ih\\,${room.height})',fps=${FPS},tpad=stop_mode=clone:stop_duration=${Math.ceil(seconds)},format=yuv420p,setsar=1[moving]`
    );
    filters.push(`${ground}[ground]`, `[ground][moving]overlay=x=0:y='${room.top}+max(0\\,(${room.clear}-h)/2)':shortest=0[s0]`);
  } else {
    // the photo comes slowly nearer, about its middle, in steps too small for
    // the finished video's halved colours until it has been cut
    const nearer = `0.06*t/${seconds.toFixed(2)}`;
    filters.push(
      `${await input(photo.input, 'yuv444p')},scale=w='2*trunc(${width / 2}*(1+${nearer}))':h='2*ceil(${photo.height / 2}*(1+${nearer}))':eval=frame:flags=bilinear,` +
        `crop=${width}:${photo.height}:x='${width / 2}*${nearer}':y='${photo.height / 2}*${nearer}',format=yuv420p,setsar=1[moving]`
    );
    filters.push(`${ground}[ground]`, `[ground][moving]overlay=x=0:y=${photo.top}[s0]`);
  }
  const starts = arrivals(card.layers, !n, seconds);
  for (const [i, layer] of card.layers.entries()) {
    const at = starts[i] + (n ? CHANGE * 0.6 : 0);
    const part = await input(layer.input, 'yuva420p');
    const still = layer.role === 'name' || at < 0;
    // each part rises a little as it appears, and a drawing keeps drifting
    const rise = `${layer.top}+54*pow(1-clip((t-${at.toFixed(2)})/0.5\\,0\\,1)\\,3)`;
    const y = still ? String(layer.top) : layer.role === 'art' ? `${rise}+7*sin(t*1.6)` : rise;
    filters.push(`${part}${still ? '' : `,fade=t=in:st=${at.toFixed(2)}:d=0.3:alpha=1`}[l${i}]`);
    filters.push(`[s${i}][l${i}]overlay=x=${layer.left}:y='${y}':eval=frame[s${i + 1}]`);
  }
  let end = `s${card.layers.length}`;
  if (n) {
    const last = path.join(dir, `${n - 1}-last.png`);
    await run(['-y', '-loglevel', 'error', '-sseof', '-0.2', '-i', path.join(dir, `${n - 1}.mp4`), '-update', '1', last], signal);
    filters.push(`${await input(await readFile(last), 'yuv420p', CHANGE + 0.1)}[before]`);
    filters.push(`[before][${end}]xfade=transition=slideup:duration=${CHANGE}:offset=0[changed]`);
    end = 'changed';
  }
  filters.push(`[${end}]fps=${FPS}[out]`);
  const name = `${n}.mp4`;
  await run([
    '-y', '-loglevel', 'error', '-filter_complex_threads', '1', ...inputs,
    '-filter_complex', filters.join(';'), '-map', '[out]',
    '-frames:v', String(Math.round(seconds * FPS)), '-r', String(FPS),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', '2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    path.join(dir, name),
  ], signal);
  return name;
};

const renderVideo = async (scenes: Scene[]): Promise<Buffer> => {
  const signal = AbortSignal.timeout(MAX_RENDER_MS);
  const dir = await mkdtemp(path.join(tmpdir(), 'ours-month-video-'));
  try {
    const files: string[] = [];
    for (const [n, scene] of scenes.entries()) {
      try {
        files.push(await renderScene(dir, n, scene, signal));
      } catch (e) {
        // a clip that can't be played gives way to the photo it was made from
        if (!scene.clip) throw e;
        files.push(await renderScene(dir, n, { ...scene, clip: null }, signal));
      }
    }
    const list = path.join(dir, 'scenes.txt');
    await writeFile(list, files.map((f) => `file '${f}'`).join('\n'));
    const out = path.join(dir, 'video.mp4');
    await run([
      '-y', '-loglevel', 'error', '-f', 'concat', '-i', list,
      '-f', 'lavfi', '-t', scenes.reduce((sum, s) => sum + s.seconds, 0).toFixed(2), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', out,
    ], signal);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

// The finished video of one idea.
export const ideaVideo = async (input: MediaInput) => {
  const { idea, brand } = input;
  if (!idea.scenes.length) return null;
  const { width, height, top, bottom } = VIDEO_SIZE;
  const scenes: Scene[] = [];
  for (const [i, scene] of idea.scenes.entries()) {
    const card = await drawCard({ card: scene, brand, width, height, top, bottom, look: i + 1, ...mediaOf(input, scene) });
    scenes.push({ card, seconds: scene.seconds, clip: card.photo ? input.clips?.get(scene.photoId) : null });
  }
  return renderVideo(scenes);
};
