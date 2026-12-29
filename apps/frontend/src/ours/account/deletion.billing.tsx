'use client';
// OURS: use a persistent explanation in both Settings and the billing FAQ.
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';

type Block = 'subscription' | 'pending' | 'owner' | 'unverified';

const HELP: Record<Block, string> = {
  subscription:
    'An organisation you own still has a subscription. Deleting your account could leave you paying without access.',
  pending:
    'A payment for an organisation you own hasn’t finished yet. If you’ve just paid, check again in a few minutes. If you left the payment page, contact us and we’ll check it with you.',
  owner:
    'Another owner of an organisation you own hasn’t activated their account yet, so we can’t tell whether it should close with yours. Ask them to finish signing up, then check again.',
  unverified:
    'We couldn’t check your billing. If you’ve already cancelled, contact us to confirm that payments have stopped.',
};

// OURS (2026-12-19): the same reason as a short message, for the deletion-link
// page (upstream v2.30.0), which has no room for the help panel.
export const deletionBlockedMessage = (reason: Block) => HELP[reason] || HELP.unverified;

// OURS (2026-12-27): said before the last question. The terms say to ask
// us for a copy before the account goes: nothing comes back afterwards.
// Left out when only a login goes, as the posts stay with the team.
export const copyFirst = () =>
  `If you want a copy of your posts and photos, email ${process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || legalFacts().contactEmail} and wait for it before you delete your account.`;

// the reasons a refusal (409) can give; anything else is treated as unchecked
const REFUSALS: Block[] = ['subscription', 'pending', 'owner'];

export type DeleteAccountInfo =
  | { hasSubscription: boolean; hasAdditionalMembers: boolean; closesBusiness?: boolean }
  | { deletionBlocked: Block };

// OURS (2026-12-28): someone whose businesses all go on, such as a team member, loses
// only their login.
// Upstream's words said the business's posts and channels go too.
export const onlyLoginGoes = (info?: DeleteAccountInfo) => !!info && 'closesBusiness' in info && info.closesBusiness === false;

// A failed refresh must replace any earlier "safe to delete" result in SWR.
export const readDeletionInfo = async (request: Response | Promise<Response>): Promise<DeleteAccountInfo> => {
  try {
    const response = await request;
    const info = await response.json();
    if (response.status === 409 && REFUSALS.includes(info?.deletionBlocked)) {
      return { deletionBlocked: info.deletionBlocked };
    }
    // a success names no refusal at all, not even an empty one
    if (
      response.status === 200 &&
      info &&
      typeof info === 'object' &&
      !('deletionBlocked' in info) &&
      typeof info.hasSubscription === 'boolean' &&
      typeof info.hasAdditionalMembers === 'boolean'
    ) {
      return {
        hasSubscription: info.hasSubscription, hasAdditionalMembers: info.hasAdditionalMembers,
        ...(info.closesBusiness === false && { closesBusiness: false }),
      };
    }
  } catch {
    // Network errors and unreadable replies need the same safe way out.
  }
  return { deletionBlocked: 'unverified' };
};

export const DeletionBillingHelp = ({ reason, retry }: { reason: Block; retry: () => void }) => {
  // read directly, so the configured address reaches the browser bundle
  const email = process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || legalFacts().contactEmail;
  return (
    <div className="my-[16px] flex flex-col items-start gap-[12px] rounded-[10px] border border-newBorder p-[16px] text-[14px] leading-[1.5]">
      <div role="alert">
        <p className="font-semibold">Delete account</p>
        {HELP[reason] || HELP.unverified}
      </div>
      <p>
        To manage a subscription, select the relevant organisation and open{' '}
        <a className="underline" href="/plan">Plan and usage</a>. Choose “Cancel plan”. If you don’t see it, use “Card and billing details” or “Card, invoices and cancelling”.
      </p>
      <p>
        To request immediate account closure or get help with billing, email{' '}
        <a className="break-all underline" href={`mailto:${email}`}>{email}</a>.
      </p>
      <button type="button" className="rounded-[8px] border border-newBorder px-[12px] py-[8px]" onClick={retry}>
        Check again
      </button>
    </div>
  );
};
