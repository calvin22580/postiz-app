'use client';
// OURS (2026-12-24): someone signed in to a platform, but there was no Page or
// account there to post to. Says what is needed and offers the way back in.
// The words for each platform are in CHANNEL_NEEDS; a platform without any
// keeps upstream's message (the children).
import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useIntegration } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { CHANNEL_NEEDS } from '@gitroom/frontend/ours/first-week/first.week.content';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { rememberConnect, rememberedConnect } from '@gitroom/frontend/ours/first-week/first.week.return';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { connectionLink } from '@gitroom/frontend/ours/onboarding/connection.link';

// The sign-in that found nothing left an unfinished channel, which uses one of
// the plan's channels and could be the reason a new one is refused. The server
// removes it only while it is unfinished. Signing in again works without this.
export const removeUnfinished = async (fetch: ReturnType<typeof useFetch>, id: string, signal: AbortSignal) => {
  await fetch(`/ours/unfinished-channels/${id}`, { method: 'DELETE', signal }).catch(() => null);
};

// Try again, for the business the first sign-in was for: another tab can have
// switched to a different one since, and the channel would be added there.
export const useSignInAgain = (path: string | undefined, business: string | undefined, unfinished?: string) => {
  const t = useT();
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const again = async () => {
    // the keyboard still reaches a button that is loading
    if (busy || !path) return;
    pending.current?.abort();
    const { signal } = (pending.current = new AbortController());
    setBusy(true);
    setSaid('');
    // useFetch opens its own message for a refusal (a limit, say) and then
    // never answers, so the button comes back by itself
    const timer = setTimeout(() => setBusy(false), 10_000);
    const stop = (why: string) => {
      clearTimeout(timer);
      setBusy(false);
      setSaid(why);
    };
    const problem = t('ours_connect_again_problem', 'We couldn’t open the sign-in. Please try again in a minute.');
    const self = await fetch('/user/self', { signal }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    if (signal.aborted) return;
    if (!self || !business) return stop(problem);
    if (self.orgId !== business) {
      return stop(t('ours_connect_other_business', 'You’ve switched to another business since. Go back, choose the right one, and add the channel there.'));
    }
    if (unfinished) await removeUnfinished(fetch, unfinished, signal);
    if (signal.aborted) return;
    const response = await fetch(path, { signal }).catch(() => null);
    // where the plan's limit has no message of its own (plans/channel.limit.ts)
    const refused: { planLimit?: string; message?: string } | null = response?.ok === false ? await response.clone().json().catch((): null => null) : null;
    const url = response && (await connectionLink(response, business));
    if (signal.aborted) return;
    if (!url) return stop(refused?.planLimit === 'channels' && typeof refused.message === 'string' ? refused.message : problem);
    // The timer still brings the button back: this page can be here afterwards,
    // when the platform's own app opened or the browser went back to it.

    // back to the guide afterwards, when they came from it
    if (window.location.pathname === '/first-week' || rememberedConnect()) rememberConnect(true);
    window.location.href = url;
  };
  return { busy, said, again };
};

// The channel's id can come from the address (Calendar's ?continue=), so it may
// be another business's, where our sign-in would add the Page to this one. The
// page around this has nearly always loaded the list already.
const useOwnChannel = (id?: string) => {
  const fetch = useFetch();
  const { data } = useSWR(
    id ? '/integrations/list' : null,
    async (path: string) => (await (await fetch(path)).json()).integrations,
    { revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false }
  );
  return Array.isArray(data) && data.some((channel: { id: string }) => channel.id === id);
};

// The business whose channel that is, as it was first: a page opened from the
// platform's reply has no user context, and asks.
const useBusiness = (own: boolean) => {
  const user = useUser();
  const fetch = useFetch();
  const first = useRef<string | undefined>(undefined);
  const { data: self } = useSWR(
    own && !user ? '/user/self' : null,
    async (path: string) => (await fetch(path)).json(),
    { revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false }
  );
  if (own) first.current ||= user?.orgId || self?.orgId;
  return first.current;
};

export const NoPages: FC<{
  // the list didn't load, so we can't say there is nothing in it
  failed: boolean;
  // signed in, and not here through a connect link, which may be for someone
  // else's business
  retry: boolean;
  onBack?: () => void;
  children: ReactNode;
}> = ({ failed, retry: signedIn, onBack, children }) => {
  const { integration } = useIntegration();
  const [pressed, setPressed] = useState(false);
  const own = useOwnChannel(signedIn ? integration?.id : undefined);
  const business = useBusiness(own);
  const { busy, said, again } = useSignInAgain(`/integrations/social/${integration?.identifier}`, business, integration?.id);
  // once pressed it stays, also when the sign-in never answers: pressing it
  // removes the channel, and the list may be read again since
  const retry = own || pressed;
  const needs = CHANNEL_NEEDS[integration?.identifier || ''];
  if (!needs?.none) return <>{children}</>;

  return (
    <div className="flex flex-col gap-[16px] text-[15px] leading-[1.6]" data-testid="no-pages">
      <h2 className="text-[18px] font-[600]">
        {failed ? 'We couldn’t load your Pages or accounts' : needs.none.title}
      </h2>
      {failed ? <p>You can sign in again to try once more.</p> : needs.none.lines.map((line) => <p key={line}>{line}</p>)}
      {!retry && <p>If you were sent a link to connect, open it again to have another go.</p>}
      {said && <p role="alert">{said}</p>}
      <div className="flex flex-wrap items-center gap-[12px]">
        {retry && (
          <Button type="button" loading={busy} onClick={() => { setPressed(true); void again(); }}>Try again</Button>
        )}
        {!!onBack && (
          <Button type="button" secondary={true} onClick={onBack}>Back to {brand.name}</Button>
        )}
        {needs.help && (
          <a href={needs.help} target="_blank" rel="noopener" className="underline underline-offset-4">
            Read the short guide<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </div>
  );
};
