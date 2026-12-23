'use client';
// OURS: data for "Your photos" (photo touch-ups) on the weekly posts screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export type PhotoEditStatus = 'EDITING' | 'READY' | 'FAILED';

export interface PhotoEditKind {
  key: 'ask' | 'light' | 'remove' | 'background' | 'sharper';
  label: string;
  hint: string;
}

// words and the business's logo, drawn over a photo by us (no AI)
export interface PhotoWords {
  text: string;
  place: 'top' | 'bottom';
  style: 'band' | 'shade';
  logo: boolean;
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
  words: PhotoWords | null;
  // why a hands-off month doesn't use it; null when it does, or until it has
  // been looked at
  leftOut: string | null;
  // changes with every touch-up, choice and change of words
  version: number;
}

export type PhotosOverview =
  | { on: false }
  | {
      on: true;
      // the business these are
      organizationId: string;
      // touch-ups come from the demo editor because no AI service is connected
      demo: boolean;
      kinds: PhotoEditKind[];
      allowance: { used: number; limit: number; resetsOn: string | null };
      brandColour: string;
      maxPhotos: number;
      maxBytes: number;
      maxEditsPerPhoto: number;
      removeNoteMax: number;
      askNoteMax: number;
      askExamples: string[];
      // null while "Words on your photo" is off
      words: {
        max: number;
        places: { key: PhotoWords['place']; label: string }[];
        styles: { key: PhotoWords['style']; label: string }[];
        hasLogo: boolean;
      } | null;
      // newest first
      photos: Photo[];
    };

export const PHOTOS_KEY = 'ours-photos';

// the version a post gets
export const photoShown = (p: Photo) => (p.useEdited && p.edit?.path ? p.edit.path : p.originalPath);

export const editedLabel = (demo: boolean) => (demo ? 'Demo touch-up, no AI' : 'Edited with AI');

// An answer for another business than the page is on (switched in another
// tab or window) is never shown: the panel asks for a reload instead.
export const isOtherBusiness = (next: PhotosOverview | undefined, orgId: string | undefined) =>
  !!next?.on && next.organizationId !== orgId;

export const usePhotos = () => {
  const fetch = useFetch();
  const user = useUser();
  const orgId = typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
  return useSWR<PhotosOverview>(
    PHOTOS_KEY,
    async () => {
      const res = await fetch('/ours/photos');
      if (!res.ok) throw new Error('load failed');
      const body: PhotosOverview = await res.json();
      if (isOtherBusiness(body, orgId)) throw new BusinessSwitchedError();
      return body;
    },
    {
      refreshInterval: (data) =>
        data?.on && data.photos.some((p) => p.edit?.status === 'EDITING') ? 1500 : 0,
      revalidateOnFocus: false,
    }
  );
};
