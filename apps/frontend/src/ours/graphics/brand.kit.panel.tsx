'use client';
// OURS: "Your graphics": the brand colour and logo every post graphic uses.
import { ChangeEvent, FC, useEffect, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { WeekOption } from '@gitroom/frontend/ours/captions/week.option';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import {
  BrandKit,
  useBrandKit,
  useBrandLogo,
} from '@gitroom/frontend/ours/graphics/graphics.hooks';

const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_LOGO_MB = 3;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reader.onabort = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const SmallButton: FC<{
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  children: React.ReactNode;
}> = ({ onClick, disabled, primary, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={clsx(
      'h-[34px] px-[14px] rounded-full text-[14px] font-[600] whitespace-nowrap',
      primary ? 'bg-btnPrimary text-white' : 'border border-newBorder',
      disabled && 'opacity-60'
    )}
  >
    {children}
  </button>
);

const LogoPreview: FC<{ kit: BrandKit }> = ({ kit }) => {
  const { data: src } = useBrandLogo(kit.hasLogo ? kit.updatedAt || 'logo' : null);
  if (!kit.hasLogo) {
    return (
      <div className="h-[56px] w-[96px] rounded-[8px] border border-dashed border-newBorder flex items-center justify-center text-[12px] text-textItemBlur">
        No logo
      </div>
    );
  }
  return (
    <div className="h-[56px] min-w-[56px] max-w-[160px] rounded-[8px] bg-white border border-newBorder flex items-center justify-center p-[6px]">
      {src ? (
        <img src={src} alt="Your logo" className="max-h-full max-w-full object-contain" data-testid="brand-logo" />
      ) : (
        <div className="h-full w-[60px] rounded-[4px] bg-newBgLineColor animate-pulse" />
      )}
    </div>
  );
};

// onSaved: the weekly posts reload, since each post's version includes the
// brand kit its graphic is drawn with (QA R11-003). QA R15-004: onBusy says
// when a change is saving, until the posts have reloaded, so approvals wait
// for it; locked holds changes while posts are being approved or changed.
export const BrandKitPanel: FC<{
  onSaved?: () => unknown;
  onBusy?: (busy: boolean) => void;
  locked?: boolean;
  // OURS (2026-12-27): the link page uses the same colour and logo
  title?: string;
  about?: string;
}> = ({ onSaved, onBusy, locked = false, title = 'Your graphics', about = 'Use your colour and logo on post graphics.' }) => {
  const { data: kit, error, mutate } = useBrandKit();
  const fetch = useFetch();
  const fileInput = useRef<HTMLInputElement>(null);
  const [colour, setColour] = useState('');
  const [busy, setBusy] = useState<'colour' | 'logo' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!onBusy) return;
    onBusy(!!busy);
    return () => onBusy(false);
  }, [onBusy, busy]);

  useEffect(() => {
    if (kit) setColour(kit.colour);
  }, [kit?.colour]);

  if (error) {
    return (
      <div className="rounded-[18px] border border-newBorder bg-newBgColor p-[20px] text-[14px]">
        We couldn’t load your graphic settings.{' '}
        <button type="button" className="underline" onClick={() => mutate()}>
          Try again
        </button>
      </div>
    );
  }
  if (!kit) {
    return <div className="h-[46px] flex-auto rounded-[10px] bg-newBgLineColor animate-pulse" />;
  }

  // OURS (2026-12-15): each write returns the entire kit. Keep writes
  // sequential and allow an explicit retry even if no response arrives.
  const save = async (
    field: 'colour' | 'logo',
    request: () => Promise<Response>,
    fallback: string
  ) => {
    if (busy || locked) return;
    setBusy(field);
    setMessage(null);
    let saved = false;
    try {
      const res = await request();
      if (res.ok) {
        // Previews redraw because their keys include the kit's version.
        await mutate(await res.json(), { revalidate: false });
        saved = true;
      } else {
        setMessage((await readError(res)) || fallback);
      }
    } catch {
      setMessage('We couldn’t confirm the change. Check your graphics and try again.');
    }
    // QA R11-003: the panel stays busy until the posts have reloaded with
    // their new versions. A failed reload is not a failed save: the week
    // says so itself.
    if (saved) {
      try {
        await onSaved?.();
      } catch {
        // the posts stay on screen (an owner's words are open in one)
        setMessage('We saved your graphics, but couldn’t reload your posts. Reload this page to see them.');
      }
    }
    setBusy(null);
  };

  const saveColour = async () => {
    if (!HEX.test(colour)) {
      setMessage('Choose a colour like #1F5F5B.');
      return;
    }
    await save(
      'colour',
      () => fetch('/ours/brand-kit/colour', {
        method: 'PUT',
        body: JSON.stringify({ colour }),
      }),
      'We couldn’t save your colour. Please try again.'
    );
  };

  const uploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_LOGO_MB * 1024 * 1024) {
      setMessage(`Your logo is too big. Use an image under ${MAX_LOGO_MB} MB.`);
      return;
    }
    await save(
      'logo',
      async () => fetch('/ours/brand-kit/logo', {
        method: 'PUT',
        body: JSON.stringify({ dataUrl: await readAsDataUrl(file) }),
      }),
      'We couldn’t use that image. Please try a PNG or JPEG.'
    );
  };

  const removeLogo = async () => {
    await save(
      'logo',
      () => fetch('/ours/brand-kit/logo', { method: 'DELETE' }),
      'We couldn’t remove your logo. Please try again.'
    );
  };

  return (
    <WeekOption testId="brand-kit" title={title} message={message}>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        {about}
        {!kit.chosen && ' Pick your brand colour to replace the neutral grey.'}
      </p>
      <div className="flex flex-wrap items-end gap-x-[32px] gap-y-[16px]">
        <div className="flex flex-col gap-[8px]">
          <span className="text-[13px] text-textItemBlur">Brand colour</span>
          <div className="flex flex-wrap items-center gap-[8px]">
            <input
              type="color"
              disabled={!!busy}
              aria-label="Brand colour picker"
              value={HEX.test(colour) ? colour : kit.colour}
              onChange={(e) => setColour(e.target.value.toUpperCase())}
              className="h-[34px] w-[44px] cursor-pointer rounded-[8px] border border-newBorder bg-transparent p-[2px]"
            />
            <input
              type="text"
              disabled={!!busy}
              aria-label="Brand colour"
              value={colour}
              maxLength={7}
              onChange={(e) => setColour(e.target.value.trim())}
              className="h-[34px] w-[108px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[10px] text-[14px] uppercase"
            />
            {colour.toUpperCase() !== kit.colour.toUpperCase() && (
              <SmallButton primary onClick={saveColour} disabled={!!busy || locked}>
                {busy === 'colour' ? 'Saving…' : 'Save colour'}
              </SmallButton>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-[8px]">
          <span className="text-[13px] text-textItemBlur">Logo</span>
          <div className="flex flex-wrap items-center gap-[10px]">
            <LogoPreview kit={kit} />
            <input
              ref={fileInput}
              type="file"
              disabled={!!busy || locked}
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label="Upload logo"
              data-testid="brand-logo-input"
              onChange={uploadLogo}
            />
            <SmallButton onClick={() => fileInput.current?.click()} disabled={!!busy || locked}>
              {busy === 'logo' ? 'Saving…' : kit.hasLogo ? 'Change' : 'Upload logo'}
            </SmallButton>
            {kit.hasLogo && (
              <SmallButton onClick={removeLogo} disabled={!!busy || locked}>
                Remove
              </SmallButton>
            )}
          </div>
        </div>
      </div>
    </WeekOption>
  );
};
