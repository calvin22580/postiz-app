'use client';
// OURS (2026-12-23): which Settings section is open. The one asked for
// (`?tab=` or a click) opens while it is offered, and Global Settings
// otherwise. So a section that is offered a moment later still opens (Teams,
// once the app knows there is someone else in the business), and one that goes
// away doesn't stay open without its tab.
import { useState } from 'react';

export const useOpenSection = (
  sections: Array<{ tab: string }>,
  requested: string | null
) => {
  const [chosen, choose] = useState(requested || 'global_settings');
  const open = sections.some((p) => p.tab === chosen)
    ? chosen
    : 'global_settings';
  return [open, choose] as const;
};
