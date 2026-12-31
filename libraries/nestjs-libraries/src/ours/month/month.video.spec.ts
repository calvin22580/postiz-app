// OURS: a finished video is a playable file of the right shape and length.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MonthIdea } from './month.plan';
import { ideaPicture } from './month.card';
import { ideaVideo } from './month.video';

const has = (tool: string) => spawnSync(tool, ['-version']).status === 0;
const scene = (words: string, seconds: number, over = {}) => ({ words, seconds, points: [], ordered: false, art: '', photoId: '', ...over });
const idea = {
  id: 'i01',
  picture: null,
  scenes: [
    scene('Your gutter is telling you something', 2, { art: 'a gutter' }),
    scene('Check these', 2, { points: ['Green streaks', 'Drips'] }),
    scene('Seen one?', 2),
  ],
} as unknown as MonthIdea;
const month = { voice: [], questions: [], ideas: [idea], drawings: [{ shows: 'a gutter', svg: '<circle cx="200" cy="200" r="90" fill="brand"/>' }] };
const brand = { name: 'Ninepenny Glass Rounds', colour: '#1F6F8B' };

describe('a finished video', () => {
  // needs ffmpeg, which the live container and some laptops don't have
  it.skipIf(!has('ffmpeg') || !has('ffprobe'))('is a tall MP4 of the right length, with a silent sound track', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ours-month-spec-')), 'v.mp4');
    writeFileSync(file, (await ideaVideo({ month, idea, brand }))!);
    const { streams, format } = JSON.parse(
      spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).stdout.toString()
    );
    expect(streams.map((s: any) => s.codec_name)).toEqual(['h264', 'aac']);
    expect([streams[0].width, streams[0].height]).toEqual([1080, 1920]);
    expect(Math.round(Number(format.duration))).toBe(6);
  }, 60_000);

  it.skipIf(!has('ffmpeg'))('shows the owner’s photo when the clip made from it can’t be played', async () => {
    const photo = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const scenes = [scene('In the window', 1, { photoId: 'p1' })];
    const media = { photos: new Map([['p1', photo]]), clips: new Map([['p1', Buffer.from('not a clip')]]) };
    expect((await ideaVideo({ month, idea: { ...idea, scenes } as MonthIdea, brand, ...media }))!.length).toBeGreaterThan(1000);
  }, 60_000);

  it('is nothing for an idea without scenes, and a picture is nothing without a card', async () => {
    expect(await ideaVideo({ month, idea: { ...idea, scenes: [] }, brand })).toBeNull();
    expect(await ideaPicture({ month, idea, brand, width: 1080, height: 1350 })).toBeNull();
  });
});
