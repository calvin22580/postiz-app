// OURS (2026-12-27): how a link page looks. The public page and the preview
// beside its form both draw it here, so the owner sees what visitors will.
// No state and no script of ours: it is plain links.
import { FC } from 'react';
import { textColourOn } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { dialled, PublicLinkPage } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';

// the shared stylesheet hides the browser's own outline
export const FOCUS = 'focus-visible:ring-2 focus-visible:ring-[#14181C] focus-visible:ring-offset-2';

const Tap: FC<{ href: string; colour: string; filled?: boolean; children: string }> = ({ href, colour, filled, children }) => (
  <a
    href={href}
    // the owner chose where it goes, not us
    rel="nofollow noopener noreferrer ugc"
    className={`flex min-h-[54px] items-center justify-center rounded-[14px] border border-black/15 px-[18px] py-[12px] text-center text-[17px] font-[600] leading-[1.3] [overflow-wrap:anywhere] ${FOCUS}`}
    style={filled ? { backgroundColor: colour, color: textColourOn(colour) } : { backgroundColor: '#FFFFFF', color: '#14181C' }}
  >
    {children}
  </a>
);

export type ShownLinkPage = Omit<PublicLinkPage, 'name' | 'logo'>;

export const LinkPageView: FC<{ page: ShownLinkPage; logo: string | null; heading?: 'h1' | 'p' }> = ({
  page: { title, intro, phone, whatsapp, email, links, posts, colour },
  logo,
  heading: Heading = 'h1',
}) => (
  <div className="mx-auto flex w-full max-w-[480px] flex-col gap-[28px] px-[20px] py-[40px] text-[#14181C]">
    <div className="flex flex-col items-center gap-[12px] text-center">
      {logo && <img src={logo} alt="" className="max-h-[96px] max-w-[200px] object-contain" />}
      <Heading className="text-[28px] font-[700] leading-[1.2] [overflow-wrap:anywhere]">{title}</Heading>
      {intro && <p className="text-[17px] leading-[1.5] [overflow-wrap:anywhere]">{intro}</p>}
    </div>
    <div className="flex flex-col gap-[12px]">
      {phone && <Tap href={`tel:${dialled(phone)}`} colour={colour} filled>{`Call ${phone}`}</Tap>}
      {whatsapp && <Tap href={`https://wa.me/${dialled(whatsapp).slice(1)}`} colour={colour} filled={!phone}>Message us on WhatsApp</Tap>}
      {email && <Tap href={`mailto:${email}`} colour={colour} filled={!phone && !whatsapp}>Email us</Tap>}
      {links.map(({ label, url }, i) => (
        <Tap key={i} href={url} colour={colour}>{label}</Tap>
      ))}
    </div>
    {posts.length > 0 && (
      <div className="flex flex-col gap-[12px]">
        <h2 className="text-center text-[17px] font-[600]">Latest posts</h2>
        <div className="grid grid-cols-3 gap-[6px]">
          {posts.map((post) => (
            <a key={post.image} href={post.url} rel="nofollow noopener noreferrer ugc" className={`block overflow-hidden rounded-[8px] bg-black/5 ${FOCUS}`}>
              <img src={post.image} alt={post.text || 'One of our posts'} loading="lazy" className="aspect-square w-full object-cover" />
            </a>
          ))}
        </div>
      </div>
    )}
  </div>
);
