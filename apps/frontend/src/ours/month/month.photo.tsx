'use client';
// OURS: one of the owner's own photos on an idea of a hands-off month, instead
// of the picture or video we made for it. Hidden unless photo touch-ups are on.
import { FC, useRef } from 'react';
import clsx from 'clsx';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { AddPhoto } from '@gitroom/frontend/ours/photos/photos.panel';
import { photoShown, PhotosOverview, usePhotos } from '@gitroom/frontend/ours/photos/photos.hooks';
import type { MonthIdea, MonthPost } from '@gitroom/frontend/ours/month/month.hooks';

export const photoButton = (idea: Pick<MonthIdea, 'format'>, hasPhoto: boolean) =>
  hasPhoto ? 'Change the photo' : idea.format === 'text' ? 'Add a photo' : 'Use your own photo';

export const MonthPhotoPicker: FC<{
  idea: MonthIdea;
  // its posts that can have a photo now
  posts: MonthPost[];
  // another change is on its way, or words are being typed
  disabled: boolean;
  saving: boolean;
  onChoose: (photoId: string | null) => Promise<unknown>;
  // photos are on their way, so nothing is approved without the one it's for
  onAdding: (adding: boolean) => void;
  onChanged: () => Promise<unknown>;
}> = ({ idea, posts, disabled, saving, onChoose, onAdding, onChanged }) => {
  const { data, error, mutate } = usePhotos();
  const box = useRef<HTMLDivElement>(null);
  // switched to another business in another tab: its photos are not this one's
  if (!data?.on || error instanceof BusinessSwitchedError) return null;
  const chosen = posts[0].graphic.photo?.id || null;
  const same = posts.every((p) => (p.graphic.photo?.id || null) === chosen);
  const leftOut = same && data.photos.find((p) => p.id === chosen)?.leftOut;
  const locked = disabled || saving;

  const choose = async (photoId: string | null) => {
    await onChoose(photoId);
    // the button that was pressed may be gone: stay with the photos
    if (document.activeElement === document.body) box.current?.focus();
  };

  const added = (next: PhotosOverview | undefined, count: number, finished: boolean) => {
    if (!next?.on || next.organizationId !== data.organizationId) {
      void mutate();
      // refused after a switch to another business in another tab: the page says so
      onChanged().catch((): undefined => undefined);
      return;
    }
    void mutate(next, { revalidate: false });
    // the one photo they chose here is the one they want on it
    if (finished && count === 1) void choose(next.photos[0].id);
  };

  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-[14px] rounded-[12px] bg-newBgColorInner p-[16px]" data-testid="month-photo-picker">
      {data.photos.length > 0 && (
        <div className="flex flex-col gap-[8px]">
          <span className="text-[14px] font-[600]">Pick one of your photos</span>
          <div role="group" aria-label="Your photos" className="flex flex-wrap gap-[8px]">
            {data.photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={same && p.id === chosen}
                aria-label={`Photo ${i + 1}, added ${newDayjs(p.createdAt).format('DD/MM/YYYY')}${p.useEdited ? ', touched up' : ''}`}
                disabled={locked}
                onClick={() => choose(p.id)}
                data-testid="month-photo-option"
                className={clsx(
                  'h-[72px] w-[72px] overflow-hidden rounded-[10px] border disabled:opacity-60',
                  same && p.id === chosen ? 'border-btnPrimary ring-2 ring-btnPrimary' : 'border-newBorder'
                )}
              >
                <img src={photoShown(p)} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
      {leftOut && (
        <p className="text-[14px] leading-[1.5]" data-testid="month-photo-left-out">We wouldn’t have used this photo ourselves, because {leftOut} It’s up to you.</p>
      )}
      <div className="flex flex-col gap-[8px]">
        <span className="text-[14px] font-[600]">{data.photos.length ? 'Or add a new one' : 'Add a photo'}</span>
        <AddPhoto
          data={data}
          open
          disabled={locked}
          onBusy={(busy) => onAdding(!!busy)}
          onDone={added}
        />
      </div>
      {posts.some((p) => p.graphic.photo) && (
        <button
          type="button"
          className="self-start text-[14px] underline disabled:opacity-60"
          disabled={locked}
          onClick={() => choose(null)}
          data-testid="month-photo-clear"
        >
          {idea.format === 'text' ? 'Take the photo off' : `Go back to our ${idea.format}`}
        </button>
      )}
      {saving && <span role="status" className="text-[14px]">Changing it…</span>}
    </div>
  );
};
