'use client';

import { FC } from 'react';
export const VideoFrame: FC<{
  url: string;
  autoplay?: boolean;
}> = (props) => {
  const { url } = props;
  return (
    <video
      className="w-full h-full object-cover rounded-[4px]"
      src={url + '#t=0.1'}
      preload="metadata"
      autoPlay={!!props?.autoplay}
      controls={!!props?.autoplay} // OURS (2026-12-27): iPhones don't start a video with sound by themselves
      playsInline={true} // OURS (2026-12-27): iPhones play a video full screen without it
    />
  );
};
