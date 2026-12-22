'use client';
// OURS: a caption's graphic. Before approval: a live preview and a choice of
// layout. After approval: the image that was attached to the scheduled post.
import { FC, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useCaptionGraphic } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';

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
  onChanged: () => void | Promise<unknown>;
  // QA R15-004: another change to the post is on its way (an approval, say),
  // so the layout waits for it
  disabled?: boolean;
  // QA R15-004: a layout change is saving, until the posts have reloaded with
  // its new version, so the post's approval waits for it
  onSaving?: (saving: boolean) => void;
}> = ({ caption, brandVersion, onChanged, disabled = false, onSaving }) => {
  const fetch = useFetch();
  const approved = caption.status === 'APPROVED';
  const hasGraphic = approved ? !!caption.graphic.path : !!caption.graphic.layout;
  const { data: preview, error } = useCaptionGraphic(
    caption.id,
    !approved && hasGraphic && brandVersion !== null
      ? // facts change when the caption is rewritten, and so can the graphic.
        // QA R11-003: the kit as of the post's version too, so a reload that
        // brings a new version never keeps an older picture.
        `${caption.graphic.layout}-${caption.graphic.profileVersion}-${caption.graphic.brandVersion}-${brandVersion}-${caption.facts.map((f) => `${f.field}:${f.value}`).join(',')}`
      : null
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const size = caption.graphic.size;

  const choose = async (layout: string) => {
    setSaving(true);
    onSaving?.(true);
    setMessage(null);
    try {
      const res = await fetch(`/ours/captions/${caption.id}/graphic`, {
        method: 'PUT',
        body: JSON.stringify({ layout }),
      });
      if (!res.ok) {
        setMessage((await readError(res)) || 'We couldn’t change the graphic. Please try again.');
        return;
      }
      // The graphic changed. If the posts can't be reloaded, the old one stays
      // on screen, so say so (QA R13-001: a failed reload leaves the posts).
      try {
        await onChanged();
      } catch {
        setMessage('We changed the graphic, but couldn’t show it. Reload this page to see it.');
      }
    } catch {
      setMessage('We couldn’t confirm the change. Reload this page to check the graphic.');
    } finally {
      // QA R15-004: saving lasts until the post shows its new version
      setSaving(false);
      onSaving?.(false);
    }
  };

  if (approved) {
    if (!caption.graphic.path) return null;
    return (
      <div className="flex flex-col gap-[8px]" data-testid="caption-graphic">
        <Frame caption={caption}>
          <img
            src={caption.graphic.path}
            alt="Graphic attached to this post"
            className="h-full w-full object-cover"
            data-testid="caption-graphic-image"
          />
        </Frame>
        <span className="text-[12px] text-textItemBlur">Attached to the post</span>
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
              alt={`${labelOf(caption.graphic.layout)} graphic for this post`}
              className="h-full w-full object-cover"
              data-testid="caption-graphic-image"
            />
          ) : error ? (
            <span className="px-[12px] text-center text-[12px] text-textItemBlur">
              We couldn’t draw this graphic.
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
          disabled={saving || disabled}
          onChange={(e) => choose(e.target.value)}
          data-testid="caption-graphic-layout"
          className="h-[32px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[8px] text-[13px]"
        >
          <option value="auto">Automatic</option>
          {LAYOUTS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
          <option value="none">No graphic</option>
        </select>
        {size && hasGraphic && (
          <span className="text-[12px] text-textItemBlur" data-testid="caption-graphic-info">
            {labelOf(caption.graphic.layout)}, {size.width} × {size.height} px
          </span>
        )}
      </label>
      {message && (
        <div role="alert" className="text-[13px] w-[180px] mobile:w-full">
          {message}
        </div>
      )}
    </div>
  );
};
