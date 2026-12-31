// OURS (2026-12-27): a business's public link page, /l/<name>
// (ours/link-page). Drawn on the server, without cookies or counting visits.
export const dynamic = 'force-dynamic';
import { cache } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import { linkPageOn, PublicLinkPage } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { FOCUS, LinkPageView } from '@gitroom/frontend/ours/link-page/link.page.view';

type Props = { params: Promise<{ name: string }> };

// once for the title and the page together
const read = cache(async (name: string): Promise<PublicLinkPage | null> => {
  if (!linkPageOn()) return null;
  const res = await internalFetch(`/ours/l/${encodeURIComponent(name)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('load failed');
  return res.json();
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await read((await params).name);
  return {
    title: page?.title || 'Page not found',
    description: page?.intro || '',
    // people come from a bio, not from a search
    robots: { index: false, follow: false },
  };
}

export default async function Page({ params }: Props) {
  const page = await read((await params).name);
  if (!page) notFound();
  const logo = page.logo && `${process.env.NEXT_PUBLIC_BACKEND_URL}/ours/l/${page.name}/logo?v=${page.logo}`;
  return (
    <>
      <main>
        <LinkPageView page={page} logo={logo} />
      </main>
      <footer className="flex flex-wrap justify-center gap-x-[16px] gap-y-[8px] px-[20px] pb-[32px] text-[13px]">
        <span>Made with {brand.name}</span>
        <a className={`underline ${FOCUS}`} href={`mailto:${legalFacts().contactEmail}?subject=${encodeURIComponent(`Report the page ${page.name}`)}`}>
          Report this page
        </a>
        <a className={`underline ${FOCUS}`} href={legalPaths.privacy}>Privacy</a>
        <a className={`underline ${FOCUS}`} href={brand.sourceCodeUrl}>Source code</a>
      </footer>
    </>
  );
}
