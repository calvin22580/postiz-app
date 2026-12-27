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
  // a smaller line under the words
  line: string;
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
  // made from one of the owner's photos: the look and shape it was last made in
  // (wordsBelow: its words always go under the product)
  advert: { look: string; shape: string; label: string | null; wordsBelow: boolean } | null;
  // false for an advert that has never been finished
  canPost: boolean;
  // AI had a part in the version posts get
  madeWithAi: boolean;
  // the latest touch-up asked for, if any
  edit: {
    kind: PhotoEditKind['key'] | 'advert';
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
        lineMax: number;
        places: { key: PhotoWords['place']; label: string }[];
        styles: { key: PhotoWords['style']; label: string }[];
        hasLogo: boolean;
      } | null;
      // null while "Turn this photo into an advert" is off
      adverts: {
        // made by the demo, not AI, because no AI service is connected
        demo: boolean;
        // ground: the colour behind the product, null for the brand colour
        looks: { key: string; label: string; hint: string; ground: string | null; credits: number }[];
        shapes: { key: string; label: string }[];
        // resetsOn: null in the free trial. left: with any they bought
        credits: { used: number; limit: number; resetsOn: string | null; bought: number; left: number; onSale: boolean };
      } | null;
      // newest first
      photos: Photo[];
    };

export type PhotosOn = Extract<PhotosOverview, { on: true }>;

// changes a photo and answers with the new overview, or null when it couldn't
export type SendPhoto = (path: string, init: RequestInit, fallback: string) => Promise<PhotosOverview | null>;

export const PHOTOS_KEY = 'ours-photos';

// the version a post gets
export const photoShown = (p: Photo) => (p.useEdited && p.edit?.path ? p.edit.path : p.originalPath);

export const editedLabel = (demo: boolean) => (demo ? 'Demo touch-up, no AI' : 'Edited with AI');

// how an advert was made
export const madeLabel = (p: Photo) =>
  p.madeWithAi ? 'Made with AI' : p.edit?.demo ? 'Demo advert, no AI' : 'Made without AI';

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
