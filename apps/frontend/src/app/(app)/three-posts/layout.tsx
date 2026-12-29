// OURS (2026-12-27): the frame round our free "three posts" page. Dark, like
// the sign-up screens it leads to.
import { ReactNode } from 'react';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import { OursAuthLinks } from '@gitroom/frontend/ours/brand/auth.panel';

export default function ThreePostsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="dark contents">
      <div className="flex min-h-screen w-full flex-col bg-[#0E0E0E] text-white">
        <header className="mx-auto w-full max-w-[1120px] px-[20px] py-[24px]">
          <LogoTextComponent />
        </header>
        <main className="mx-auto w-full max-w-[1120px] flex-1 px-[20px] pb-[64px] pt-[24px]">{children}</main>
        <footer className="px-[20px] pb-[32px]">
          <OursAuthLinks />
        </footer>
      </div>
    </div>
  );
}
