'use client';
// OURS: the building blocks "Your photos" and its adverts share (photo
// touch-ups).
import { FC } from 'react';
import clsx from 'clsx';
import type { PhotosOn } from '@gitroom/frontend/ours/photos/photos.hooks';

export const fieldClass = 'h-[38px] rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px]';

export const Notice: FC<{ children: React.ReactNode; tone?: 'plain' | 'demo'; role?: 'alert'; testId?: string }> = ({
  children,
  tone = 'plain',
  role,
  testId,
}) => (
  <div
    role={role}
    data-testid={testId}
    className={clsx(
      'rounded-[10px] border px-[14px] py-[10px] text-[14px] leading-[1.6]',
      tone === 'plain' ? 'border-newBorder bg-newBgColorInner' : 'border-amber-500/40 bg-amber-500/10'
    )}
  >
    {children}
  </div>
);

export const Badge: FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => (
  <span
    className="rounded-full border border-newBorder px-[8px] py-[1px] text-[12px] font-[500] text-textItemBlur"
    data-testid={testId}
  >
    {children}
  </span>
);

const TextField: FC<{
  label: string;
  value: string;
  max: number;
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  className?: string;
  testId: string;
}> = ({ label, value, max, onChange, placeholder, disabled, className, testId }) => (
  <label className={clsx('flex flex-col gap-[6px]', className)}>
    <span className="flex justify-between gap-[8px] text-[13px] text-textItemBlur">
      <span>{label}</span>
      <span>
        {value.length} / {max}
      </span>
    </span>
    <input
      type="text"
      value={value}
      maxLength={max}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      data-testid={testId}
      className={fieldClass}
    />
  </label>
);

// the words over a photo or advert, and the smaller line under them
export const WordsFields: FC<{
  options: NonNullable<PhotosOn['words']>;
  label: string;
  text: string;
  onText: (value: string) => void;
  line: string;
  onLine: (value: string) => void;
  placeholders: [string, string];
  disabled?: boolean;
  className?: string;
  testId: string;
}> = ({ options, label, text, onText, line, onLine, placeholders, disabled, className, testId }) => (
  <>
    <TextField
      label={label}
      value={text}
      max={options.max}
      onChange={onText}
      placeholder={placeholders[0]}
      disabled={disabled}
      className={className}
      testId={`${testId}-text`}
    />
    <TextField
      label="Smaller line, if you like"
      value={line}
      max={options.lineMax}
      onChange={onLine}
      placeholder={placeholders[1]}
      disabled={disabled}
      className={className}
      testId={`${testId}-line`}
    />
  </>
);

export const LogoField: FC<{
  hasLogo: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testId: string;
}> = ({ hasLogo, checked, onChange, disabled, testId }) => (
  <label className="flex items-start gap-[10px] text-[14px] leading-[1.5]">
    <input
      type="checkbox"
      checked={checked && hasLogo}
      disabled={!hasLogo || disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
      data-testid={testId}
    />
    <span>
      Add your logo
      {!hasLogo && <span className="text-textItemBlur"> (upload it under “Your graphics” first)</span>}
    </span>
  </label>
);
