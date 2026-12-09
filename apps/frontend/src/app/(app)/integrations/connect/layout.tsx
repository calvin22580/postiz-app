import { Metadata } from 'next';
import { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Connect Channel',
};

export default async function ConnectLinkLayout({
  children,
}: {
  children: ReactNode;
}) {
  // w-full: the page can be taller than a small window, and w-screen then adds
  // a horizontal scrollbar next to the vertical one
  return (
    /* OURS (2026-12-09): "dark" keeps this dark-only screen dark now that the app defaults to light */
    <div className="dark bg-[#0B0A0A] flex flex-1 min-h-screen w-full">
      {children}
    </div>
  );
}
