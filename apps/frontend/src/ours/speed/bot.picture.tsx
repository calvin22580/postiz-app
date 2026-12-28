'use client';
// OURS: changing a channel's name and picture (with the media library), fetched
// when it is opened from the channel's menu.
import { ComponentProps } from 'react';
import dynamic from 'next/dynamic';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { part } from '@gitroom/frontend/ours/speed/load.later';
import type { BotPicture as Real } from '../../components/launches/bot.picture';

export const BotPicture = dynamic<ComponentProps<typeof Real>>(
  () => part(() => import('../../components/launches/bot.picture'), 'BotPicture'),
  { ssr: false, loading: () => <LoadingComponent /> }
);
