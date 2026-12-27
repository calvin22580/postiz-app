'use client';
// OURS (2026-12-23): lets a channel's settings grey out the editor's post
// buttons and say why. TikTok's guidelines require it when "This post promotes
// a brand, product or service" is on and neither choice is ticked; the check on
// saving only answered after the press. Saving a draft stays possible.
import { FC, useEffect } from 'react';
import { create } from 'zustand';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { useComposerChannelLabel } from '@gitroom/frontend/ours/channels/composer.channel.label';

const useBlocks = create<Record<string, string>>(() => ({}));

// In a channel's settings: no reason, no block. Removing the channel or
// closing the editor lifts it.
export const useBlockPosting = (channelId?: string, reason?: string) => {
  useEffect(() => {
    if (!channelId || !reason) return;
    useBlocks.setState({ [channelId]: reason });
    return () => {
      const { [channelId]: _, ...others } = useBlocks.getState();
      useBlocks.setState(others, true);
    };
  }, [channelId, reason]);
};

// In the editor: why the post can't go out yet, if anything stops it.
// `applies` leaves out channels this save won't send. With several channels
// chosen the reason names the one to fix; with one it is the platform's exact
// words, which TikTok asks for.
export const usePostingBlock = (
  applies: (channelId: string) => boolean
): string | undefined => {
  const blocks = useBlocks();
  const selected = useLaunchStore((state) => state.selectedIntegrations);
  const channelLabel = useComposerChannelLabel();
  const [channelId, reason] =
    Object.entries(blocks).find(([id]) => applies(id)) || [];
  const channel = selected.find((p) => p.integration.id === channelId);
  return channel && selected.length > 1
    ? `${channelLabel(channel.integration)}: ${reason}`
    : reason;
};

// The reason in words above the post buttons, for keyboards, screen readers
// and touch screens, where nothing shows on hover.
export const POSTING_BLOCK_NOTE = 'posting-block-note';
export const PostingBlockNote: FC<{ reason?: string }> = ({ reason }) => (
  <div role="status" className="mobile:hidden">
    {!!reason && (
      <div
        id={POSTING_BLOCK_NOTE}
        className="border-t border-newBorder px-[20px] py-[10px] text-end text-[13px] text-textColor"
      >
        {reason}
      </div>
    )}
  </div>
);
