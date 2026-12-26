// OURS (2026-12-24): iPhone videos (.mov) become .mp4 before the upload, with
// the same picture and sound in them. The fixtures are made with ffmpeg the
// way an iPhone stores a video: HEVC lying on its side, AAC sound that starts
// a moment early, a second sound track, and the place it was filmed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Uppy from '@uppy/core';
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input } from 'mediabunny';
import { afterEach, expect, it, vi } from 'vitest';
import { convertPhoneVideos, isQuickTime, MOST_TO_CONVERT, quickTimeToMp4, refusedFile } from './phone.video';

const TYPES = 'image/*,video/mp4';
const fixture = (name: string, type = 'video/quicktime') =>
  new Blob([readFileSync(join(__dirname, 'fixtures', name))], { type });

const read = async (file: Blob) => {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const packets = async (track: any) => {
    const all: string[] = [];
    for await (const packet of new EncodedPacketSink(track).packets()) all.push(Buffer.from(packet.data).toString('base64'));
    return all;
  };
  const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
  return {
    mime: (await input.getMimeType()).split(';')[0], tracks: (await input.getTracks()).length, tags: await input.getMetadataTags(),
    codecs: [video!.codec, audio!.codec], rotation: video!.rotation, picture: await packets(video), sound: await packets(audio),
    // how far the sound runs ahead of the picture
    ahead: (await video!.getFirstTimestamp()) - (await audio!.getFirstTimestamp()),
  };
};

afterEach(() => vi.restoreAllMocks());

it('keeps every frame, the sound, their timing and which way up it is', async () => {
  const before = await read(fixture('iphone.mov'));
  const mp4 = await quickTimeToMp4(fixture('iphone.mov'));
  const after = await read(mp4!);
  expect(before).toMatchObject({ mime: 'video/quicktime', codecs: ['hevc', 'aac'], tracks: 3 });
  expect(after).toMatchObject({ mime: 'video/mp4', codecs: ['hevc', 'aac'], tracks: 2, rotation: before.rotation });
  expect(before.rotation).not.toBe(0);
  expect(after.picture).toEqual(before.picture);
  expect(after.sound).toEqual(before.sound);
  expect(after.ahead).toBeCloseTo(before.ahead, 2);
});

it('leaves out where it was filmed, and puts the index first', async () => {
  expect(await fixture('iphone.mov').text()).toContain('+51.5000-000.1200');
  const text = await (await quickTimeToMp4(fixture('iphone.mov')))!.text();
  expect(text).not.toContain('+51.5000-000.1200');
  expect(text.indexOf('moov')).toBeGreaterThan(0);
  expect(text.indexOf('moov')).toBeLessThan(text.indexOf('mdat'));
});

it('gives up rather than lose the picture or the sound', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await quickTimeToMp4(fixture('prores.mov'))).toBeNull();
  expect(await quickTimeToMp4(fixture('raw-sound.mov'))).toBeNull();
  expect(await quickTimeToMp4(new Blob(['not a video']))).toBeNull();
});

// the cut part is still in the file, and must not come back in the post
it.each(['trimmed.mov', 'end-trimmed.mov'])('doesn’t convert a video trimmed at the start or the end (%s)', async (name) => {
  expect(await quickTimeToMp4(fixture(name))).toBeNull();
});

// the file keeps a second of sound and shows 0.4 of it
it('leaves out sound that was cut from the end', async () => {
  const before = await read(fixture('short-sound.mov'));
  const after = await read((await quickTimeToMp4(fixture('short-sound.mov')))!);
  expect(after.picture).toEqual(before.picture);
  expect(after.sound).toEqual(before.sound.slice(0, after.sound.length));
  expect(after.sound.length).toBeLessThan(before.sound.length / 2);
});

it('converts a video whose sound starts late', async () => {
  const before = await read(fixture('late-sound.mov'));
  const after = await read((await quickTimeToMp4(fixture('late-sound.mov')))!);
  expect(after.picture).toEqual(before.picture);
  expect(after.sound).toEqual(before.sound);
});

it('knows a .mov by its type, its name or its first bytes', async () => {
  expect(await isQuickTime(fixture('iphone.mov'))).toBe(true);
  expect(await isQuickTime(fixture('iphone.mov', ''), '', 'IMG_2042.MOV')).toBe(true);
  expect(await isQuickTime(fixture('iphone.mov', 'video/mp4'), 'video/mp4', 'renamed.mp4')).toBe(true);
  expect(await isQuickTime((await quickTimeToMp4(fixture('iphone.mov')))!, 'video/mp4', 'clip.mp4')).toBe(false);
  expect(await isQuickTime(new Blob(['x'], { type: 'image/png' }))).toBe(false);
});

const queue = async (files: { name: string; type: string; data: Blob }[], allowed = TYPES) => {
  const uppy = new Uppy();
  const ids = files.map((file) => uppy.addFile(file));
  await convertPhoneVideos(uppy, allowed)(ids);
  return ids.map((id) => uppy.getFile(id));
};

it('swaps the queued file for the .mp4 and leaves the others alone', async () => {
  const photo = new Blob(['photo'], { type: 'image/jpeg' });
  const [video, other] = await queue([
    { name: 'IMG_2042.MOV', type: 'video/quicktime', data: fixture('iphone.mov') },
    { name: 'shop.jpg', type: 'image/jpeg', data: photo },
  ]);
  expect(video).toMatchObject({ name: 'IMG_2042.mp4', extension: 'mp4', type: 'video/mp4', meta: { name: 'IMG_2042.mp4', type: 'video/mp4' } });
  expect(video.size).toBe((video.data as Blob).size);
  expect(await isQuickTime(video.data as Blob, 'video/mp4')).toBe(false);
  expect(other.data).toBe(photo);
});

it('says what it is doing in the progress bar, and stops saying it', async () => {
  const uppy = new Uppy();
  const id = uppy.addFile({ name: 'a.mov', type: 'video/quicktime', data: fixture('iphone.mov') });
  const said = vi.fn();
  uppy.on('preprocess-progress', (_, progress) => said(progress));
  await convertPhoneVideos(uppy, TYPES)([id]);
  expect(said).toHaveBeenCalledWith({ mode: 'indeterminate', message: 'Getting your video ready…' });
  expect(uppy.getFile(id).progress.preprocess).toBeUndefined();
});

it('leaves a video it can’t convert for the uploader to refuse', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const big = fixture('iphone.mov');
  Object.defineProperty(big, 'size', { value: MOST_TO_CONVERT + 1 });
  const files = await queue([
    { name: 'pro.mov', type: 'video/quicktime', data: fixture('prores.mov') },
    { name: 'long.mov', type: 'video/quicktime', data: big },
  ]);
  expect(files.map((file) => file.type)).toEqual(['video/quicktime', 'video/quicktime']);
  // nor where only pictures can go
  const [video] = await queue([{ name: 'a.mov', type: 'video/quicktime', data: fixture('iphone.mov') }], 'image/*');
  expect(video.type).toBe('video/quicktime');
});

it.each([
  [{ type: 'video/quicktime', size: 1 }, TYPES, /couldn’t convert this video\. Save it as an MP4/],
  [{ type: 'video/quicktime', size: MOST_TO_CONVERT + 1 }, TYPES, /over 500 MB/],
  [{ type: 'image/heic' }, TYPES, /HEIC photos.*JPG/],
  [{ type: '', name: 'IMG_1.HEIC' }, TYPES, /HEIC photos.*JPG/],
  [{ type: 'image/tiff' }, TYPES, /JPG or PNG/],
  [{ type: 'video/webm' }, TYPES, /MP4/],
  [{ type: 'application/pdf' }, TYPES, /photo or an MP4/],
  [{ type: 'video/mp4' }, 'image/*', /Only pictures/],
  [{ type: 'image/png' }, 'video/mp4', /Only videos/],
  [{ type: '', name: 'IMG_1.heic' }, 'video/mp4', /Only videos/],
  [{ type: 'application/pdf' }, 'image/*', /Only pictures/],
])('says what to do about %o where %s can go', (file, allowed, words) => {
  const message = refusedFile(file, allowed);
  expect(message).toMatch(words);
  expect(message).not.toMatch(/image\/|video\//);
});
