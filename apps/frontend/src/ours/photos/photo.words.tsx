'use client';
// OURS: "Words on your photo" (photo touch-ups). The owner's own words and,
// if they like, their logo, drawn over one of their photos by us: no AI, no
// cost, and exactly as they typed them. Shown as posts would show it.
import { FC, useState } from 'react';
import { PrimarySmallButton } from '@gitroom/frontend/ours/captions/caption.card';
import { usePhotoImage } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import type { Photo, PhotosOverview, PhotoWords } from '@gitroom/frontend/ours/photos/photos.hooks';

type Options = NonNullable<Extract<PhotosOverview, { on: true }>['words']>;

const fieldClass = 'h-[38px] rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px]';

export const PhotoWordsForm: FC<{
  photo: Photo;
  options: Options;
  brandColour: string;
  busy: boolean;
  send: (path: string, init: RequestInit, fallback: string) => Promise<boolean>;
}> = ({ photo, options, brandColour, busy, send }) => {
  const [text, setText] = useState(photo.words?.text || '');
  const [place, setPlace] = useState<PhotoWords['place']>(photo.words?.place || options.places[0].key);
  const [style, setStyle] = useState<PhotoWords['style']>(photo.words?.style || options.styles[0].key);
  const [logo, setLogo] = useState(photo.words?.logo || false);
  const { data: image, error } = usePhotoImage(photo.id, photo.words ? photo.version : null);
  // a logo deleted since can't be asked for again
  const withLogo = logo && options.hasLogo;
  const saved = photo.words;
  const unchanged =
    !!saved && saved.text === text.trim() && saved.place === place && saved.style === style && saved.logo === withLogo;

  const save = (words: PhotoWords) =>
    send(
      `/ours/photos/${photo.id}/words`,
      { method: 'PUT', body: JSON.stringify(words) },
      'We couldn’t change the words on this photo. Please try again.'
    );

  const takeOff = async () => {
    if (await save({ text: '', place, style, logo: false })) {
      // anything changed while it was being taken off stays
      setText((now) => (now === text ? '' : now));
      setLogo((now) => (now === logo ? false : now));
    }
  };

  return (
    <div className="flex flex-col gap-[12px] rounded-[12px] bg-newBgColorInner p-[16px]" data-testid="photo-words">
      <div className="flex flex-col gap-[4px]">
        <h3 className="text-[14px] font-[600]">Words on your photo</h3>
        <p className="text-[13px] leading-[1.6] text-textItemBlur">
          We put your words on exactly as you type them, without AI, so it doesn’t use a touch-up.
        </p>
      </div>
      <div className="flex flex-wrap gap-[16px]">
        <div className="flex min-w-0 flex-1 basis-[280px] flex-col gap-[12px]">
          <label className="flex flex-col gap-[6px]">
            <span className="flex justify-between gap-[8px] text-[13px] text-textItemBlur">
              <span>Your words</span>
              <span>
                {text.length} / {options.max}
              </span>
            </span>
            <input
              type="text"
              value={text}
              maxLength={options.max}
              onChange={(e) => setText(e.target.value)}
              placeholder="Fresh sourdough every Saturday"
              data-testid="photo-words-text"
              className={fieldClass}
            />
          </label>
          <div className="flex flex-wrap gap-[12px]">
            <label className="flex flex-col gap-[6px]">
              <span className="text-[13px] text-textItemBlur">Where</span>
              <select
                value={place}
                onChange={(e) => setPlace(e.target.value as PhotoWords['place'])}
                data-testid="photo-words-place"
                className={fieldClass}
              >
                {options.places.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-[6px]">
              <span className="text-[13px] text-textItemBlur">Style</span>
              <span className="flex items-center gap-[8px]">
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value as PhotoWords['style'])}
                  data-testid="photo-words-style"
                  className={`${fieldClass} min-w-0`}
                >
                  {options.styles.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
                {style === 'band' && (
                  <span
                    className="h-[16px] w-[16px] shrink-0 rounded-[4px] border border-newBorder"
                    style={{ background: brandColour }}
                    aria-hidden="true"
                  />
                )}
              </span>
            </label>
          </div>
          <label className="flex items-start gap-[10px] text-[14px] leading-[1.5]">
            <input
              type="checkbox"
              checked={withLogo}
              disabled={!options.hasLogo}
              onChange={(e) => setLogo(e.target.checked)}
              className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
              data-testid="photo-words-logo"
            />
            <span>
              Add your logo
              {!options.hasLogo && (
                <span className="text-textItemBlur"> (upload it under “Your graphics” first)</span>
              )}
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-[12px]">
            <PrimarySmallButton
              onClick={() => save({ text: text.trim(), place, style, logo: withLogo })}
              disabled={busy || unchanged || !(text.trim() || withLogo)}
              testId="photo-words-save"
            >
              {saved ? 'Update photo' : 'Put on photo'}
            </PrimarySmallButton>
            {saved && (
              <button
                type="button"
                className="text-[14px] underline disabled:opacity-60"
                onClick={takeOff}
                disabled={busy}
                data-testid="photo-words-remove"
              >
                Take off
              </button>
            )}
          </div>
        </div>
        {saved && (
          <figure className="flex min-w-0 flex-1 basis-[240px] flex-col gap-[8px]">
            <div className="flex h-[260px] items-center justify-center overflow-hidden rounded-[12px] border border-newBorder bg-newBgColor">
              {image ? (
                <img
                  src={image}
                  alt={`Your photo${saved.text ? ` with the words “${saved.text}”` : ''}${saved.logo ? `${saved.text ? ' and' : ' with'} your logo` : ''}`}
                  className="max-h-full max-w-full object-contain"
                  data-testid="photo-words-image"
                />
              ) : error ? (
                <span className="px-[16px] text-center text-[13px] text-textItemBlur">We couldn’t show this photo.</span>
              ) : (
                <div className="h-full w-full bg-newBgLineColor animate-pulse" />
              )}
            </div>
            <figcaption className="text-[13px] text-textItemBlur">As your posts will show it</figcaption>
          </figure>
        )}
      </div>
    </div>
  );
};
