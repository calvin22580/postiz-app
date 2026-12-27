// OURS: slim footer with the "Source code" link our AGPL licence calls for.
// OURS (2026-12-22): also where a new owner's first week shows on every
// signed-in screen (nothing for anyone else).
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { FirstWeekPrompt } from '@gitroom/frontend/ours/first-week/first.week.prompt';

export const OursFooter = () => (
  <footer className="flex flex-wrap items-center justify-end mobile:justify-start gap-[16px] px-[8px] pt-[8px] text-[12px] text-textItemBlur">
    <FirstWeekPrompt />
    <a
      href={brand.sourceCodeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:text-newTextColor underline-offset-2 hover:underline"
    >
      Source code
    </a>
  </footer>
);
