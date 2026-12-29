'use client';
// OURS: the pieces the "What we've learned" screen is made of, shared by
// brand memory and business learning (ours/learning).
import { FC, useState } from 'react';
import clsx from 'clsx';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';

export const primary = 'h-[38px] px-[18px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-[500]';
export const quiet =
  'text-[14px] text-textItemBlur underline-offset-[3px] hover:text-newTextColor hover:underline';

export const formatDate = (date: string) => newDayjs(date).format('DD/MM/YYYY');

export const Card: FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => (
  <section
    data-testid={testId}
    className="flex flex-col gap-[16px] rounded-[14px] border border-newBorder bg-newBgColor p-[20px] mobile:p-[16px]"
  >
    {children}
  </section>
);

export const Notice: FC<{ children: React.ReactNode; tone?: 'plain' | 'attention'; testId?: string }> = ({
  children,
  tone = 'plain',
  testId,
}) => (
  <div
    data-testid={testId}
    className={clsx(
      'rounded-[10px] border px-[16px] py-[12px] text-[14px] leading-[1.6]',
      tone === 'attention' ? 'border-amber-500/40 bg-amber-500/10' : 'border-newBorder bg-newBgColor'
    )}
  >
    {children}
  </div>
);

// A few words the owner writes or changes. onSave returns the error to show,
// if any. With onCancel it opens on what is there now; without, it starts
// empty again after each save.
export const WordsEditor: FC<{
  initial: string;
  label: string;
  saveLabel: string;
  maxLength: number;
  onSave: (text: string) => Promise<string | null>;
  onCancel?: () => void;
  placeholder?: string;
  // a whole post keeps its line breaks, so Enter doesn't save it
  long?: boolean;
  children?: React.ReactNode;
  testId: string;
}> = ({ initial, label, saveLabel, maxLength, onSave, onCancel, placeholder, long, children, testId }) => {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (saving || !draft.trim()) return;
    setSaving(true);
    setError(null);
    const problem = await onSave(draft.trim());
    setSaving(false);
    if (problem) setError(problem);
    else if (!onCancel) setDraft('');
  };
  return (
    <div className="flex flex-col gap-[10px]" data-testid={testId}>
      {children}
      <textarea
        autoFocus={!!onCancel}
        readOnly={saving}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !long) {
            e.preventDefault();
            save();
          }
        }}
        rows={long ? 5 : 2}
        maxLength={maxLength}
        aria-label={label}
        placeholder={placeholder}
        className="w-full rounded-[8px] border border-newBorder bg-newBgColor px-[14px] py-[10px] text-[15px] leading-[1.5] outline-none focus:border-btnPrimary"
      />
      {error && (
        <div className="text-[14px] text-red-500" role="alert">
          {error}
        </div>
      )}
      <div className="flex items-center gap-[10px]">
        <button
          type="button"
          onClick={save}
          disabled={saving || !draft.trim()}
          className={clsx(primary, (saving || !draft.trim()) && 'opacity-60')}
        >
          {saving ? 'Saving…' : saveLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-[38px] px-[12px] text-[14px] text-textItemBlur hover:text-newTextColor">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
};
