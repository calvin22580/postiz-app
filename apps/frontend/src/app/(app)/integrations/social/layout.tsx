import { ReactNode } from 'react';

export default async function IntegrationLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    /* OURS (2026-12-27): "k-connect" (ours/brand/app.look.ts) dresses this dark-only screen in the colours of the app */
    <div className="k-connect flex flex-1 min-h-screen w-screen">
      {children}
    </div>
  );
}
