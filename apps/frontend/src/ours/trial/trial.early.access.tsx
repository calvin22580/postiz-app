// OURS (2026-12-14): leave the enquiry to the visitor, with no form data attached.
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';

export function TrialEarlyAccess() {
  const email = process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || legalFacts().contactEmail;
  return (
    <div className="flex min-w-0 flex-col items-start text-sm leading-[1.5]">
      <p>To ask about early access, email us. Leave out passwords and codes.</p>
      <a
        href={`mailto:${email}?subject=${encodeURIComponent(`Early access to ${brand.name}`)}`}
        className="inline-flex min-h-[44px] max-w-full select-text items-center rounded font-medium text-white underline underline-offset-4 [overflow-wrap:anywhere] hover:text-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A]"
      >
        {email}
      </a>
    </div>
  );
}
