'use client';
// OURS (2026-12-27): a post sent to three Pages showed as three identical rows,
// told apart only by a small picture. List and Day name the channel under the
// text, once the business has more than one. The picture's alt text already
// names it to a screen reader.
import { FC } from 'react';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';

export const useCardChannel = (display: string, name?: string) => {
  const { data } = useIntegrationList();
  return display === 'day' && data?.length > 1 ? name : undefined;
};

export const CardChannel: FC<{ name?: string }> = ({ name }) =>
  name ? (
    <div className="truncate text-start text-[12px] text-textItemBlur" data-testid="card-channel" aria-hidden="true">
      {name}
    </div>
  ) : null;
