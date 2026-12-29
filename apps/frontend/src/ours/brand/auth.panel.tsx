// OURS (2026-12-16): Introduce scheduling and keep invitation requests separate from setup.
// OURS: right-hand panel of the sign-up and log-in pages. Replaces upstream's
// marketing claims and third-party testimonials, which are not ours to make.
// Story Mode (ours/design-language): violet panel, highlighted headline.
// Also the About and legal links, which phones get under the form (the panel
// is hidden on narrow screens), and what to do while sign-up is closed.
import { FC } from 'react';
import clsx from 'clsx';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { CookieSettings } from '@gitroom/frontend/ours/analytics/consent';
import { StickerK } from '@gitroom/frontend/ours/brand/sticker.k';

// About, the legal pages and the source code: platform reviewers and owners
// must reach them from the sign-in screens at every width.
export const OursAuthLinks: FC<{ className?: string }> = ({ className }) => (
  <nav
    aria-label="About and legal"
    className={clsx(
      'flex flex-wrap justify-center gap-x-[16px] gap-y-[6px] pt-[8px] text-[13px]',
      className
    )}
  >
    {[
      { href: legalPaths.about, label: 'About' },
      { href: legalPaths.privacy, label: 'Privacy policy' },
      { href: legalPaths.terms, label: 'Terms of service' },
      { href: legalPaths.dataDeletion, label: 'Delete your data' },
    ].map((link) => (
      <a
        key={link.href}
        href={link.href}
        className="text-white underline-offset-2 hover:underline"
      >
        {link.label}
      </a>
    ))}
    <a
      href={brand.sourceCodeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="text-white underline-offset-2 hover:underline"
    >
      Source code
    </a>
    <CookieSettings className="text-white underline-offset-2 hover:underline" />
  </nav>
);

// While sign-up is closed (DISABLE_REGISTRATION), upstream's sign-up page
// says only "Registration is disabled". Say how to get in instead.
export const OursRegistrationClosed = () => {
  const email = legalFacts().contactEmail;
  return (
    <div className="mt-[20px] flex flex-col items-center gap-[10px] text-center" data-testid="registration-closed">
      <p className="text-[15px] leading-[1.5]">
        {brand.name} is in early access. We invite a few businesses at a time.
      </p>
      <p className="text-[15px] leading-[1.5]">
        Email us to request an invitation. Tell us which channels you’d
        like to schedule posts for. Leave out customer details and passwords.
      </p>
      <a
        href={`mailto:${email}?subject=${encodeURIComponent(`Early access to ${brand.name}`)}`}
        className="rounded-full px-[20px] py-[10px] text-[15px] font-[600] text-white"
        style={{ backgroundColor: brand.colour }}
      >
        Ask for early access
      </a>
      <span className="select-text text-[14px] [overflow-wrap:anywhere]">{email}</span>
    </div>
  );
};

const WHAT_YOU_GET = [
  'One calendar for every post',
  'Post to several channels at once',
  'Check a preview before it goes out',
  'Help by email',
];

export const OursAuthPanel = () => (
  // the parent column has 88px of top padding
  // (upstream's auth/layout.tsx); the panel fills the column, in the brand colour
  <div
    className="-mt-[88px] flex w-full flex-1 items-center justify-center rounded-[12px] text-white"
    style={{ backgroundColor: brand.colour }}
  >
    <div className="flex flex-col items-center gap-[24px] max-w-[520px] px-[20px] text-center">
      <StickerK size={72} />
      <h2 className="k-display flex flex-col items-center gap-[6px] text-[34px] leading-[1.15]">
        <span className="rounded-[6px] bg-[#FFE15A] px-[10px] py-[2px] text-[#121212]">
          Your posts.
        </span>
        <span className="rounded-[6px] bg-white px-[10px] py-[2px] text-[#121212]">
          Your schedule.
        </span>
      </h2>
      {/* OURS (2026-12-27): what they get, in the words of our website's plan cards. How to do it is for the app to say. */}
      <ul className="flex flex-col gap-[12px] text-start text-[18px] leading-[1.4]">
        {WHAT_YOU_GET.map((line) => (
          <li key={line} className="flex items-start gap-[12px]">
            <svg className="mt-[2px] shrink-0" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" stroke="#FFE15A" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {line}
          </li>
        ))}
      </ul>
      <span className="k-hand -rotate-2 text-[26px] leading-none text-[#FFE15A]" aria-hidden="true">
        you’re always in charge
      </span>
      <OursAuthLinks />
    </div>
  </div>
);
