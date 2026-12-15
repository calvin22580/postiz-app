'use client';
// OURS (2026-12-15): a marker can only label a row the day view already
// loaded. It never opens the editor, resolves media or selects a destination.
import { createContext, ReactNode, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

type CalendarPost = ReturnType<typeof useCalendar>['posts'][number];
type VerifiedDraft = { id: string; group: string; channelId: string; publishDate: string; content: string };
const Highlight = createContext<CalendarPost | undefined>(undefined);

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  document.addEventListener('visibilitychange', notify);
  return () => {
    window.removeEventListener('hashchange', notify);
    document.removeEventListener('visibilitychange', notify);
  };
};
const readMark = () => document.hidden ? '' : /^#review=([a-f0-9]{64})$/.exec(window.location.hash)?.[1] || '';

function useVerifiedDraft(mark: string) {
  const fetch = useFetch();
  const user = useUser();
  const { loading, postDates } = useCalendar();
  const userId = user?.id;
  const orgId = user?.orgId;
  // postDates is rebuilt for each new set of calendar rows. Never reuse a
  // verification from before a calendar refresh or from a different login.
  const review = useSWR<VerifiedDraft | null>(
    mark && userId && orgId && !loading && postDates.size ? ['assistant-review', mark, userId, orgId, postDates] : null,
    async () => {
      const response = await fetch('/ours/connector/review', {
        method: 'POST', body: JSON.stringify({ userId, orgId, mark }),
      });
      return response.ok ? response.json() : null;
    },
    { dedupingInterval: 0, focusThrottleInterval: 0, shouldRetryOnError: false }
  );
  const { mutate } = review;
  useEffect(() => {
    if (!mark) return;
    const restored = (event: PageTransitionEvent) => { if (event.persisted) void mutate(); };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [mark, mutate]);
  return review;
}

export function CalendarReview({ children }: { children: ReactNode }) {
  const mark = useSyncExternalStore(subscribe, readMark, () => '');
  const { posts, loading, startDate, postDates } = useCalendar();
  const { data, error, isValidating } = useVerifiedDraft(mark);
  const checking = loading || isValidating;
  const matches = mark && !checking && !error && data?.id
    ? posts.filter(post => post.id === data.id) : [];
  const [post] = matches;
  const exact = matches.length === 1 && data && post.state === 'DRAFT' && post.creationMethod === 'MCP' &&
    post.group === data.group && post.integration?.id === data.channelId && post.content === data.content &&
    String(post.publishDate) === data.publishDate && postDates.get(post)?.format('YYYY-MM-DD') === startDate
    ? post : undefined;

  return (
    <Highlight.Provider value={exact}>
      {mark && !exact && (
        <div role="status" className="p-[12px] text-[14px]">
          {checking ? 'Checking the linked draft…' : (
            <>We couldn’t match this draft. Check the business, date and filters or{' '}
              <a className="underline focus-visible:ring-2" href="/connect-claude">review waiting drafts</a>.</>
          )}
        </div>
      )}
      {children}
    </Highlight.Provider>
  );
}

// Keep the selected row above “Show more”, including identical time slots.
export function useReviewedPost(posts: CalendarPost[]) {
  const target = useContext(Highlight);
  return target && posts.includes(target) ? target : undefined;
}

export function DraftMarker() {
  const label = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = label.current;
    if (node && document.activeElement === document.body) {
      node.focus({ preventScroll: true });
      node.parentElement?.scrollIntoView?.({ block: 'center' });
    }
  }, []);
  return (
    <div ref={label} tabIndex={0} data-testid="reviewed-draft"
      className="text-[14px] font-[600] text-center py-[6px] focus-visible:underline">
      Draft from your link
    </div>
  );
}
