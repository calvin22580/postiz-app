'use client';
// OURS (2026-12-27): coming back from a platform without a channel showed
// upstream's red "Could not add provider" twice and then left for Calendar,
// also when the owner had only pressed Cancel. This says what happened in
// plain words, and stays until they choose to try again or go back. Try again
// repeats the request this tab began with (connection.link.ts). Without one,
// there is only the way back: a sign-in begun elsewhere may be for another
// business, and starting it here would add the channel to this one. The same
// goes for one begun before another tab switched business.
import { FC, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { rememberConnect, rememberedConnect } from '@gitroom/frontend/ours/first-week/first.week.return';
import { removeUnfinished } from '@gitroom/frontend/ours/channels/no.pages';
import { connectionLink, forgetStart, startedHere } from '@gitroom/frontend/ours/onboarding/connection.link';

// What platforms add to the address when the person stops the sign-in:
// OAuth's error=access_denied, LinkedIn's user_cancelled_login and the like,
// and X's older ?denied=.
export const stopped = (query: Record<string, string | string[] | undefined>) =>
  !!query.denied || /denied|cancel/i.test(String(query.error || ''));

// The server's own words when it has no reason an owner could use.
const TELLS_NOTHING = /could not add provider|\bstate\b|connection type/i;
export const reason = (message: unknown) =>
  typeof message === 'string' && message && !TELLS_NOTHING.test(message) ? message : undefined;

// Read when the tab comes back, and good for that once: a later sign-in that
// isn't remembered must not repeat this one.
export const useStartedHere = (provider: string, query: Record<string, string | string[] | undefined>) => {
  const [start] = useState(() => (typeof window === 'undefined' ? undefined : startedHere(provider, query)));
  useEffect(forgetStart, []);
  return start;
};

export const ConnectFailed: FC<{
  start?: ReturnType<typeof startedHere>;
  // the channel the sign-in left behind when saving its Page then failed
  unfinished?: string;
  query: Record<string, string | string[] | undefined>;
  message: unknown;
}> = ({ start, unfinished, query, message }) => {
  const t = useT();
  const fetch = useFetch();
  const { push } = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'' | 'link' | 'business'>('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const cancelled = stopped(query);
  // Back or a reload brings a finished sign-in here a second time
  const used = !cancelled && typeof message === 'string' && /already used/i.test(message);

  const again = async () => {
    // the keyboard still reaches a button that is loading
    if (busy || !start) return;
    pending.current?.abort();
    const { signal } = (pending.current = new AbortController());
    setBusy(true);
    setProblem('');
    // useFetch opens its own message for a refusal (a limit, say) and then
    // never answers, so the button comes back by itself
    const timer = setTimeout(() => setBusy(false), 10_000);
    const self = await fetch('/user/self', { signal }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    if (signal.aborted) return;
    if (self && self.orgId !== start.business) {
      clearTimeout(timer);
      setBusy(false);
      setProblem('business');
      return;
    }
    if (self && unfinished) await removeUnfinished(fetch, unfinished, signal);
    const response = self && (await fetch(start.path, { signal }).catch(() => null));
    const url = response && (await connectionLink(response, start.business));
    clearTimeout(timer);
    if (signal.aborted) return;
    if (url) {
      // back to the guide afterwards, when they came from it
      if (rememberedConnect()) rememberConnect(true);
      window.location.href = url;
      return;
    }
    setBusy(false);
    setProblem('link');
  };

  return (
    <div className="flex flex-1 items-center justify-center p-[16px] text-white">
      <div
        className="flex w-full max-w-[460px] flex-col gap-[16px] rounded-[16px] bg-newBgColorInner p-[32px] text-[15px] leading-[1.6] text-newTextColor mobile:p-[24px]"
        data-testid="connect-failed"
      >
        <h1 className="text-[22px] font-[600]">
          {cancelled
            ? t('ours_connect_stopped', 'Nothing was connected')
            : used
            ? t('ours_connect_used', 'This sign-in is over')
            : t('ours_connect_failed', 'We couldn’t connect that channel')}
        </h1>
        <p>
          {cancelled
            ? t('ours_connect_stopped_text', 'You stopped before the sign-in was finished. You can try again whenever you’re ready. Connecting a channel doesn’t post anything.')
            : used
            ? t('ours_connect_used_text', 'It was already used, or it’s too old. Your channel may be connected: look in your calendar before you add it again.')
            : reason(message) ||
              t('ours_connect_failed_text', 'The sign-in didn’t finish. Trying again usually works. If it doesn’t, email support and we’ll help.')}
        </p>
        {problem === 'link' && <p role="alert">{t('ours_connect_again_problem', 'We couldn’t open the sign-in. Please try again in a minute.')}</p>}
        {problem === 'business' && <p role="alert">{t('ours_connect_other_business', 'You’ve switched to another business since. Go back, choose the right one, and add the channel there.')}</p>}
        <div className="flex flex-wrap items-center gap-[12px]">
          {!!start && <Button type="button" loading={busy} onClick={again}>{t('ours_try_again', 'Try again')}</Button>}
          <Button type="button" secondary={!!start} onClick={() => push('/launches')}>
            {t('ours_back_to_app', 'Back to {{name}}', { name: brand.name })}
          </Button>
        </div>
      </div>
    </div>
  );
};
