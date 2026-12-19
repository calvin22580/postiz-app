// OURS: slim footer with the "Source code" link our AGPL licence calls for,
// and (2026-12-19) "Cookie settings" with the analytics question, when on.
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { OursAnalyticsConsent } from '@gitroom/frontend/ours/analytics/consent';

export const OursFooter = () => (
  <footer className="flex justify-end gap-[16px] px-[8px] pt-[8px] text-[12px] text-textItemBlur">
    <OursAnalyticsConsent />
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
