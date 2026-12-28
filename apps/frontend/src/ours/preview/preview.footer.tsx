// OURS (2026-12-27): under a post's preview page, for the people it was shared
// with: a way to report it, without an account, and our terms.
import { FC } from 'react';
import { getT } from '@gitroom/react/translation/get.translation.service.backend';
import { legalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';

const LINK = 'underline hover:text-newTextColor';

export const PreviewFooter: FC<{ previewId: string }> = async ({ previewId }) => {
  const t = await getT();
  const { contactEmail } = legalFacts();
  return (
    <footer className="flex flex-wrap gap-x-[16px] gap-y-[8px] px-[20px] py-[12px] text-[13px] text-textItemBlur">
      <a className={LINK} href={`mailto:${contactEmail}?subject=${encodeURIComponent(`Report the page /p/${previewId}`)}`}>
        {t('ours_preview_report', 'Report this page')}: {contactEmail}
      </a>
      <a className={LINK} href={legalPaths.terms}>{t('ours_preview_terms', 'Terms')}</a>
    </footer>
  );
};
