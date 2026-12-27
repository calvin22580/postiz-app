'use client';
// OURS: the app's outline (menu, top bar, page), drawn by the server so it shows
// at once while the code and the owner's details are on their way. Upstream
// leaves the page blank until then. Same sizes as components/new-layout/
// layout.component.tsx, so little moves when the real screen takes its place.
import { FC, useEffect, useState } from 'react';
import { Logo } from '@gitroom/frontend/components/new-layout/logo';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { DidNotLoad } from '@gitroom/frontend/ours/speed/load.later';

export const OursOpening: FC = () => {
  const t = useT();
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setStuck(true), 20000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex flex-col min-h-screen min-w-screen p-[12px] mobile:p-[8px] mobile:pb-[80px]">
      {/* the server doesn't know the owner's language */}
      <span role="status" className="sr-only" suppressHydrationWarning>
        {!stuck && t('loading', 'Loading')}
      </span>
      <div className="flex-1 flex gap-[8px] mobile:gap-0">
        <div className="bg-newBgColorInner w-[80px] rounded-[12px] flex justify-center items-start mobile:hidden" aria-hidden="true">
          <Logo />
        </div>
        <div className="flex-1 bg-newBgLineColor rounded-[12px] overflow-hidden flex flex-col gap-[1px]">
          <div className="bg-newBgColorInner h-[80px] mobile:h-[64px] flex items-center px-[13px]" aria-hidden="true">
            <svg className="hidden mobile:block text-textItemBlur" width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M3 6H21M3 12H21M3 18H21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
          <div className="bg-newBgColorInner flex-1">{stuck && <DidNotLoad />}</div>
        </div>
      </div>
      {/* the height of OursFooter, which needs the owner's details */}
      <div className="pt-[8px] text-[12px]" aria-hidden="true">
        &nbsp;
      </div>
    </div>
  );
};
