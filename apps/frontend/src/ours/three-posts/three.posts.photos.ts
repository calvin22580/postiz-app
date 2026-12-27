'use client';
// OURS (2026-12-27): a visitor's photos, kept in their own browser and nowhere
// else. Our server writes about them from memory and never stores them, so
// this copy is what the finished posts are shown with, and what goes into the
// account if the visitor starts a trial in the same browser.
import { useEffect, useState } from 'react';
import { THREE_POSTS_DAYS } from '@gitroom/helpers/ours/three.posts';

const STORE = 'photos';
const DAY = 24 * 60 * 60 * 1000;

interface Kept {
  id: string;
  photos: Blob[];
  at: number;
}

// A browser that won't store anything still shows them until the page closes.
const here = new Map<string, Blob[]>();

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const asked = indexedDB.open('ours-three-posts', 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(STORE, { keyPath: 'id' });
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
    asked.onblocked = () => reject(new Error('blocked'));
  });

const inStore = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const change = db.transaction(STORE, mode);
      const asked = work(change.objectStore(STORE));
      change.oncomplete = () => resolve(asked.result);
      change.onabort = () => reject(change.error);
      change.onerror = () => reject(change.error);
    });
  } finally {
    db.close();
  }
};

// id: the preview's, from the server's answer
export const keepPhotos = async (id: string, photos: Blob[]) => {
  here.set(id, photos);
  await inStore('readwrite', (store) => store.put({ id, photos, at: Date.now() } satisfies Kept)).catch(() => {});
};

export const forgetPhotos = async (id: string) => {
  here.delete(id);
  await inStore('readwrite', (store) => store.delete(id)).catch(() => {});
};

// Any that have had their week go first.
const keptPhotos = async (id: string | undefined) => {
  try {
    const all: Kept[] = await inStore('readonly', (store) => store.getAll());
    const old = all.filter(({ at }) => at + THREE_POSTS_DAYS * DAY < Date.now());
    await Promise.all(old.map((kept) => forgetPhotos(kept.id)));
    return here.get(id!) || all.find((kept) => kept.id === id && !old.includes(kept))?.photos || [];
  } catch {
    return here.get(id!) || [];
  }
};

export interface KeptPhoto {
  blob: Blob;
  url: string;
}

// undefined while they are being looked for, empty when they aren't in this
// browser
export const useKeptPhotos = (id: string | undefined) => {
  const [found, setFound] = useState<{ id?: string; photos: KeptPhoto[] }>({ photos: [] });
  useEffect(() => {
    let left = false;
    let photos: KeptPhoto[] = [];
    void keptPhotos(id).then((blobs) => {
      if (left) return;
      photos = blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
      setFound({ id, photos });
    });
    return () => {
      left = true;
      photos.forEach(({ url }) => URL.revokeObjectURL(url));
    };
  }, [id]);
  return found.id === id ? found.photos : undefined;
};
