'use client';
// OURS: the language button in the top bar. Upstream's brings a component
// library, every country's name and a flag from cdn.jsdelivr.net to each page,
// for one small picture. The British flag is drawn here; the list of languages,
// and other languages' flags, are upstream's, fetched when they are needed.
import { FC } from 'react';
import dynamic from 'next/dynamic';
import i18next from 'i18next';
import { fallbackLng } from '@gitroom/react/translation/i18n.config';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { part } from '@gitroom/frontend/ours/speed/load.later';

const real = () => import('../../components/layout/language.component');

const Upstream = dynamic(() => part(real, 'LanguageComponent', () => null), {
  ssr: false,
  loading: () => <div className="h-[22px] w-[22px]" />,
});

export const ChangeLanguageComponent = dynamic(() => part(real, 'ChangeLanguageComponent'), {
  ssr: false,
  loading: () => <LoadingComponent />,
});

export const LanguageComponent: FC = () => {
  const modal = useModals();
  const t = useT();
  if ((i18next.resolvedLanguage || fallbackLng) !== 'en') return <Upstream />;
  const title = t('change_language', 'Change Language');
  return (
    <button
      type="button"
      aria-label={title}
      onClick={() => modal.openModal({ title, withCloseButton: true, children: <ChangeLanguageComponent /> })}
      className="rounded-full overflow-hidden h-[22px] w-[22px]"
    >
      <svg viewBox="0 0 30 30" width="22" height="22" aria-hidden="true">
        <path fill="#012169" d="M0 0h30v30H0z" />
        <path stroke="#fff" strokeWidth="6" d="m0 0 30 30M30 0 0 30" />
        <path stroke="#C8102E" strokeWidth="2.5" d="m0 0 30 30M30 0 0 30" />
        <path stroke="#fff" strokeWidth="10" d="M15 0v30M0 15h30" />
        <path stroke="#C8102E" strokeWidth="6" d="M15 0v30M0 15h30" />
      </svg>
    </button>
  );
};
