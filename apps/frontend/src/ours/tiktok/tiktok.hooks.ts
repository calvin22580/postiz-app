'use client';
// OURS: data for our TikTok posting panel. TikTok's guidelines ask for the
// creator info to be queried each time the panel opens, so it is fetched when
// the panel mounts and on focus, never served from an old cache.
import useSWR from 'swr';
import { useEffect, useState } from 'react';
import { useCustomProviderFunction } from '@gitroom/frontend/components/launches/helpers/use.custom.provider.function';
import { useIntegration } from '@gitroom/frontend/components/launches/helpers/use.integration';
import type { TiktokCreatorInfo } from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.settings.dto';

export const useTiktokCreatorInfo = () => {
  const { integration } = useIntegration();
  const customFunc = useCustomProviderFunction();
  return useSWR<TiktokCreatorInfo>(
    integration?.id ? `ours-tiktok-creator-${integration.id}` : null,
    () => customFunc.get('creatorInfo'),
    { revalidateOnMount: true, dedupingInterval: 0 }
  );
};

// Length in seconds of the video at `path`, read from its metadata only.
export const useVideoDuration = (path?: string) => {
  const [duration, setDuration] = useState<number>();
  useEffect(() => {
    setDuration(undefined);
    if (!path) {
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => setDuration(video.duration);
    video.src = path;
    return () => {
      video.onloadedmetadata = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [path]);
  return duration;
};
