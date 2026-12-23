'use client';

import { Tooltip } from 'react-tooltip';
export const ToolTip = () => {
  return <Tooltip className="z-[200] whitespace-pre-line max-w-[calc(100vw_-_16px)]" id="tooltip" />; // OURS (2026-12-23): a long tip wraps within a phone screen instead of widening the page
};
