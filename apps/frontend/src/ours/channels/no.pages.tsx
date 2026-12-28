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
import { connectionLink } from '@gitroom/frontend/ours/onboarding/connection.link';

// The sign-in that found nothing left an unfinished channel, which uses one of
// the plan's channels and could be the reason a new one is refused. The server
// removes it only while it is unfinished. Signing in again works without this.
export const removeUnfinished = async (fetch: ReturnType<typeof useFetch>, id: string, signal: AbortSignal) => {
  await fetch(`/ours/unfinished-channels/${id}`, { method: 'DELETE', signal }).catch(() => null);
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
  const user = useUser();
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [pressed, setPressed] = useState(false);
  // once pressed it stays, also when the sign-in never answers: pressing it
  // removes the channel, and the list may be read again since
  const retry = useOwnChannel(signedIn ? integration?.id : undefined) || pressed;
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const needs = CHANNEL_NEEDS[integration?.identifier || ''];
  if (!needs?.none) return <>{children}</>;

  const again = async () => {
    // the keyboard still reaches a button that is loading
    if (busy) return;
    pending.current?.abort();
    const { signal } = (pending.current = new AbortController());
    setBusy(true);
    setPressed(true);
    setProblem(false);
    // useFetch opens its own message for a refusal (a limit, say) and then
    // never answers, so the button comes back by itself
    const timer = setTimeout(() => setBusy(false), 10_000);
    await removeUnfinished(fetch, integration!.id, signal);
    if (signal.aborted) return;
    const response = await fetch(`/integrations/social/${integration!.identifier}`, { signal }).catch(() => null);
    const url = response && (await connectionLink(response, user?.orgId));
    if (signal.aborted) return;
    if (url) {
      // back to the guide afterwards, when they came from it
      if (window.location.pathname === '/first-week' || rememberedConnect()) rememberConnect(true);
      window.location.href = url;
      return;
    }
    clearTimeout(timer);
    setBusy(false);
    setProblem(true);
  };

  return (
    <div className="flex flex-col gap-[16px] text-[15px] leading-[1.6]" data-testid="no-pages">
      <h2 className="text-[18px] font-[600]">
        {failed ? 'We couldn’t load your Pages or accounts' : needs.none.title}
      </h2>
      {failed ? <p>You can sign in again to try once more.</p> : needs.none.lines.map((line) => <p key={line}>{line}</p>)}
      {!retry && <p>If you were sent a link to connect, open it again to have another go.</p>}
      {problem && <p role="alert">We couldn’t open the sign-in. Please try again in a minute.</p>}
      <div className="flex flex-wrap items-center gap-[12px]">
        {retry && (
          <Button type="button" loading={busy} onClick={again}>Try again</Button>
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
