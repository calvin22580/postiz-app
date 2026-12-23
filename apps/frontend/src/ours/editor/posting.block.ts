'use client';
// OURS (2026-12-23): lets a channel's settings grey out the editor's post
// buttons, with the reason on hover. TikTok's guidelines require it when "This
// post promotes a brand, product or service" is on and neither choice is
// ticked; the check on saving only answered after the press. Saving a draft
// stays possible.
import { useEffect } from 'react';
import { create } from 'zustand';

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
export const usePostingBlock = (): string | undefined =>
  useBlocks((blocks) => Object.values(blocks)[0]);
