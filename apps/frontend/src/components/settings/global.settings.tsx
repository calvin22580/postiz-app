'use client';

import React from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import dynamic from 'next/dynamic';
import AuthenticationComponent from '@gitroom/frontend/components/settings/authentication.component';
import EmailNotificationsComponent from '@gitroom/frontend/components/settings/email-notifications.component';
import ShortlinkPreferenceComponent from '@gitroom/frontend/ours/settings/shortlink.preference'; // OURS (2026-12-27): left out while no link shortener is set up
import DeleteAccountComponent from '@gitroom/frontend/components/settings/delete-account.component';
import { OursTwoStepSettings } from '@gitroom/frontend/ours/two-step/two.step.settings'; // OURS (2026-12-27): two-step login

const MetricComponent = dynamic(
  () => import('@gitroom/frontend/components/settings/metric.component'),
  {
    ssr: false,
  }
);

export const GlobalSettings = () => {
  const t = useT();
  return (
    <div className="flex flex-col">
      <h3 className="text-[20px]">{t('global_settings', 'Global Settings')}</h3>
      <AuthenticationComponent />
      <OursTwoStepSettings />{/* OURS (2026-12-27): hidden until it is switched on */}
      <MetricComponent />
      <EmailNotificationsComponent />
      <ShortlinkPreferenceComponent />
      <DeleteAccountComponent />
    </div>
  );
};
