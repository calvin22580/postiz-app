'use client';
// OURS (2026-12-21): says what List → All includes (QA round 7, R07-004). All
// is what is still to go out, plus drafts and failed posts of any date
// (ours/publishing/list.window.ts). Posts that have gone out are under
// Published, newest first; adding them to All, which lists oldest first,
// would push everything still to come behind the business's whole history.
import { FC } from 'react';

export const LIST_ALL_NOTE =
  'All shows posts still to go out, plus drafts and failed posts from any date. Posts that have gone out are under Published.';

export const ListFilterNote: FC<{ state: string }> = ({ state }) =>
  state === 'all' ? (
    <p
      className="text-center text-[13px] leading-[1.5] text-textItemBlur px-[10px] mt-[10px]"
      data-testid="list-filter-note"
    >
      {LIST_ALL_NOTE}
    </p>
  ) : null;
