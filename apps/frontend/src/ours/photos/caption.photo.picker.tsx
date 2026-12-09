'use client';
// OURS: on a weekly post waiting for approval, use one of the owner's photos
// ("Your photos") instead of its graphic (photo touch-ups). Hidden unless
// photo touch-ups are on and the owner has added a photo.
import { FC, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';
import { usePhotos } from '@gitroom/frontend/ours/photos/photos.hooks';
import { photoShown } from '@gitroom/frontend/ours/photos/photos.panel';

export const CaptionPhotoPicker: FC<{ caption: Caption; onChanged: () => void }> = ({ caption, onChanged }) => {
  const fetch = useFetch();
  const { data } = usePhotos();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!data?.on || !data.photos.length) return null;
  const chosen = caption.graphic.photo?.id || null;

  const choose = async (photoId: string | null) => {
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/ours/captions/${caption.id}/photo`, {
      method: 'PUT',
      body: JSON.stringify({ photoId }),
    });
    setSaving(false);
    if (!res.ok) {
      setMessage((await readError(res)) || 'We couldn’t change the picture. Please try again.');
      return;
    }
    setOpen(false);
    onChanged();
  };

  return (
    <div className="flex flex-col gap-[8px] w-[180px] mobile:w-full" data-testid="caption-photo-picker">
      <button
        type="button"
        className="self-start text-[13px] underline"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="caption-photo-open"
      >
        {chosen ? 'Choose another photo' : 'Use one of your photos'}
      </button>
      {open && (
        <div className="flex flex-wrap gap-[6px]" role="listbox" aria-label="Your photos">
          {data.photos.map((p) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={p.id === chosen}
              disabled={saving}
              onClick={() => choose(p.id)}
              data-testid="caption-photo-option"
              className={clsx(
                'h-[52px] w-[52px] overflow-hidden rounded-[8px] border',
                p.id === chosen ? 'border-btnPrimary ring-2 ring-btnPrimary' : 'border-newBorder'
              )}
            >
              <img src={photoShown(p)} alt={p.useEdited ? 'Your photo, touched up' : 'Your photo'} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {chosen && (
        <button
          type="button"
          className="self-start text-[13px] text-textItemBlur underline"
          onClick={() => choose(null)}
          disabled={saving}
          data-testid="caption-photo-clear"
        >
          Use the graphic instead
        </button>
      )}
      {message && (
        <div role="alert" className="text-[13px]">
          {message}
        </div>
      )}
    </div>
  );
};
