'use client';

import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { useMenuItem } from '@gitroom/frontend/components/layout/top.menu';
import { WhichBusiness } from '@gitroom/frontend/ours/team/which.business'; // OURS (2026-12-28)
export const Title = () => {
  const path = usePathname();
  const { all: menuItems } = useMenuItem();
  const currentTitle = useMemo(() => {
    return menuItems.find((item) => path.indexOf(item.path) > -1)?.name;
  }, [path]);

  return <div className="min-w-0"><h1 className="truncate">{currentTitle}</h1><WhichBusiness /></div>; // OURS (2026-12-28): on phones, which business this is
};
