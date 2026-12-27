'use client';
// OURS (2026-12-23): why a post failed, inside its editor. The calendar only
// tells it on hover, which a phone doesn't have. The reason is the calendar
// card's own (the server sends it curated), so both always read the same; the
// post opened in the editor holds the raw failure, which is never shown.
// The editor also holds the other channels the post went to, so with more than
// one, each failed channel is named. Their reasons are on their own cards.
// The names come from the whole channel list: a Day view slot hands the editor
// only the channels posting in that slot.
import { FC } from 'react';
import { platformName } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useExistingData } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { failedPostName } from '@gitroom/frontend/ours/a11y/calendar.card';
import { useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';

// the post as loaded for the editor, with the reason its calendar card has
export const withFailedReason = <T extends object>(
  data: T,
  card: { error?: string | null }
): T & { failedReason: string | null } => ({
  ...data,
  failedReason: card.error || null,
});

export const FailedPostNotice: FC = () => {
  const t = useT();
  const label = useChannelLabel();
  const { data: channels } = useIntegrationList();
  const opened = useExistingData() as ReturnType<typeof useExistingData> & {
    failedReason?: string | null;
  };
  const nameOf = (id: string) => {
    const channel = (channels || []).find((p: { id: string }) => p.id === id);
    return channel && `${platformName(channel.identifier)} (${label(channel)})`;
  };
  // another channel that can't be named is left out: its line would read as
  // the opened one's
  const siblings = (opened.siblings || []).filter((p) => nameOf(p.integration));
  const failed = [
    { ...opened, reason: opened.failedReason },
    ...siblings.map((sibling) => ({ ...sibling, reason: null })),
  ].filter(({ posts }) => posts?.[0]?.state === 'ERROR');
  if (!failed.length) {
    return null;
  }
  return (
    <div
      role="status"
      data-testid="failed-post-notice"
      className="max-h-[25vh] overflow-y-auto px-[20px] py-[12px] mobile:px-[16px] text-[14px] text-textColor border-b border-newBorder break-words"
    >
      {failed.map(({ integration, reason }) => {
        const name = siblings.length > 0 && nameOf(integration);
        return (
          <div key={integration}>
            {name && <span className="font-[600]">{name}. </span>}
            {failedPostName(t, reason)}
          </div>
        );
      })}
    </div>
  );
};
