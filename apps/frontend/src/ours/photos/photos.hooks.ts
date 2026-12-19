'use client';
// OURS: data for "Your photos" (photo touch-ups) on the weekly posts screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export type PhotoEditStatus = 'EDITING' | 'READY' | 'FAILED';

export interface PhotoEditKind {
  key: 'light' | 'remove' | 'background' | 'sharper';
  label: string;
  hint: string;
}

export interface Photo {
  id: string;
  createdAt: string;
  width: number;
  height: number;
  // the owner's upload, cleaned (no location or camera details)
  originalPath: string;
  // the latest touch-up asked for, if any
  edit: {
    kind: PhotoEditKind['key'];
    label: string | null;
    note: string | null;
    status: PhotoEditStatus | null;
    error: string | null;
    // the latest finished touch-up, which may be an earlier kind than the
    // one above (it stays while a new one runs, or after one fails)
    path: string | null;
    pathLabel: string | null;
    // the finished touch-up was made by the demo editor, not AI
    demo: boolean;
  } | null;
  editsLeft: number;
  // the version posts get: the touch-up (true) or the original
  useEdited: boolean;
  // changes with every touch-up and choice
  version: number;
}

export type PhotosOverview =
  | { on: false }
  | {
      on: true;
      // touch-ups come from the demo editor because no AI service is connected
      demo: boolean;
      kinds: PhotoEditKind[];
      allowance: { used: number; limit: number; resetsOn: string | null };
      brandColour: string;
      maxPhotos: number;
      maxBytes: number;
      maxEditsPerPhoto: number;
      removeNoteMax: number;
      // newest first
      photos: Photo[];
    };

export const PHOTOS_KEY = 'ours-photos';

// the version a post gets
export const photoShown = (p: Photo) => (p.useEdited && p.edit?.path ? p.edit.path : p.originalPath);

export const editedLabel = (demo: boolean) => (demo ? 'Demo touch-up, no AI' : 'Edited with AI');

export const usePhotos = () => {
  const fetch = useFetch();
  return useSWR<PhotosOverview>(
    PHOTOS_KEY,
    async () => {
      const res = await fetch('/ours/photos');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    {
      refreshInterval: (data) =>
        data?.on && data.photos.some((p) => p.edit?.status === 'EDITING') ? 1500 : 0,
      revalidateOnFocus: false,
    }
  );
};
