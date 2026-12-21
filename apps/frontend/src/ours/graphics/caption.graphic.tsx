'use client';
// OURS: a caption's graphic. Before approval: a live preview and a choice of
// layout, or (photo touch-ups) one of the owner's own photos instead. After
// approval: the image that was attached to the scheduled post.
import { FC, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useCaptionGraphic } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';
import { CaptionPhotoPicker } from '@gitroom/frontend/ours/photos/caption.photo.picker';

const LAYOUTS = [
  { key: 'statement', label: 'Statement' },
  { key: 'card', label: 'Card' },
  { key: 'details', label: 'Contact details' },
  { key: 'name', label: 'Name and logo' },
];
const labelOf = (key: string | null) => LAYOUTS.find((l) => l.key === key)?.label || '';

const Frame: FC<{ caption: Caption; children: React.ReactNode }> = ({ caption, children }) => {
  const size = caption.graphic.size;
  return (
    <div
      className="w-[180px] mobile:w-full overflow-hidden rounded-[10px] border border-newBorder bg-newBgColorInner flex items-center justify-center"
      style={{ aspectRatio: size ? `${size.width} / ${size.height}` : '4 / 5' }}
    >
      {children}
    </div>
  );
};

export const CaptionGraphic: FC<{
  caption: Caption;
  // null while the brand kit is loading
  brandVersion: string | null;
  onChanged: () => void;
}> = ({ caption, brandVersion, onChanged }) => {
  const fetch = useFetch();
  const approved = caption.status === 'APPROVED';
  const photo = caption.graphic.photo;
  const hasGraphic = approved ? !!caption.graphic.path : !!caption.graphic.layout || !!photo;
  const { data: preview, error } = useCaptionGraphic(
    caption.id,
    !approved && hasGraphic
      ? photo
        ? // a photo changes when it is touched up or another version is chosen
          `photo-${photo.id}-${photo.version}`
        : brandVersion !== null
          ? // facts change when the caption is rewritten, and so can the graphic
            `${caption.graphic.layout}-${caption.graphic.profileVersion}-${brandVersion}-${caption.facts.map((f) => `${f.field}:${f.value}`).join(',')}`
          : null
      : null
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const size = caption.graphic.size;

  const choose = async (layout: string) => {
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/ours/captions/${caption.id}/graphic`, {
      method: 'PUT',
      body: JSON.stringify({ layout }),
    });
    setSaving(false);
    if (!res.ok) {
      setMessage((await readError(res)) || 'We couldn’t change the graphic. Please try again.');
      return;
    }
    onChanged();
  };

  if (approved) {
    if (!caption.graphic.path) return null;
    return (
      <div className="flex flex-col gap-[8px]" data-testid="caption-graphic">
        <Frame caption={caption}>
          <img
            src={caption.graphic.path}
            alt="Image attached to this post"
            className="h-full w-full object-contain"
            data-testid="caption-graphic-image"
          />
        </Frame>
        <span className="text-[12px] text-textItemBlur w-[180px] mobile:w-full">
          Attached to the post
          {caption.graphic.madeWithAi && (
            <span data-testid="caption-graphic-ai-label">. Edited with AI, so it’s labelled “made with AI” where the platform allows</span>
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[8px]" data-testid="caption-graphic">
      {hasGraphic ? (
        <Frame caption={caption}>
          {preview ? (
            <img
              src={preview}
              alt={photo ? 'Your photo for this post' : `${labelOf(caption.graphic.layout)} graphic for this post`}
              className={photo ? 'h-full w-full object-contain' : 'h-full w-full object-cover'}
              data-testid="caption-graphic-image"
            />
          ) : error ? (
            <span className="px-[12px] text-center text-[12px] text-textItemBlur">
              {photo ? 'We couldn’t show this photo.' : 'We couldn’t draw this graphic.'}
            </span>
          ) : (
            <div className="h-full w-full bg-newBgLineColor animate-pulse" />
          )}
        </Frame>
      ) : (
        <Frame caption={caption}>
          <span className="px-[12px] text-center text-[13px] text-textItemBlur">No graphic</span>
        </Frame>
      )}
      <label className="flex flex-col gap-[4px] w-[180px] mobile:w-full">
        <span className="sr-only">Graphic layout</span>
        <select
          value={caption.graphic.choice}
          disabled={saving}
          onChange={(e) => choose(e.target.value)}
          data-testid="caption-graphic-layout"
          className="h-[32px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[8px] text-[13px]"
        >
          {photo && (
            <option value="photo" disabled>
              Your photo
            </option>
          )}
          <option value="auto">Automatic</option>
          {LAYOUTS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
          <option value="none">No graphic</option>
        </select>
        {photo ? (
          <span className="text-[12px] text-textItemBlur" data-testid="caption-graphic-info">
            Your photo{photo.edited ? (photo.demo ? ', demo touch-up' : ', edited with AI') : ''}
          </span>
        ) : (
          size &&
          hasGraphic && (
            <span className="text-[12px] text-textItemBlur" data-testid="caption-graphic-info">
              {labelOf(caption.graphic.layout)}, {size.width} × {size.height} px
            </span>
          )
        )}
      </label>
      <CaptionPhotoPicker caption={caption} onChanged={onChanged} />
      {message && (
        <div role="alert" className="text-[13px] w-[180px] mobile:w-full">
          {message}
        </div>
      )}
    </div>
  );
};
