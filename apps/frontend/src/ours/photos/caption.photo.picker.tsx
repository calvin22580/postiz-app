'use client';
// OURS: on a weekly post waiting for approval, use one of the owner's photos
// ("Your photos") instead of its graphic (photo touch-ups). Hidden unless
// photo touch-ups are on and the owner has added a photo.
import { FC, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';
import { photoShown, usePhotos } from '@gitroom/frontend/ours/photos/photos.hooks';

export const CaptionPhotoPicker: FC<{
  caption: Caption;
  onChanged: () => void | Promise<unknown>;
  // another change to the post is on its way (an approval, say), so the
  // photo waits for it, as the layout does
  disabled?: boolean;
  // a photo change is saving, until the posts have reloaded with the post's
  // new version, so the post's approval waits for it
  onSaving?: (saving: boolean) => void;
}> = ({ caption, onChanged, disabled = false, onSaving }) => {
  const fetch = useFetch();
  const { data, error, mutate: reloadPhotos } = usePhotos();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // switched to another business in another tab: its photos are not this post's
  const photos = data?.on && !(error instanceof BusinessSwitchedError) ? data.photos.filter((p) => p.canPost) : null;
  // (a refusal's message stays, even when the photo it was about was the last one)
  if (!photos || (!photos.length && !message)) return null;
  const chosen = caption.graphic.photo?.id || null;

  const choose = async (photoId: string | null) => {
    setSaving(true);
    onSaving?.(true);
    setMessage(null);
    try {
      const res = await fetch(`/ours/captions/${caption.id}/photo`, {
        method: 'PUT',
        body: JSON.stringify({ photoId }),
      });
      if (!res.ok) {
        const refused = (await readError(res)) || 'We couldn’t change the picture. Please try again.';
        setMessage(refused);
        // the post or the photos may have changed meanwhile (a photo deleted
        // just as it was chosen, say): show them as they are now
        const [post] = await Promise.allSettled([onChanged(), reloadPhotos()]);
        if (post.status === 'rejected') setMessage(`${refused.replace(/\.?$/, '.')} Reload this page to see the post as it is now.`);
        return;
      }
      setOpen(false);
      // the picture changed; if the posts can't be reloaded, the old one stays
      // on screen, so say so
      try {
        await onChanged();
      } catch {
        setMessage('We changed the picture, but couldn’t show it. Reload this page to see it.');
      }
    } catch {
      setMessage('We couldn’t confirm the change. Reload this page to check the picture.');
    } finally {
      // saving lasts until the post shows its new version
      setSaving(false);
      onSaving?.(false);
    }
  };
  const locked = saving || disabled;

  return (
    <div className="flex flex-col gap-[8px] w-[180px] mobile:w-full" data-testid="caption-photo-picker">
      {photos.length > 0 && (
        <button
          type="button"
          className="self-start text-[13px] underline"
          onClick={() => setOpen(!open)}
          disabled={locked}
          aria-expanded={open}
          data-testid="caption-photo-open"
        >
          {chosen ? 'Choose another photo' : 'Use one of your photos'}
        </button>
      )}
      {open && photos.length > 0 && (
        <div className="flex flex-wrap gap-[6px]" role="listbox" aria-label="Your photos">
          {photos.map((p) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={p.id === chosen}
              disabled={locked}
              onClick={() => choose(p.id)}
              data-testid="caption-photo-option"
              className={clsx(
                'h-[52px] w-[52px] overflow-hidden rounded-[8px] border',
                p.id === chosen ? 'border-btnPrimary ring-2 ring-btnPrimary' : 'border-newBorder'
              )}
            >
              <img src={photoShown(p)} alt={p.advert ? 'Your advert' : p.useEdited ? 'Your photo, touched up' : 'Your photo'} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {chosen && (
        <button
          type="button"
          className="self-start text-[13px] text-textItemBlur underline"
          onClick={() => choose(null)}
          disabled={locked}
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
