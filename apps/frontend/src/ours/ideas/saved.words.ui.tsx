'use client';
// OURS (2026-12-27): saved captions and hashtag groups, as the Ideas screen and
// the editor's button both show them.
import { FC, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { NAME_MAX, readHashtags, WORDS_MAX } from '@gitroom/nestjs-libraries/ours/ideas/idea.config';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { Button, Notice } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { newId, SavedWords, useIdeasAction, WordsKind } from '@gitroom/frontend/ours/ideas/ideas.hooks';

export const field = clsx(
  'w-full rounded-[10px] border border-newBorder bg-newBgColorInner px-[14px] py-[10px] text-[15px] mobile:text-[16px] leading-[1.6] outline-none', focusRing
);
export const quiet = clsx(
  'min-h-[40px] rounded-[4px] text-[14px] text-textItemBlur underline-offset-[3px] hover:text-newTextColor hover:underline', focusRing
);
export const link = clsx('rounded-[4px] underline underline-offset-4', focusRing);

// Instagram's own limit for one post since December 2025 (maxHashtags in
// caption.plan.ts, which the posts we write keep to)
const INSTAGRAM_HASHTAGS = 5;

export const Problem: FC<{ children: string | null }> = ({ children }) =>
  children && <div role="alert" className="text-[14px] leading-[1.6]">{children}</div>;

export const LoadProblem: FC<{ error: Error; retry: () => unknown }> = ({ error, retry }) => (
  <Notice tone="attention">
    {error instanceof BusinessSwitchedError ? (
      'You switched to another business in another tab or window. Reload this page to see what it has saved.'
    ) : (
      <>
        We couldn’t load what you’ve saved.{' '}
        <button type="button" className={link} onClick={() => retry()}>Try again</button>
      </>
    )}
  </Notice>
);

export const HashtagChips: FC<{ tags: string[] }> = ({ tags }) => (
  <ul className="flex flex-wrap gap-[6px]">
    {tags.map((tag) => (
      <li key={tag} className="max-w-full rounded-full bg-newBgLineColor px-[10px] py-[3px] text-[14px] [overflow-wrap:anywhere]">
        {tag}
      </li>
    ))}
  </ul>
);

export const SavedWordsForm: FC<{
  kind: WordsKind;
  // the one being changed
  saved?: SavedWords;
  // offered as a new caption, such as the words in the post
  initialText?: string;
  onSaved: () => unknown;
  onCancel: () => void;
}> = ({ kind, saved, initialText = '', onSaved, onCancel }) => {
  const action = useIdeasAction();
  const organizationId = useUser()?.orgId;
  const labels = useId();
  const id = useRef(saved?.id ?? newId());
  const [name, setName] = useState(saved?.name ?? '');
  const [text, setText] = useState(saved?.text ?? initialText.slice(0, WORDS_MAX));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const hashtags = kind === 'HASHTAGS';
  const tags = hashtags ? readHashtags(text) : [];
  const empty = hashtags ? !tags.length : !text.trim();

  const save = async () => {
    if (empty || saving) return;
    setSaving(true);
    const error = await action(`/saved-words/${id.current}`, 'PUT', { kind, name, text, organizationId });
    if (!error) await onSaved();
    setSaving(false);
    setProblem(error);
  };

  return (
    <div className="flex flex-col gap-[14px]" data-testid="saved-words-form">
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={`${labels}-text`} className="text-[14px] font-[600]">{hashtags ? 'Hashtags' : 'Caption'}</label>
        <textarea
          id={`${labels}-text`}
          autoFocus
          readOnly={saving}
          rows={hashtags ? 3 : 5}
          maxLength={WORDS_MAX}
          className={field}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={hashtags ? 'Type them with spaces between, with or without the #' : undefined}
        />
      </div>
      {!!tags.length && (
        <div className="flex flex-col gap-[8px]" data-testid="saved-words-hashtags">
          <HashtagChips tags={tags} />
          {tags.length > INSTAGRAM_HASHTAGS && (
            <p className="text-[14px] leading-[1.6] text-textItemBlur">
              That’s {tags.length} hashtags. Instagram allows up to {INSTAGRAM_HASHTAGS} in one post.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={`${labels}-name`} className="text-[14px] font-[600]">
          Name <span className="font-[400] text-textItemBlur">(optional, only you see it)</span>
        </label>
        <input
          id={`${labels}-name`}
          type="text"
          readOnly={saving}
          maxLength={NAME_MAX}
          className={field}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
          }}
        />
      </div>
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap items-center gap-[14px]">
        <Button primary disabled={empty || saving} onClick={save}>
          {saving ? 'Saving…' : saved ? 'Save changes' : hashtags ? 'Save hashtags' : 'Save caption'}
        </Button>
        <button type="button" className={quiet} disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
};

// The words themselves: the first lines of a caption, or the hashtags.
export const WordsPreview: FC<{ name?: string; text: string; short?: boolean }> = ({ name, text, short }) => (
  <span className="flex min-w-0 flex-col gap-[2px]">
    {!!name && <span className="text-[15px] font-[600] [overflow-wrap:anywhere]">{name}</span>}
    <span className={clsx('whitespace-pre-line text-[14px] leading-[1.6] [overflow-wrap:anywhere]', short && 'line-clamp-3', !!name && 'text-textItemBlur')}>
      {text}
    </span>
  </span>
);
