// OURS: slim footer with the "Source code" link our AGPL licence calls for.
// OURS (2026-12-22): also where a new owner's first week shows on every
// signed-in screen (nothing for anyone else).
// OURS (2026-12-25): and the Help button in the corner of the screen. The end
// padding keeps the links clear of it; on phones it sits below them, and on
// the plan screen it joins them (support.button.tsx).
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { AnalyticsOwner, CookieSettings } from '@gitroom/frontend/ours/analytics/consent';
import { FirstWeekPrompt } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { SupportButton } from '@gitroom/frontend/ours/support/support.button';

export const OursFooter = () => (
  <footer className="flex flex-wrap items-center justify-end mobile:justify-start gap-[16px] ps-[8px] pe-[124px] pt-[8px] mobile:pe-[8px] text-[12px] text-textItemBlur">
    <FirstWeekPrompt />
    <a
      href={brand.sourceCodeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:text-newTextColor underline-offset-2 hover:underline"
    >
      Source code
    </a>
    <CookieSettings className="hover:text-newTextColor underline-offset-2 hover:underline" />
    <AnalyticsOwner />
    <SupportButton />
  </footer>
);
