'use client';
// OURS (2026-12-28): the cookie question in the app, and what follows from the
// answer (ours/docs/visitors.md). <CookieChoice /> is rendered once by the
// root layout. It asks on the sign-in and sign-up screens and on the signed-in
// ones, where the footer says who is signed in (<AnalyticsOwner />). Public
// post previews and the pop-ups that connect a channel never ask or record.
import { FC, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import clsx from 'clsx';
import { usePathname } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  clickInAddress, keepClick, parseChoice, savedChoice, savedClick, saveChoice, subscribeChoice, toAsk, withdrawalTold,
  type Purpose,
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

const button = clsx(
  'min-h-[44px] rounded-full border-[2px] border-newBorder px-[18px] text-[14px] font-[600] hover:bg-newBgLineColor',
  focusRing
);

export const CookieChoice: FC<{ posthogKey: string; adverts: boolean }> = ({ posthogKey, adverts }) => {
  const fetch = useFetch();
  const pathname = usePathname();
  const { owner, settingsOpen } = useVisitor();
  const choice = parseChoice(useSyncExternalStore(subscribeChoice, savedChoice, () => ''));
  const [ticked, setTicked] = useState<Purpose[] | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  useEffect(() => update({ on: { analytics: !!posthogKey, adverts } }), [posthogKey, adverts]);

  // A member of our staff looking at a customer's account is never counted as them.
  const here = ready && (owner ? !owner.staff : /^\/auth(\/|$)/.test(pathname || ''));
  const { userId, orgId } = owner ?? {};
  useEffect(() => {
    if (!here || !posthogKey) return;
    if (choice.analytics === 'yes') startAnalytics(posthogKey, userId ? { userId, orgId: orgId! } : null);
    else stopAnalytics();
  }, [here, posthogKey, choice.analytics, userId, orgId]);

  useEffect(() => {
    if (adverts && choice.adverts === 'yes') keepClick(click);
  }, [adverts, choice.adverts]);

  // They took back a yes, here or on the website: our server forgets its copy.
  const tell = choice.adverts === 'withdrawn' && !!owner?.ownsIt && !owner.staff;
  useEffect(() => {
    if (!tell) return;
    fetch('/ours/ad-results/forget', { method: 'POST' })
      .then((response) => response?.ok && withdrawalTold())
      .catch(() => {}); // tried again on the next page
  }, [tell, fetch]);

  const asked = toAsk(choice, { analytics: !!posthogKey, adverts }, click);
  // Settings show everything they can change, whether or not we would ask.
  const shown: Purpose[] = settingsOpen
    ? [...(posthogKey ? (['analytics'] as const) : []), ...(adverts && (click || choice.adverts) ? (['adverts'] as const) : [])]
    : asked;

  const answer = useCallback(
    (yes: Purpose[]) => {
      if (!yes.includes('analytics')) stopAnalytics();
      saveChoice(Object.fromEntries(shown.map((purpose) => [purpose, yes.includes(purpose) ? 'yes' : 'no'])));
      if (yes.includes('adverts')) keepClick(click);
      setTicked(null);
      update({ settingsOpen: false });
    },
    [shown.join()]
  );

  if (!here || !shown.length) return null;
  const choosing = ticked ?? (settingsOpen ? shown.filter((purpose) => choice[purpose] === 'yes') : null);
  return (
    // ph-no-capture: PostHog never records clicks on the question itself
    <section
      aria-labelledby="ours-cookies-title"
      data-testid="cookie-choice"
      className={clsx(
        'ph-no-capture fixed bottom-[20px] z-[250] flex max-h-[calc(100dvh-40px)] w-[400px] max-w-[calc(100vw-24px)] flex-col gap-[12px] overflow-y-auto rounded-[18px] border border-newBorder bg-newBgColorInner p-[20px] text-start text-[14px] leading-[1.5] text-newTextColor shadow-menu mobile:bottom-[12px] mobile:end-[12px] mobile:start-[12px] mobile:w-auto mobile:p-[16px]',
        // clear of the sign-up form, which is on the other side
        owner ? 'start-[20px]' : 'end-[20px]'
      )}
    >
      <h2 id="ours-cookies-title" className="text-[16px] font-[600]">
        {settingsOpen ? words.settings : words.title}
      </h2>
      {shown.map((purpose) => (
        <p key={purpose}>{words.intro[purpose]}</p>
      ))}
      {choosing && (
        <div className="flex flex-col">
          {shown.map((purpose) => (
            <label key={purpose} className="flex min-h-[44px] cursor-pointer items-center gap-[10px]">
              <input
                type="checkbox"
                className="h-[20px] w-[20px] shrink-0 accent-btnPrimary"
                checked={choosing.includes(purpose)}
                onChange={({ target }) =>
                  setTicked(target.checked ? [...choosing, purpose] : choosing.filter((other) => other !== purpose))
                }
              />
              {words.options[purpose]}
            </label>
          ))}
        </div>
      )}
      <p className="text-[13px] text-textItemBlur">
        {words.change}{' '}
        <a
          href={`${legalPaths.privacy}#cookies`}
          target="_blank"
          rel="noopener noreferrer"
          className={clsx('text-newTextColor underline underline-offset-2', focusRing)}
        >
          {words.privacy}
        </a>
      </p>
      <div className="flex flex-wrap items-center gap-[10px]">
        {choosing ? (
          <button type="button" className={button} onClick={() => answer(choosing)}>
            {words.save}
          </button>
        ) : (
          <>
            <button type="button" className={button} onClick={() => answer(shown)}>
              {words.allow}
            </button>
            <button type="button" className={button} onClick={() => answer([])}>
              {words.refuse}
            </button>
            {shown.length > 1 && (
              <button type="button" className={button} onClick={() => setTicked([])}>
                {words.choose}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
};
