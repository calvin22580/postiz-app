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
    // the latest finished touch-up (it stays while a new one runs, or after
    // one fails)
    path: string | null;
    error: string | null;
    // made by the demo editor, not AI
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
