'use client';
import { FC, ReactNode, useEffect, useState } from 'react';
import { useTranslationSettings } from '@gitroom/react/translation/get.transation.service.client';

export const HtmlComponent: FC = () => {
  const settings = useTranslationSettings();
  const [dir, setDir] = useState(settings.language ? settings.dir() : 'ltr'); // OURS (2026-12-27): i18next answers 'rtl' before it knows the language, which flipped every first page load

  useEffect(() => {
    settings.on('languageChanged', (lng) => {
      document.documentElement.lang = lng; // OURS (2026-12-28): the page's language changes without a reload
      setDir(settings.dir());
    });
  }, []);

  useEffect(() => {
    const htmlElement = document.querySelector('html');
    if (htmlElement) {
      htmlElement.setAttribute('dir', dir);
    }
  }, [dir]);

  return null;
};
