'use client';
// OURS (2026-12-28): the Plugs tab when none of the owner's channels has a plug.
// Upstream always asks for X, LinkedIn Page, Threads or Bluesky, also when X is
// connected and its plugs are switched off, or when a channel can't be added
// here. This names only the channels that have a plug and that Add Channel
// offers, and keeps upstream's button (the children) for when there is one.
import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useOfferedChannels } from '@gitroom/frontend/ours/first-week/first.week.hooks';

type T = (key: string, fallback: string, options?: Record<string, unknown>) => string;

interface ChannelPlugs {
  identifier: string;
  name: string;
}

const oneOf = (t: T, names: string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(', ')} ${t('ours_plugs_or', 'or')} ${names[names.length - 1]}`
    : names[0];

export const NoPlugs: FC<{ plugs?: ChannelPlugs[]; children: ReactNode }> = ({ plugs, children }) => {
  const t = useT() as unknown as T;
  const { data: offered } = useOfferedChannels();
  const names = (plugs || [])
    .filter((plug) => offered?.some((channel) => channel.identifier === plug.identifier))
    .map((plug) => plug.name);
  return (
    <>
      <div className="text-textColor">
        {t('ours_plugs_none', 'None of your channels can use plugs.')}
        {!!names.length && (
          <>
            <br />
            {t('ours_plugs_add', 'To use one, add {{channels}}.', { channels: oneOf(t, names) })}
          </>
        )}
      </div>
      {/* on a phone the button's label takes two lines */}
      {!!names.length && (
        <div className="[&>button]:h-auto [&>button]:min-h-[40px] [&>button]:py-[8px]">{children}</div>
      )}
    </>
  );
};
