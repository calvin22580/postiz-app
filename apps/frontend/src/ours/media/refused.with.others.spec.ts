// @vitest-environment jsdom
// OURS (2026-12-27): a file that can't be used doesn't stop the others picked with it.
import { renderHook } from '@testing-library/react';
import { BasePlugin } from '@uppy/core';
import { beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ show: vi.fn(), uploaded: [] as string[] }));
vi.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ storageProvider: 'local', backendUrl: '', disableImageCompression: true, mediaProcessing: false }),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => vi.fn() }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, text: string) => text }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mock.show }) }));
vi.mock('@gitroom/frontend/components/new-launch/store', () => ({ useLaunchStore: () => vi.fn() }));
vi.mock('@uppy/react', () => ({ Dashboard: () => null, FileInput: () => null, ProgressBar: () => null }));
vi.mock('@gitroom/react/helpers/uppy.upload', () => ({
  WaitForMediaProcessing: class {},
  getUppyUploadPlugin: () => ({
    plugin: class extends BasePlugin<any, any, any> {
      constructor(uppy: any, opts: any) {
        super(uppy, opts);
        this.id = 'StandIn';
        this.type = 'uploader';
        uppy.addUploader(async (ids: string[]) => {
          for (const id of ids) {
            const { name } = uppy.getFile(id);
            mock.uploaded.push(name);
            uppy.emit('upload-success', uppy.getFile(id), { status: 200, body: { name } });
          }
        });
      }
    },
    options: {},
  }),
}));

import { useUppyUploader } from '@gitroom/frontend/components/media/new.uploader';

const file = (name: string, type: string, size = 4) => {
  const data = new File(['data'], name, { type });
  Object.defineProperty(data, 'size', { value: size });
  return { name, type, data };
};
const photo = file('cake.jpg', 'image/jpeg');
const video = file('IMG_0042.MOV', 'video/quicktime');

const pick = async (files: ReturnType<typeof file>[]) => {
  const onUploadSuccess = vi.fn();
  const onEnd = vi.fn();
  const { result } = renderHook(() =>
    useUppyUploader({ onUploadSuccess, onStart: vi.fn(), onEnd, allowedFileTypes: 'image/*,video/mp4' })
  );
  result.current.addFiles(files);
  await vi.waitFor(() => expect(onEnd).toHaveBeenCalled());
  return onUploadSuccess;
};

beforeEach(() => {
  mock.show.mockReset();
  mock.uploaded.length = 0;
});

it.each([
  ['first', [video, photo]],
  ['last', [photo, video]],
])('keeps the photo when the refused video was picked %s', async (_order, files) => {
  const onUploadSuccess = await pick(files);
  expect(mock.uploaded).toEqual(['cake.jpg']);
  expect(onUploadSuccess).toHaveBeenCalledWith([{ name: 'cake.jpg' }]);
  expect(mock.show).toHaveBeenCalledTimes(1);
  expect(mock.show).toHaveBeenCalledWith(expect.stringContaining('MP4'), 'warning');
});

it('keeps the others when one is too large', async () => {
  await pick([file('huge.jpg', 'image/jpeg', 31 * 1024 * 1024), photo]);
  expect(mock.uploaded).toEqual(['cake.jpg']);
});

it('uploads nothing when nothing is left', async () => {
  const onUploadSuccess = await pick([video]);
  expect(mock.uploaded).toEqual([]);
  expect(onUploadSuccess).not.toHaveBeenCalled();
});
