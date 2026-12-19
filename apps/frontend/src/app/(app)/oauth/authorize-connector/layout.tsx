// OURS: full-screen frame for the assistant connector's consent screen (the
// same shape as upstream's /oauth/authorize layout, in our colour tokens).
import { ReactNode } from 'react';

export default async function ConsentLayout({ children }: { children: ReactNode }) {
  return <div className="bg-newBgColorInner flex flex-1 min-h-screen w-screen">{children}</div>;
}
