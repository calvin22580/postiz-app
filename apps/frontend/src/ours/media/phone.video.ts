// OURS (2026-12-24): iPhones record video as .mov, which the places we post to
// and our own storage don’t all take. The picture and sound inside are the
// same as in an .mp4, so they are moved into one here in the browser,
// before the upload: nothing is encoded again, so nothing loses quality.
// The converter (mediabunny) is only fetched when there is such a video.
import type Uppy from '@uppy/core';

const MEGABYTE = 1024 * 1024;
// It is held in memory while it is moved, which a phone has little of.
export const MOST_TO_CONVERT = 500 * MEGABYTE;

const named = (name: string | undefined, ...endings: string[]) =>
  endings.some((ending) => (name || '').toLowerCase().endsWith(ending));

// By its first bytes too: a .mov renamed to .mp4 is still refused by our storage.
export const isQuickTime = async (file: Blob, type = file.type, name?: string) => {
  if (type === 'video/quicktime' || named(name, '.mov')) return true;
  if (type !== 'video/mp4') return false;
  const start = new Uint8Array(await file.slice(4, 12).arrayBuffer());
  return String.fromCharCode(...start) === 'ftypqt  ';
};

// The same video as an .mp4, or null when that can't be done without losing
// its picture or its sound.
export const quickTimeToMp4 = async (file: Blob): Promise<Blob | null> => {
  const { BlobSource, Conversion, Input, Mp4OutputFormat, Output, QTFF, MP4, StreamTarget } = await import('mediabunny');
  const parts: BlobPart[] = [];
  let length = 0;
  const input = new Input({ source: new BlobSource(file), formats: [QTFF, MP4] });
  try {
    const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
    if (!video) return null;
    // Sound starts a moment before the picture. From there everything can be
    // moved as it is; from 0 the sound would have to be encoded again.
    const start = Math.min(await video.getFirstTimestamp(), audio ? await audio.getFirstTimestamp() : 0);
    const conversion = await Conversion.init({
      input,
      output: new Output({
        // Instagram wants the index at the front of the file
        format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
        target: new StreamTarget(
          new WritableStream({
            write: ({ data, position }) => {
              if (position !== length) throw new Error('The video was not written in order');
              parts.push(data);
              length += data.byteLength;
            },
          }),
          { chunked: true }
        ),
      }),
      // newer iPhones add a second, spatial sound track nothing else can play
      video: (track) => ({ discard: track !== video }),
      audio: (track) => (track === audio ? { codec: 'aac' } : { discard: true }),
      trim: { start },
      // where and when it was filmed, and on what, stays with the owner
      tags: {},
      showWarnings: false,
    });
    const kept = conversion.utilizedTracks;
    if (!conversion.isValid || !kept.includes(video) || (audio && !kept.includes(audio))) return null;
    await conversion.execute();
    return new Blob(parts, { type: 'video/mp4' });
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
  // one at a time: each is held in memory
  for (const id of fileIDs) {
    const file = uppy.getFile(id);
    if (!file || file.isRemote || !(file.data instanceof Blob)) continue;
    if (file.data.size > MOST_TO_CONVERT || !(await isQuickTime(file.data, file.type, file.name))) continue;
    uppy.info('Getting your video ready…', 'info', 60_000);
    const mp4 = await quickTimeToMp4(file.data);
    uppy.hideInfo();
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
  const photo = type.startsWith('image/');
  const video = type.startsWith('video/');
  if (video && !allowedFileTypes.includes('video/')) return 'Only pictures can be added here.';
  if (photo && !allowedFileTypes.includes('image/')) return 'Only videos can be added here.';
  if (type === 'video/quicktime' && (file.size || 0) > MOST_TO_CONVERT) {
    return 'This video is over 500 MB, which is too big for us to convert. Make it shorter, or save it as an MP4, then try again.';
  }
  if (type === 'video/quicktime') return 'We couldn’t convert this video. Save it as an MP4, then try again.';
  if (type.startsWith('image/hei') || named(file.name, '.heic', '.heif')) {
    return 'HEIC photos can’t be used here. Save it as a JPG, then try again.';
  }
  if (video) return 'This kind of video can’t be used here. Save it as an MP4, then try again.';
  if (photo) return 'This kind of picture can’t be used here. Save it as a JPG or PNG, then try again.';
  return 'This kind of file can’t be used here. Choose a photo or an MP4 video.';
};
