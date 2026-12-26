// OURS (2026-12-24): iPhones record video as .mov, which the places we post to
// and our own storage don’t all take. The picture and sound inside are the
// same as in an .mp4, so they are moved into one here in the browser,
// before the upload: nothing is encoded again, so nothing loses quality.
// The converter (mediabunny) is only fetched when there is such a video.
import type Uppy from '@uppy/core';

// More than five minutes of 1080p iPhone video. The browser holds the new
// copy until it is sent, so there has to be a limit.
export const MOST_TO_CONVERT = 500 * 1024 * 1024;

const named = (name: string | undefined, ...endings: string[]) =>
  endings.some((ending) => (name || '').toLowerCase().endsWith(ending));

// By its first bytes too: a .mov renamed to .mp4 is still refused by our storage.
export const isQuickTime = async (file: Blob, type = file.type, name?: string) => {
  if (type === 'video/quicktime' || named(name, '.mov')) return true;
  if (type !== 'video/mp4') return false;
  const start = new Uint8Array(await file.slice(4, 12).arrayBuffer());
  return String.fromCharCode(...start) === 'ftypqt  ';
};

// Puts later writes over the space that was kept for them.
const patched = (file: Blob, { position, data }: { position: number; data: BlobPart & { byteLength: number } }) =>
  new Blob([file.slice(0, position), data, file.slice(position + data.byteLength)], { type: 'video/mp4' });

const boxes = function* (view: DataView) {
  for (let at = 0; at + 8 <= view.byteLength; ) {
    const size = view.getUint32(at);
    if (size < 8 || at + size > view.byteLength) return;
    const name = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at + 4, 4));
    yield { name, body: new DataView(view.buffer, view.byteOffset + at + 8, size - 8) };
    at += size;
  }
};

// The second at which each track stops being shown, by its number. Trimming a
// video on the phone hides what was cut and keeps it in the file. mediabunny
// reads where the showing starts, but not where it ends.
const shownUntil = async (file: Blob) => {
  const ends = new Map<number, number>();
  for (let at = 0; at + 16 <= file.size; ) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const size = head.getUint32(0) === 1 ? Number(head.getBigUint64(8)) : head.getUint32(0);
    if (size < 8) break;
    if (head.getUint32(4) === 0x6d6f6f76) { // moov, the file's index
      let perSecond = 1;
      for (const { name, body } of boxes(new DataView(await file.slice(at + 8, at + size).arrayBuffer()))) {
        // version 1 has longer dates and durations
        if (name === 'mvhd') perSecond = body.getUint32(body.getUint8(0) ? 20 : 12);
        if (name !== 'trak') continue;
        for (const { name: part, body: track } of boxes(body)) {
          if (part !== 'tkhd') continue;
          if (track.getUint8(0)) ends.set(track.getUint32(20), Number(track.getBigUint64(28)) / perSecond);
          else ends.set(track.getUint32(12), track.getUint32(20) / perSecond);
        }
      }
    }
    at += size;
  }
  return ends;
};

// The same video as an .mp4, or null when its picture or sound isn't a kind
// an .mp4 is expected to have (ProRes, or uncompressed sound).
export const quickTimeToMp4 = async (file: Blob): Promise<Blob | null> => {
  const {
    BlobSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output, QTFF, StreamTarget,
  } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: [QTFF, MP4] });
  try {
    // newer iPhones add a second, spatial sound track nothing else can play
    const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
    if (!video || (video.codec !== 'avc' && video.codec !== 'hevc') || (audio && audio.codec !== 'aac')) return null;
    // Trimmed on the phone: what was cut from the start or the end is still in
    // the file, marked as hidden, and a copy would show it again.
    const starts = await video.getFirstTimestamp();
    const ends = await shownUntil(file);
    const hidden = async (track: typeof video | NonNullable<typeof audio>) =>
      (await track.computeDuration()) - (ends.get(track.id) ?? 0);
    // sound is stored in pieces, so a little more of it is left over at the end
    if (starts < -0.1 || (await hidden(video)) > 0.1 || (audio && (await hidden(audio)) > 0.5)) return null;
    // the sound starts a moment before the picture, and nothing may start before 0
    const start = Math.min(0, starts, audio ? await audio.getFirstTimestamp() : 0);

    let written = new Blob([]);
    const later: { position: number; data: Uint8Array }[] = [];
    const output = new Output({
      // Instagram wants the index at the front of the file, so room is kept for
      // it. No tags are copied: where it was filmed stays with the owner.
      format: new Mp4OutputFormat({ fastStart: 'reserve' }),
      target: new StreamTarget(
        new WritableStream({
          write: ({ data, position }) => {
            if (position === written.size) written = new Blob([written, data]);
            else if (position + data.byteLength <= written.size) later.push({ position, data });
            else throw new Error('The video was not written in order');
          },
        }),
        { chunked: true }
      ),
    });
    const picture = new EncodedVideoPacketSource(video.codec);
    const { packetCount } = await video.computePacketStats();
    output.addVideoTrack(picture, { rotation: video.rotation, maximumPacketCount: packetCount });
    const sound = audio && new EncodedAudioPacketSource('aac');
    if (sound) output.addAudioTrack(sound, { maximumPacketCount: (await audio.computePacketStats()).packetCount });
    await output.start();

    const pictures = new EncodedPacketSink(video);
    const sounds = audio && new EncodedPacketSink(audio);
    const pictureMeta = { decoderConfig: (await video.getDecoderConfig())! };
    const soundMeta = audio && { decoderConfig: (await audio.getDecoderConfig())! };
    let frame = await pictures.getFirstPacket();
    let note = sounds && (await sounds.getFirstPacket());
    // the sound's first piece goes in first, however late it starts: mediabunny
    // can't begin a second track once pictures have been written
    let begun = !note;
    while (frame || note) {
      if (frame && begun && (!note || frame.timestamp <= note.timestamp)) {
        await picture.add(frame.clone({ timestamp: frame.timestamp - start }), pictureMeta);
        frame = await pictures.getNextPacket(frame);
      } else if (note) {
        await sound!.add(note.clone({ timestamp: note.timestamp - start }), soundMeta!);
        note = await sounds!.getNextPacket(note);
        begun = true;
      }
    }
    await output.finalize();
    return later.reduce(patched, written.slice(0, written.size, 'video/mp4'));
  } catch (error) {
    console.error('Could not convert a .mov video', error);
    return null;
  } finally {
    input.dispose();
  }
};

// Runs before the uploader checks what a file is. A video that can't be
// converted is left as it was, for that check to refuse in our words below.
export const convertPhoneVideos = (uppy: Uppy<any, any>, allowedFileTypes: string) => async (fileIDs: string[]) => {
  if (!allowedFileTypes.includes('video/mp4')) return;
  for (const id of fileIDs) {
    const file = uppy.getFile(id);
    if (!file || file.isRemote || !(file.data instanceof Blob)) continue;
    if (file.data.size > MOST_TO_CONVERT || !(await isQuickTime(file.data, file.type, file.name))) continue;
    uppy.emit('preprocess-progress', file, { mode: 'indeterminate', message: 'Getting your video ready…' });
    const mp4 = await quickTimeToMp4(file.data);
    uppy.emit('preprocess-complete', file);
    // removed while it was being converted
    if (!mp4 || !uppy.getFile(id)) continue;
    const name = (file.name || 'video').replace(/\.[^.]+$/, '') + '.mp4';
    uppy.setFileState(id, {
      name, extension: 'mp4', type: 'video/mp4', size: mp4.size, data: mp4,
      meta: { ...file.meta, name, type: 'video/mp4' },
    });
  }
};

// What to say about a file the uploader can't take.
export const refusedFile = (file: { type?: string; name?: string; size?: number | null }, allowedFileTypes: string) => {
  const type = file.type || '';
  const heic = type.startsWith('image/hei') || named(file.name, '.heic', '.heif');
  const photos = allowedFileTypes.includes('image/');
  const videos = allowedFileTypes.includes('video/');
  if (!videos && !heic && !type.startsWith('image/')) return 'Only pictures can be added here. Choose a JPG or PNG.';
  if (!photos && !type.startsWith('video/')) return 'Only videos can be added here. Choose an MP4.';
  if (heic) return 'HEIC photos can’t be used here. Save it as a JPG, then try again.';
  if (type.startsWith('image/')) return 'This kind of picture can’t be used here. Save it as a JPG or PNG, then try again.';
  if (type === 'video/quicktime' && (file.size || 0) > MOST_TO_CONVERT) {
    return 'This video is over 500 MB, which is too big for us to convert. Make it shorter, or save it as an MP4, then try again.';
  }
  if (type === 'video/quicktime') return 'We couldn’t convert this video. Save it as an MP4, then try again.';
  if (type.startsWith('video/')) return 'This kind of video can’t be used here. Save it as an MP4, then try again.';
  return 'This kind of file can’t be used here. Choose a photo or an MP4 video.';
};
