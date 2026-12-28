'use client';

import { Tooltip } from 'react-tooltip';
export const ToolTip = () => {
  return <Tooltip className="z-[200] whitespace-pre-line mobile:max-w-[90vw]" id="tooltip" />; // OURS (2026-12-27): a long one widened the whole page on phones, off the side of the screen
};
