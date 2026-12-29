'use client';
// OURS (2026-12-28): the cookie question in the app, and what follows from the
// answer (ours/docs/visitors.md). <CookieChoice /> is rendered once by the
// root layout. It asks on the sign-in and sign-up screens and on the signed-in
// ones, where the footer says who is signed in (<AnalyticsOwner />). Public
// post previews and the pop-ups that connect a channel never ask or record.
import { FC, useEffect, useState, useSyncExternalStore } from 'react';
import clsx from 'clsx';
import { usePathname } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  clickInAddress, keepClick, parseChoice, savedChoice, savedClick, saveChoice, subscribeChoice, mustAsk, toChange,
  withdrawalTold, type Purpose,
} from '@gitroom/helpers/ours/cookie.choice';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { choiceWords as words } from './choice.words';
import { startAnalytics, stopAnalytics } from './posthog';

// Read before anything can tidy the address. Held on this page only, until
// they say yes.
const click = typeof window === 'undefined' ? '' : clickInAddress(window.location.search);

// For the sign-up form: the click reference, only after a yes.
export const agreedClick = () => savedClick() || undefined;

type State = {
  // what is switched on; the "Cookie settings" links show only then
  on: Record<Purpose, boolean>;
  owner: { userId: string; orgId: string; ownsIt: boolean; staff: boolean } | null;
  settingsOpen: boolean;
};
let state: State = { on: { analytics: false, adverts: false }, owner: null, settingsOpen: false };
const empty = state;
const listeners = new Set<() => void>();
const update = (change: Partial<State>) => {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
};
const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
};
const useVisitor = () => useSyncExternalStore(subscribe, () => state, () => empty);

// Rendered by the signed-in footer. Draws nothing.
export const AnalyticsOwner: FC = () => {
  const user = useUser();
  const { id: userId = '', orgId = '', role, impersonate = false } = user ?? {};
  useEffect(() => {
    if (!userId) return;
    update({ owner: { userId, orgId, ownsIt: role === 'SUPERADMIN', staff: !!impersonate } });
    return () => update({ owner: null });
  }, [userId, orgId, role, impersonate]);
  return null;
};

export const CookieSettings: FC<{ className?: string }> = ({ className }) => {
  const { on } = useVisitor();
  if (!on.analytics && !on.adverts) return null;
  return (
    <button type="button" onClick={() => update({ settingsOpen: true })} className={clsx('ph-no-capture', className)}>
      {words.settings}
    </button>
  );
};

const button = clsx('min-h-[46px] rounded-[10px] px-[14px] text-[15px] font-[600]', focusRing);
const filled = clsx(button, 'bg-btnPrimary text-white');

// Over everything, with the page behind it out of reach, until they answer.
const open = (dialog: HTMLDialogElement | null) => {
  if (dialog && !dialog.open) dialog.showModal();
};

export const CookieChoice: FC<{ posthogKey: string; adverts: boolean }> = ({ posthogKey, adverts }) => {
  const fetch = useFetch();
  const pathname = usePathname();
  const { owner, settingsOpen } = useVisitor();
  const choice = parseChoice(useSyncExternalStore(subscribeChoice, savedChoice, () => ''));
  const [changed, setChanged] = useState<Purpose[] | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  useEffect(() => update({ on: { analytics: !!posthogKey, adverts } }), [posthogKey, adverts]);

  // A member of our staff looking at a customer's account is never counted as them.
  const here = ready && (owner ? !owner.staff : /^\/auth(\/|$)/.test(pathname || ''));
  const { userId, orgId } = owner ?? {};
  useEffect(() => {
    if (!here || !posthogKey) return;
    if (choice.analytics === 'yes') startAnalytics(posthogKey, userId ? { userId, orgId: orgId! } : 'signed out');
    else stopAnalytics();
  }, [here, posthogKey, choice.analytics, userId, orgId]);

  useEffect(() => {
    if (adverts && choice.adverts === 'yes') keepClick(click);
  }, [adverts, choice.adverts]);

  // The owner said no, here or on the website: our server forgets any click it holds.
  const tell = choice.adverts === 'withdrawn' && !!owner?.ownsIt && !owner.staff;
  useEffect(() => {
    if (!tell) return;
    fetch('/ours/ad-results/forget', { method: 'POST' })
      .then((response) => response?.ok && withdrawalTold())
      .catch(() => {}); // tried again on the next page
  }, [tell, fetch, pathname]);

  const on = { analytics: !!posthogKey, adverts };
  const shown = toChange(on);
  const answer = (yes: Purpose[]) => {
    if (!yes.includes('analytics')) stopAnalytics();
    saveChoice(Object.fromEntries(shown.map((purpose) => [purpose, yes.includes(purpose) ? 'yes' : 'no'])));
    setChanged(null);
    update({ settingsOpen: false });
  };

  if (!here || !(settingsOpen ? shown.length : mustAsk(choice, on))) return null;
  const ticked = changed ?? shown.filter((purpose) => choice[purpose] === 'yes');
  return (
    // ph-no-capture: PostHog never records clicks on the question itself
    <dialog
      ref={open}
      // Escape, or Back on Android, isn't an answer
      onCancel={(event) => event.preventDefault()}
      onClose={(event) => open(event.currentTarget)}
      aria-labelledby="ours-cookies-title"
      data-testid="cookie-choice"
      className="ph-no-capture m-auto max-h-[calc(100dvh-40px)] w-[480px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[18px] border border-newBorder bg-newBgColorInner p-[24px] text-start text-[14px] leading-[1.5] text-newTextColor shadow-menu backdrop:bg-black/55 mobile:mb-[12px] mobile:p-[16px]"
    >
      <div className="flex flex-col gap-[14px]">
        <h2 id="ours-cookies-title" tabIndex={-1} className="text-[18px] font-[600] outline-none">
          {settingsOpen ? words.settings : words.title}
        </h2>
        {settingsOpen ? (
          <div>
            {shown.map((purpose) => (
              <label key={purpose} className="flex min-h-[44px] cursor-pointer items-center gap-[12px]">
                <input
                  type="checkbox"
                  className="h-[20px] w-[20px] shrink-0 accent-btnPrimary"
                  checked={ticked.includes(purpose)}
                  onChange={({ target }) =>
                    setChanged(target.checked ? [...ticked, purpose] : ticked.filter((other) => other !== purpose))
                  }
                />
                {words.options[purpose]}
              </label>
            ))}
          </div>
        ) : (
          <>
            <p>{words.intro}</p>
            <ul className="flex list-disc flex-col gap-[8px] ps-[20px]">
              <li>
                <strong className="font-[600]">{words.necessary.name}:</strong> {words.necessary.about}
              </li>
              <li>
                <strong className="font-[600]">{words.optional.name}:</strong>{' '}
                {shown.map((purpose) => words.optional.about[purpose]).join(' ')}
              </li>
            </ul>
          </>
        )}
        <p className="text-[13px] text-textItemBlur">
          {!settingsOpen && words.change}{' '}
          <a
            href={`${legalPaths.privacy}#cookies`}
            target="_blank"
            rel="noopener noreferrer"
            className={clsx('text-newTextColor underline underline-offset-2', focusRing)}
          >
            {words.privacy}
          </a>
        </p>
        {settingsOpen ? (
          <button type="button" className={filled} onClick={() => answer(ticked)}>
            {words.save}
          </button>
        ) : (
          // side by side and the same size; only the colour differs
          <div className="grid grid-cols-2 gap-[10px]">
            <button type="button" className={clsx(button, 'border border-textItemBlur')} onClick={() => answer([])}>
              {words.refuse}
            </button>
            <button type="button" className={filled} onClick={() => answer(shown)}>
              {words.accept}
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
};
