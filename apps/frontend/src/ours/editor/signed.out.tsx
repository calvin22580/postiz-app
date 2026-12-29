'use client';
// OURS (2026-12-21): upstream's afterRequest (layout.context.tsx) sends any
// 401 straight to sign-in, so a post being written in the editor vanished.
// When the open editor holds text, say the owner was signed out and show the
// text to copy first. Nothing is sent: the text goes on screen and, when the
// owner asks, on the clipboard. A new post is also kept in this tab until they
// are back (kept.post.ts).
import { ReactNode, useRef, useState } from 'react';
import { Button } from '@gitroom/react/form/button';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { decisionModalEmitter } from '@gitroom/frontend/components/layout/new-modal';

type EditorValues = {
  global: { content: string }[];
  internal: { integration: { id: string; name: string }; integrationValue: { content: string }[] }[];
  selectedIntegrations: { integration: { id: string } }[];
};

type Inform = (options: {
  title: string; description: ReactNode; approveLabel: string; cancelLabel: string;
}) => Promise<boolean>;

// The shared helper turns paragraphs into lines but drops a heading's tags
// with no break, so a line break goes before each heading that follows other
// content (a heading after a heading, paragraph or list).
const plain = (content: string) =>
  stripHtmlValidation('normal', (content || '').replace(/(?!^)(?=<h[1-6][\s>])/gi, '\n'), false, true).trim();

// The words the open editor would save, as plain text: the shared post and
// its replies, then each selected channel's own version, named. A selected
// channel with its own values uses them instead of the shared ones (as in
// high.order.provider), so the shared text shows only while a selected
// channel uses it, or before any channel is chosen. Versions kept for
// channels that were deselected are left out. Empty when nothing is typed
// (the editor is closed, or only holds its blank first value).
export function unsavedText({ global, internal, selectedIntegrations }: EditorValues) {
  const own = selectedIntegrations.flatMap(({ integration }) =>
    internal.filter((item) => item.integration.id === integration.id && item.integrationValue.length)
  );
  const parts = own.length < selectedIntegrations.length || !selectedIntegrations.length
    ? global.map((value) => plain(value.content)).filter(Boolean)
    : [];
  for (const { integration, integrationValue } of own) {
    const text = integrationValue.map((value) => plain(value.content)).filter(Boolean);
    if (text.length) parts.push(`${integration.name}:\n${text.join('\n\n')}`);
  }
  return parts.join('\n\n');
}

const SignedOutText = ({ text }: { text: string }) => {
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'copied' | 'manual' | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('copied');
    } catch {
      // No clipboard access: select the words for the owner to copy.
      box.current?.select();
      setCopied('manual');
    }
  };
  return (
    <div className="flex flex-col gap-[12px]">
      <div>
        Your latest changes in the editor haven’t been saved. Copy your text before you sign in again.
      </div>
      <textarea
        ref={box}
        readOnly
        value={text}
        aria-label="The text you were writing"
        className="w-full h-[160px] p-[12px] rounded-[8px] bg-newBgColorInner border border-newBorder text-textColor resize-none"
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="flex items-center gap-[12px]">
        <Button type="button" secondary onClick={copy}>
          Copy text
        </Button>
        <span role="status" className="text-[14px]">
          {copied === 'copied'
            ? 'Copied.'
            : copied === 'manual'
            ? 'Your browser didn’t allow copying. The text is selected: copy it yourself.'
            : ''}
        </span>
      </div>
    </div>
  );
};

// Several requests can fail together. They share one question.
let asking: Promise<boolean | undefined> | null = null;

// The dialog shows only where a modal manager is mounted: MantineWrapper's
// DecisionEverywhere listens for decisions while it is mounted (and, with our
// marked cleanup in new-modal.tsx, stops when it unmounts). The browser
// extension's editor (/modal/...) does mount one, but draws the editor outside
// the modal stack, so its popovers could cover the dialog: there the old
// redirect stays.
const canAsk = () =>
  !window.location.pathname.startsWith('/modal/') &&
  decisionModalEmitter.listenerCount('open') > 0;

// The sign-in page itself, coming back to this page afterwards (the same
// returnUrl upstream's authorize and delete-account pages pass). The home
// page shows Sign up to a signed-out visitor, one click further away.
// They have just been shown their text, so the editor's own "Leave site?"
// question (leave.guard.ts) stays out of the way.
let leaving = false;
export const leavingToSignIn = () => leaving;
const signIn = () => {
  leaving = true;
  window.location.href = `/auth/login?returnUrl=${encodeURIComponent(window.location.href)}`;
};

// A page that holds work of its own and says itself that they were signed out
// (ours/many-posts): nothing moves on from it meanwhile
let holding = false;
export const holdPage = (hold: boolean) => {
  holding = hold;
};

// What upstream's afterRequest should return after a 401, or undefined to carry
// on with its own redirect (no text in the editor, nowhere to ask, or a
// deliberate sign-out, which answers 200 with the logout header). True when the
// owner stays with their text: the request's caller gets the 401 and says the
// save failed. False when they chose "Sign in again": we go to sign-in and
// the caller waits, as upstream's other redirects do.
// Someone removed from the only business they were in gets a page that says so
// (refuseOutsideBusiness, the libraries' ours/team/team.membership.ts), or
// reads it on the sign-in form after copying their text. Requests that follow
// are answered as merely signed out, and mustn't send them elsewhere.
let outside = false;
let told: Promise<unknown> = Promise.resolve();
export async function afterSignedOut(response: Response, open: Inform) {
  if (response.status !== 401) return undefined;
  // read even while they copy their text: it may be the only answer that says so
  // (with those before it, so that a quicker answer without the reason waits)
  const reason = response.clone().json().then(({ noBusiness }) => { outside ||= !!noBusiness; }).catch(() => undefined);
  told = Promise.all([told, reason]);
  if (holding) return true;
  if (asking) return asking;
  const text = unsavedText(useLaunchStore.getState());
  if (!text || !canAsk()) {
    await told;
    if (!outside) return undefined;
    window.location.href = '/no-business.html';
    return false;
  }
  asking = open({
    title: 'You’ve been signed out',
    description: <SignedOutText text={text} />,
    approveLabel: 'Sign in again',
    cancelLabel: 'Stay on this page',
  })
    .then((goToSignIn) => {
      if (!goToSignIn) return true;
      signIn();
      return false;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}
