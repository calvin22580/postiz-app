'use client';
// OURS (2026-12-21): says what List → All includes (QA round 7, R07-004). All
// is every post dated from now on, whatever its state, plus drafts and failed
// posts of any date (ours/publishing/list.window.ts). So a published post
// moved to a later date is listed under All too, and the note doesn't say
// All leaves published posts out. Posts that went out earlier are only under
// Published, newest first; adding them to All, which lists oldest first,
// would push everything still to come behind the business's whole history.
// A repeating post is listed once, at its next occurrence from now
// (ours/publishing/repeating.posts.ts, QA R11-001).
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// the English text, also the fallback when a language has no translation
export const LIST_ALL_NOTE =
  'All shows every post dated from now on, plus drafts and failed posts from any date. A repeating post is listed once, at its next date. To see posts that have already gone out, choose Published.';

export const ListFilterNote: FC<{ state: string }> = ({ state }) => {
  const t = useT();
  return state === 'all' ? (
    <p
      className="text-center text-[13px] leading-[1.5] text-textItemBlur px-[10px] mt-[10px]"
      data-testid="list-filter-note"
    >
      {t('ours_list_all_note', LIST_ALL_NOTE)}
    </p>
  ) : null;
};
