'use client';
// OURS: "Words on your photo" (photo touch-ups). The owner's own words and,
// if they like, their logo, drawn over one of their photos by us: no AI, no
// cost, and exactly as they typed them. Shown as posts would show it.
import { FC, useLayoutEffect, useState } from 'react';
import { PrimarySmallButton } from '@gitroom/frontend/ours/captions/caption.card';
import { usePhotoImage } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { fieldClass, LogoField, WordsFields } from '@gitroom/frontend/ours/photos/photo.ui';
import type { Photo, PhotosOn, PhotoWords, SendPhoto } from '@gitroom/frontend/ours/photos/photos.hooks';

export const PhotoWordsForm: FC<{
  photo: Photo;
  options: NonNullable<PhotosOn['words']>;
  brandColour: string;
  busy: boolean;
  send: SendPhoto;
  // whether what's typed here isn't on the photo yet
  onUnsaved?: (unsaved: boolean) => void;
}> = ({ photo, options, brandColour, busy, send, onUnsaved }) => {
  const [text, setText] = useState(photo.words?.text || '');
  const [line, setLine] = useState(photo.words?.line || '');
  const [place, setPlace] = useState<PhotoWords['place']>(photo.words?.place || options.places[0].key);
  const [style, setStyle] = useState<PhotoWords['style']>(photo.words?.style || options.styles[0].key);
  const [logo, setLogo] = useState(photo.words?.logo || false);
  // an advert is shown whole above its words
  const preview = !!photo.words && !photo.advert;
  const { data: image, error } = usePhotoImage(photo.id, preview ? photo.version : null);
  // a logo deleted since can't be asked for again
  const withLogo = logo && options.hasLogo;
  const saved = photo.words;
  const unchanged =
    !!saved &&
    saved.text === text.trim() &&
    saved.line === line.trim() &&
    saved.place === place &&
    saved.style === style &&
    (saved.logo && options.hasLogo) === withLogo;
  const empty = !(text.trim() || line.trim() || withLogo);
  const unsaved = saved ? !unchanged : !empty;
  useLayoutEffect(() => {
    if (!onUnsaved) return;
    onUnsaved(unsaved);
    return () => onUnsaved(false);
  }, [onUnsaved, unsaved]);

  const save = async (words: PhotoWords) => {
    const next = await send(
      `/ours/photos/${photo.id}/words`,
      { method: 'PUT', body: JSON.stringify(words) },
      'We couldn’t change the words on this photo. Please try again.'
    );
    // shown as they were kept: double spaces and hidden characters are gone
    const kept = next?.on && next.photos.find((p) => p.id === photo.id)?.words;
    if (kept) {
      setText((now) => (now === text ? kept.text : now));
      setLine((now) => (now === line ? kept.line : now));
    }
    return next;
  };

  const takeOff = async () => {
    if (await save({ text: '', line: '', place, style, logo: false })) {
      // anything changed while it was being taken off stays
      setText((now) => (now === text ? '' : now));
      setLine((now) => (now === line ? '' : now));
      setLogo((now) => (now === logo ? false : now));
    }
  };

  return (
    <div className="flex flex-col gap-[12px] rounded-[12px] bg-newBgColorInner p-[16px]" data-testid="photo-words">
      <div className="flex flex-col gap-[4px]">
        <h3 className="text-[14px] font-[600]">Words on your {photo.advert ? 'advert' : 'photo'}</h3>
        <p className="text-[13px] leading-[1.6] text-textItemBlur">
          We put your words on exactly as you type them, without AI{photo.advert && ', so it doesn’t use any credits'}.
        </p>
      </div>
      <div className="flex flex-wrap gap-[16px]">
        <div className="flex min-w-0 flex-1 basis-[280px] flex-col gap-[12px]">
          <WordsFields
            options={options}
            label={photo.advert ? 'Headline' : 'Your words'}
            text={text}
            onText={setText}
            line={line}
            onLine={setLine}
            placeholders={['Fresh sourdough every Saturday', '8am to 1pm, until they’re gone']}
            testId="photo-words"
          />
          <div className="flex flex-wrap gap-[12px]">
            {!photo.advert?.wordsBelow && (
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
            )}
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
          <LogoField hasLogo={options.hasLogo} checked={logo} onChange={setLogo} testId="photo-words-logo" />
          <div className="flex flex-wrap items-center gap-[12px]">
            <PrimarySmallButton
              onClick={() => save({ text: text.trim(), line: line.trim(), place, style, logo: withLogo })}
              disabled={busy || unchanged || empty}
              testId="photo-words-save"
            >
              {photo.advert ? 'Update advert' : saved ? 'Update photo' : 'Put on photo'}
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
        {saved && preview && (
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
