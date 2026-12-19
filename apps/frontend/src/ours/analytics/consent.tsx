'use client';
// OURS (2026-12-19): the analytics question and the "Cookie settings" link.
// The root layout hands over the project key through <OursAnalytics />
// (analytics.tsx); the signed-in footer renders <OursAnalyticsConsent />, so only signed-in owners
// are asked, and only their own account and organisation ids are attached.
// Sign-in screens, public post previews and sign-in pop-ups never load it.
import { FC, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import {
  openConsentSettings,
  readConsent,
  saveConsent,
  startAnalytics,
  stopAnalytics,
  subscribeConsent,
  subscribeSettings,
} from './posthog';

let projectKey = '';
const keyListeners = new Set<() => void>();
const subscribeKey = (onChange: () => void) => {
  keyListeners.add(onChange);
  return () => keyListeners.delete(onChange);
};
const readKey = () => projectKey;
const noKey = () => '';

// Rendered once by <OursAnalytics />, with the key the server read from
// OURS_POSTHOG_KEY ('' when it isn't set). Draws nothing.
export const OursAnalyticsKey: FC<{ posthogKey: string }> = ({ posthogKey }) => {
  useEffect(() => {
    projectKey = posthogKey;
    keyListeners.forEach((listener) => listener());
  }, [posthogKey]);
  return null;
};

const noChoice = (): null => null;
const button =
  'h-[40px] px-[18px] rounded-full border-[2px] border-newBorder text-[14px] font-[600] text-newTextColor hover:bg-newBgColor focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary';

export const OursAnalyticsConsent: FC = () => {
  const user = useUser();
  const userId = user?.id || '';
  const orgId = user?.orgId || '';
  const key = useSyncExternalStore(subscribeKey, readKey, noKey);
  const consent = useSyncExternalStore(
    subscribeConsent,
    useCallback(() => readConsent(userId), [userId]),
    noChoice
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => subscribeSettings(() => setSettingsOpen(true)), []);

  // A staff member viewing a customer's account is never counted as them.
  const active = !!key && !!userId && !user?.impersonate;

  // Without this user's own yes nothing runs, and PostHog storage left from
  // someone else's or an older yes is removed.
  useEffect(() => {
    if (!active) return;
    if (consent === 'granted') startAnalytics(key, { userId, orgId });
    else stopAnalytics();
  }, [active, consent, key, userId, orgId]);

  const choose = useCallback(
    (choice: 'granted' | 'denied') => {
      if (choice === 'denied') stopAnalytics();
      saveConsent(choice, userId);
      setSettingsOpen(false);
    },
    [userId]
  );

  if (!active) return null;
  return (
    <>
      {/* ph-no-capture: PostHog never records clicks on the question itself */}
      <button
        type="button"
        onClick={openConsentSettings}
        className="ph-no-capture hover:text-newTextColor underline-offset-2 hover:underline"
      >
        Cookie settings
      </button>
      {(consent === null || settingsOpen) && (
        <section
          aria-label="Analytics cookies"
          data-testid="analytics-consent"
          className="ph-no-capture fixed bottom-[16px] end-[16px] mobile:bottom-[88px] mobile:end-[8px] mobile:start-[8px] z-[250] w-[380px] mobile:w-auto max-w-[calc(100vw-16px)] flex flex-col gap-[12px] rounded-[16px] border border-newBorder bg-newBgColorInner p-[20px] mobile:p-[16px] text-start text-[14px] leading-[1.5] text-newTextColor shadow-xl"
        >
          <h2 className="text-[16px] font-[600]">Help us improve {brand.name}</h2>
          <p className="text-textItemBlur">
            May we use analytics cookies to see which pages you open and what
            you click? They never record your screen, what you type, your
            posts or the names of your accounts. You can change this at any
            time in Cookie settings at the bottom of the page.
          </p>
          {consent !== null && (
            <p className="text-textItemBlur" data-testid="analytics-consent-current">
              {consent === 'granted' ? 'Analytics are on.' : 'Analytics are off.'}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-[10px]">
            <button type="button" className={button} onClick={() => choose('granted')}>
              Allow analytics
            </button>
            <button type="button" className={button} onClick={() => choose('denied')}>
              No thanks
            </button>
            <a
              href={`${legalPaths.privacy}#cookies`}
              target="_blank"
              rel="noopener noreferrer"
              className="ms-auto text-textItemBlur underline underline-offset-2 hover:text-newTextColor"
            >
              Privacy policy
            </a>
          </div>
        </section>
      )}
    </>
  );
};
