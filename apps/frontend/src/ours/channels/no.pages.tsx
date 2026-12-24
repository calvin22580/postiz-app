'use client';
// OURS (2026-12-24): someone signed in to a platform, but there was no Page or
// account there to post to. Says what is needed and offers the way back in.
// The words for each platform are in CHANNEL_NEEDS; a platform without any
// keeps upstream's message (the children).
import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useIntegration } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { CHANNEL_NEEDS } from '@gitroom/frontend/ours/first-week/first.week.content';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { rememberConnect } from '@gitroom/frontend/ours/first-week/first.week.return';
import { connectionLink } from '@gitroom/frontend/ours/onboarding/connection.link';

export const NoPages: FC<{
  // the list didn't load, so we can't say there is nothing in it
  failed: boolean;
  // a visitor who followed a connect link has no account here to sign in from
  retry: boolean;
  onBack?: () => void;
  children: ReactNode;
}> = ({ failed, retry, onBack, children }) => {
  const { integration } = useIntegration();
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const needs = CHANNEL_NEEDS[integration?.identifier || ''];
  if (!needs?.none) return <>{children}</>;

  const again = async () => {
    pending.current?.abort();
    const { signal } = (pending.current = new AbortController());
    setBusy(true);
    setProblem(false);
    // useFetch opens its own message for a refusal (a limit, say) and then
    // never answers, so the button comes back by itself
    const timer = setTimeout(() => setBusy(false), 10_000);
    const response = await fetch(`/integrations/social/${integration!.identifier}`, { signal }).catch(() => null);
    const url = response && (await connectionLink(response));
    if (signal.aborted) return;
    if (url) {
      // back to the guide afterwards, when this was opened from it
      if (window.location.pathname === '/first-week') rememberConnect(true);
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
      {failed ? <p>Please try again. You’ll sign in once more.</p> : needs.none.lines.map((line) => <p key={line}>{line}</p>)}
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
