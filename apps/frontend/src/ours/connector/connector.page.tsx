'use client';
// OURS (2026-12-12): the assistant screen shows partial previews. The owner
// can still open the saved day to review drafts in the calendar.
// OURS (2026-12-14): share the signed-out setup and prioritise drafts on return.
import { connectionGuidance } from './assistant.setup';
import { ConnectorSetup } from './connector.setup';
import { draftHandle, visitCalendar } from './draft.link';
import { FC, MutableRefObject, useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SWRConfig } from 'swr';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { ConnectorConfirmation } from './connector.confirmation';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { SandboxCalendarMarker } from '@gitroom/frontend/ours/sandbox/sandbox.markers';
import { getTimezone, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import {
  AssistantConnection,
  useConnector,
  WaitingPost,
} from '@gitroom/frontend/ours/connector/connector.hooks';

const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 min-w-0 bg-newBgColorInner overflow-auto p-[40px] mobile:p-[16px]">
    <div className="max-w-[820px] mx-auto flex flex-col gap-[24px] [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-btnPrimary [&_button:focus-visible]:ring-offset-2">{children}</div>
  </div>
);

const Card: FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => (
  <section
    data-testid={testId}
    className="flex flex-col gap-[16px] rounded-[14px] border border-newBorder bg-newBgColor p-[20px] mobile:p-[16px]"
  >
    {children}
  </section>
);

const Notice: FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => (
  <div
    data-testid={testId}
    className="rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[12px] text-[14px] leading-[1.6]"
  >
    {children}
  </div>
);

const primary = 'inline-flex items-center justify-center h-[38px] px-[18px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-[500] disabled:opacity-50';
const secondary =
  'inline-flex items-center justify-center h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] font-[500] hover:bg-newBgLineColor disabled:opacity-50';
const quiet = 'text-[14px] text-textItemBlur underline-offset-[3px] hover:text-newTextColor hover:underline disabled:opacity-50';

// CalendarWeekProvider accepts a day range, including past dates. A fresh
// navigation reads the signed-in calendar without carrying any draft data.
export const calendarLink = (date: string) => {
  const d = newDayjs(date).format('YYYY-MM-DD');
  return `/launches?display=day&startDate=${d}&endDate=${d}`;
};

// OURS (2026-12-15): refresh temporarily unmounts both lists and their headings.
type FocusTarget = 'connections' | 'review-drafts';
type Review = Pick<ReturnType<typeof useConnector>, 'refresh' | 'begin'> & {
  focusAfterRead: MutableRefObject<FocusTarget | null>;
};

function linkedDraft(posts: WaitingPost[], handle: string) {
  const matches = posts.filter(p => p.handle === handle);
  return matches.length === 1 ? matches[0] : undefined;
}

const useConnectorDelete = ({ begin, refresh, focusAfterRead }: Review, target: FocusTarget) => {
  const fetch = useFetch();
  const user = useUser()!;
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{
    trigger: HTMLButtonElement; current: () => boolean;
  } | null>(null);
  const ask = (trigger: HTMLButtonElement) => {
    focusAfterRead.current = target;
    setAttempt({ trigger, current: begin() });
  };
  const decide = async (confirmed: boolean, path: string, success: string, post?: WaitingPost) => {
    if (!attempt) return;
    const { current, trigger } = attempt;
    setAttempt(null);
    if (!confirmed || !current() || document.hidden || draftHandle(window.location.hash) !== null) {
      focusAfterRead.current = null;
      trigger.focus();
      return;
    }
    document.getElementById(target)?.focus();
    setBusy(true);
    try {
      const res = await fetch(`/ours/connector${path}`, {
        method: 'DELETE',
        body: JSON.stringify({ userId: user.id, orgId: user.orgId, id: post?.id, updatedAt: post?.updatedAt }),
      });
      const message = res.ok ? success : (await readError(res)) || 'Couldn’t confirm the change.';
      if (current()) toaster.show(message, res.ok ? 'success' : 'warning');
    } catch {
      if (current()) toaster.show('We couldn’t confirm the change. Check before trying again.', 'warning');
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  return { busy, ask, confirming: attempt?.current(), decide };
};

const WaitingRow: FC<{ post: WaitingPost; review: Review; focused: boolean }> = ({ post, review, focused }) => {
  const detailsId = useId();
  const { busy, ask, confirming, decide } = useConnectorDelete(review, 'review-drafts');
  const toaster = useToaster();
  // OURS (2026-12-15): leave editing to a separate, ordinary calendar action.
  const mark = focused && post.calendarMark && /^[a-f0-9]{64}$/.test(post.calendarMark)
    ? post.calendarMark : undefined;
  const suggested = newDayjs(post.publishDate);
  const open = async (highlight: boolean) => {
    const started = Date.now();
    const latest = await review.refresh();
    if (!latest?.on || document.hidden || (focused && draftHandle(window.location.hash) !== post.handle)) return;
    const match = linkedDraft(latest.waiting, post.handle);
    const elapsed = Date.now() - started;
    if (elapsed >= 0 && elapsed < 30000 && match && match.id === post.id && match.group === post.group &&
        match.calendarMark === post.calendarMark && match.updatedAt === post.updatedAt &&
        match.publishDate === post.publishDate && match.text === post.text && match.image === post.image &&
        match.channel.id === post.channel.id && match.channel.name === post.channel.name &&
        match.channel.identifier === post.channel.identifier && match.channel.disabled === post.channel.disabled) {
      visitCalendar(calendarLink(match.publishDate) + (highlight && mark ? '#review=' + mark : ''));
    } else {
      toaster.show('This draft changed. Check the latest details before opening the calendar.', 'warning');
    }
  };
  return (
    <li className="flex gap-[14px] py-[16px] first:pt-0 last:pb-0" data-testid="connector-waiting-post">
      {!focused && post.image && (
        <img src={post.image} alt="" className="w-[72px] h-[72px] mobile:w-[44px] mobile:h-[44px] rounded-[8px] object-cover shrink-0" />
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-[8px]">
        <div id={detailsId} className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] text-[14px]">
          <img
            src={(!focused && post.channel.picture) || '/no-picture.jpg'}
            alt=""
            className="w-[22px] h-[22px] rounded-full object-cover"
          />
          <PlatformIcon identifier={post.channel.identifier} size={18} />
          <bdi className="font-[600] [overflow-wrap:anywhere]">{post.channel.name}</bdi>
          <span>Suggested for {suggested.format('ddd DD/MM/YYYY')} at {suggested.format('HH:mm')} ({getTimezone()})</span>
        </div>
        <SandboxCalendarMarker identifier={post.channel.identifier} display="day" />
        <p className="text-[14px] font-[600]">Partial preview</p>
        <p className="text-[15px] leading-[1.6] whitespace-pre-line break-words" dir="auto">
          {post.text || 'No text to preview.'}
        </p>
        {suggested.valueOf() <= Date.now() && (
          <p className="text-[14px]">This time has passed. Open the draft and choose a future time.</p>
        )}
        {post.channel.disabled && (
          <p className="text-[14px]">This channel is switched off. Switch it on before scheduling.</p>
        )}
        {focused && (
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            {mark
              ? 'Find this draft highlighted in the calendar or view the whole day. '
              : 'On the day shown, match the channel, time and preview. Use “Show more” if needed. '}
            Check the full post, replies, links, media and account in the calendar editor. Opening it won’t schedule or publish anything.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-[16px]">
          {busy ? (
            <span role="status">Deleting draft…</span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => open(!!mark)}
                aria-describedby={detailsId}
                className={clsx(primary, 'focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2')}
                data-testid="connector-open-calendar"
              >
                {focused && !mark ? 'View day' : 'Open in calendar'}
              </button>
              {mark && (
                <button type="button" onClick={() => open(false)}
                  className={secondary} aria-describedby={detailsId} data-testid="connector-view-day">
                  View day
                </button>
              )}
              {!focused && <button type="button" className={quiet} onClick={event => ask(event.currentTarget)}
                aria-describedby={detailsId} data-testid="connector-delete">
                Delete
              </button>}
              {confirming && (
                <ConnectorConfirmation title="Delete this draft?" action="Delete draft"
                  onDecision={yes => decide(yes, `/posts/${encodeURIComponent(post.group)}`, 'Draft deleted', post)}>
                  <p>
                    <bdi className="font-[600]">{post.channel.name}</bdi><br />
                    {suggested.format('ddd DD/MM/YYYY [at] HH:mm')} ({getTimezone()})
                  </p>
                  <div>
                    <p className="font-[600]">Partial preview</p>
                    <p dir="auto" className="whitespace-pre-line">{post.text || 'No text to preview.'}</p>
                  </div>
                  <p>Close the draft in the calendar first. This deletes the draft and any replies.
                    Other drafts and saved media stay in place. You can’t undo this.</p>
                </ConnectorConfirmation>
              )}
            </>
          )}
        </div>
      </div>
    </li>
  );
};

const Waiting: FC<{ posts: WaitingPost[]; total: number; review: Review; focused?: boolean; scheduling?: boolean }> = ({
  posts, total, review, focused = false, scheduling = false,
}) => (
  <Card testId="connector-waiting">
    <div className="flex flex-col gap-[4px]">
      <h2 id="review-drafts" tabIndex={-1} className="text-[17px] font-[600] focus:ring-2 focus:ring-btnPrimary">
        {focused ? 'Draft from your link' : 'Drafts for review'}
        {!focused && total > 0 && ` (${total})`}
      </h2>
      {!!total && !focused && <p className="text-[14px] leading-[1.6] text-textItemBlur">
        Match the channel, time and preview in the calendar. Use “Show more” if needed.
        In the calendar editor, check every word, all replies, links and media, the destination account and
        the time. {scheduling
          ? 'You can schedule it there, or in the chat with an app you let schedule.'
          : 'You can schedule it only there.'}{' '}
        Opening the calendar won’t schedule or publish anything.
      </p>}
    </div>
    {posts.length ? (
      <ul aria-labelledby="review-drafts" className="flex flex-col divide-y divide-newBorder">
        {posts.map((p) => (
          <WaitingRow key={p.id} post={p} review={review} focused={focused} />
        ))}
      </ul>
    ) : (
      <p className="text-[15px] leading-[1.6]" data-testid="connector-waiting-empty">
        Nothing is waiting. Posts an AI assistant saves for you will appear here, and in the calendar as drafts.
      </p>
    )}
    {total > posts.length && (
      <p className="text-[14px] text-textItemBlur">
        Showing the first {posts.length}. The rest are in the calendar as drafts.
      </p>
    )}
  </Card>
);

// OURS (2026-12-15): use the existing connection ID, never its place in
// the list. Extend a short reference if two registrations share a prefix.
function connectionReference(id: string, connections: AssistantConnection[]) {
  let length = 8;
  while (length < id.length && connections.some(other =>
    other.id !== id && other.id.slice(0, length) === id.slice(0, length)
  )) length += 4;
  return id.slice(0, length);
}

function connectionChoices({ choice, destinationLookups, schedule }: AssistantConnection) {
  if (choice === 'read') return ['Read-only'];
  if (choice !== 'draft' && choice !== 'import' && choice !== 'remove' && choice !== 'both') {
    return null;
  }
  return [
    destinationLookups === true ? 'Read, save drafts and look up destinations' : 'Read and save drafts',
    choice === 'import' || choice === 'both' ? 'Import media from public links' : 'No media import',
    choice === 'remove' || choice === 'both'
      ? 'Permanently delete any assistant’s waiting drafts and their replies'
      : 'No draft deletion',
    // OURS (2026-12-23): shown only where scheduling was chosen.
    ...(schedule ? ['Schedule the drafts it saves, without you pressing Schedule'] : []),
  ];
}

const ConnectionRow: FC<{
  connection: AssistantConnection; reference: string; review: Review;
}> = ({ connection, reference, review }) => {
  const { busy, ask, confirming, decide } = useConnectorDelete(review, 'connections');
  const detailsId = useId();
  const { name, connectedAt } = connection;
  const date = Number.isFinite(Date.parse(connectedAt))
    ? `First connected ${newDayjs(connectedAt).format('DD/MM/YYYY [at] HH:mm')} (${getTimezone()})`
    : 'First connection date unavailable';
  const choices = connectionChoices(connection);
  const receipt = (
    <div className="min-w-0 max-w-full text-[14px] leading-[1.5] [overflow-wrap:anywhere]">
      <h3 className="flex flex-wrap items-baseline gap-x-[10px]">
        <bdi className="text-[16px] font-[600]">{name}</bdi>
        <span className="tabular-nums">Ref {reference}</span>
      </h3>
      <p className="text-textItemBlur">{date}</p>
      {choices ? (
        <ul className="mt-[6px]" aria-label="Recorded permissions">
          {choices.map(choice => <li key={choice} className="first:font-[600]">{choice}</li>)}
        </ul>
      ) : <p className="mt-[6px]">Permission details unavailable</p>}
    </div>
  );
  return (
    <li className="flex items-start justify-between gap-[12px] mobile:flex-col py-[16px] first:pt-0 last:pb-0" data-testid="connector-connection">
      <div id={detailsId} className="min-w-0 max-w-full">{receipt}</div>
      <button type="button" className={clsx(secondary, 'shrink-0 min-h-[44px]')} disabled={busy}
        aria-label={`Disconnect ${name}, ref ${reference}`} aria-describedby={detailsId}
        onClick={event => ask(event.currentTarget)}>
        Disconnect
      </button>
      {confirming && (
        <ConnectorConfirmation title="Disconnect this link?" action="Disconnect"
          onDecision={yes => decide(yes, `/connections/${encodeURIComponent(connection.id)}`, 'This connection has been removed.')}>
          {choices && <p className="text-[14px]">Permission choices recorded in {brand.name}</p>}
          {receipt}
          <p>
            This stops access through this connection only. Work already started may finish.
            Other connections, saved drafts and media stay in place. The app may keep information it already received.
          </p>
        </ConnectorConfirmation>
      )}
    </li>
  );
};

const Connections: FC<{ connections: AssistantConnection[]; review: Review }> = ({ connections, review }) => (
  <Card testId="connector-connections">
    <h2 id="connections" tabIndex={-1} className="text-[17px] font-[600] focus:ring-2 focus:ring-btnPrimary">Connected apps</h2>
    <p className="text-[14px] leading-[1.6] text-textItemBlur">
      These are your apps for this business. Permission choices in {brand.name} don’t confirm that an app is connected or working.{' '}
      {connectionGuidance} Work already started may finish after you disconnect.
    </p>
    {connections.length ? (
      <>
        {connections.some(connectionChoices) && (
          <p className="text-[14px] leading-[1.5]">
            Assistant read access covers unpublished posts, media links, connected channels and any shared business profile.{' '}
            {connections.some(c => c.schedule)
              ? 'Only a connection marked “Schedule the drafts it saves” can schedule. None can post at once.'
              : 'No assistant permission here allows scheduling or publishing.'}
          </p>
        )}
        <ul aria-labelledby="connections" className="flex flex-col divide-y divide-newBorder">
          {connections.map(c => (
            <ConnectionRow key={c.id} connection={c} reference={connectionReference(c.id, connections)} review={review} />
          ))}
        </ul>
      </>
    ) : (
      <p className="text-[15px] leading-[1.6]">You haven’t connected any apps here yet.</p>
    )}
  </Card>
);

// OURS (2026-12-14): a fragment only selects a verified preview in
// this business. Never send it to the API or fall back to a different row.
const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
const readDraft = () => {
  const handle = draftHandle(window.location.hash);
  return handle === null ? '' : handle || 'invalid';
};

const Reload = () => (
  <Notice testId="connector-changed">
    We couldn’t confirm your account and business.{' '}
    <button type="button" id="assistant-reload" className="underline" onClick={() => window.location.reload()}>Reload the page</button>
  </Notice>
);

export const ConnectorPage: FC = () => {
  const user = useUser();
  const handle = useSyncExternalStore(subscribe, readDraft, () => '');
  const key = JSON.stringify([user?.id, user?.orgId, handle]);
  const previous = useRef(key);
  const focusAfterRead = useRef<FocusTarget | null>(null);
  useLayoutEffect(() => {
    if (previous.current !== key && focusAfterRead.current) {
      focusAfterRead.current = null;
      (document.getElementById('assistant-heading') ?? document.getElementById('assistant-reload'))?.focus();
    }
    previous.current = key;
  }, [key]);
  if (!user?.id?.trim() || !user.orgId?.trim()) return <Shell><Reload /></Shell>;
  // A new cache on re-entry also isolates A → B → A and pending reads.
  return (
    <SWRConfig key={key} value={{ provider: () => new Map() }}>
      <Overview userId={user.id} orgId={user.orgId} handle={handle} focusAfterRead={focusAfterRead} />
    </SWRConfig>
  );
};

const Overview: FC<{
  userId: string; orgId: string; handle: string; focusAfterRead: Review['focusAfterRead'];
}> = ({ userId, orgId, handle, focusAfterRead }) => {
  // Capture focus at each read, even if another refresh finished while a
  // deletion was pending. The hook skips the callback after a business change.
  const rememberList = useCallback(() => {
    const list = document.activeElement?.closest('ul')?.getAttribute('aria-labelledby');
    if (list === 'connections' || list === 'review-drafts') focusAfterRead.current = list;
  }, [focusAfterRead]);
  const review = { ...useConnector(userId, orgId, rememberList), focusAfterRead };
  const { data, error, refresh, isValidating } = review;
  useLayoutEffect(() => {
    if (isValidating || !focusAfterRead.current || (!data && !error)) return;
    const heading = document.getElementById(focusAfterRead.current);
    focusAfterRead.current = null;
    if (document.activeElement === document.body) {
      (heading ?? document.getElementById('assistant-heading'))?.focus();
    }
  }, [isValidating, data, error, focusAfterRead]);
  const waiting = !isValidating && data?.on && <Waiting posts={data.waiting} total={data.waitingTotal} review={review} scheduling={data.scheduling} />;
  const selected = data?.on && handle && handle !== 'invalid' ? linkedDraft(data.waiting, handle) : undefined;

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 id="assistant-heading" tabIndex={-1} className="text-[26px] font-[600] focus:ring-2 focus:ring-btnPrimary" data-testid="connector-heading">
          AI assistants
        </h1>
        {!error && !isValidating && data?.on && (
          <p className="flex flex-col text-[19px] [overflow-wrap:anywhere]" data-testid="connector-business">
            <span className="text-[14px] text-textItemBlur">Current business</span>
            <bdi className="font-[600]">{data.workspace.name}</bdi>
          </p>
        )}
        {!handle && <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Your assistant writes the posts in chat. {brand.name} saves drafts for you to check and schedule in the calendar editor. You’ll need a connected channel and an active plan or trial to save.
        </p>}
      </div>
      {error === 'workspace' ? <Reload /> : error ? (
        <Notice testId="connector-error">
          We couldn’t load this page.{' '}
          <button type="button" className="underline" disabled={isValidating} onClick={refresh}>
            {isValidating ? 'Trying again…' : 'Try again'}
          </button>
        </Notice>
      ) : !data || (isValidating && (handle || !data.on)) ? (
        <div className="flex flex-col gap-[16px]" aria-busy="true">
          <span role="status" className="sr-only">Loading AI assistants…</span>
          <div className="h-[200px] rounded-[14px] bg-newBgLineColor animate-pulse" />
          <div className="h-[160px] rounded-[14px] bg-newBgLineColor animate-pulse" />
        </div>
      ) : !data.on ? (
        <Notice testId="connector-off">AI assistants are unavailable. You can still review existing drafts in your <a className="underline focus-visible:ring-2" href="/launches">calendar</a>.</Notice>
      ) : handle ? (
        <>
          {selected ? <Waiting posts={[selected]} total={1} focused review={review} /> : (
            <Notice testId="connector-missing">
              This link doesn’t match a waiting draft here. Check the business above. The draft may have changed or been removed.
              {data.waitingTotal > data.waiting.length && ` Only the first ${data.waiting.length} drafts are shown. Check the calendar for later dates.`}
            </Notice>
          )}
          <div className="flex flex-wrap items-center gap-[16px] text-[14px]">
            <a href="/connect-claude" className="underline focus-visible:ring-2">All drafts and apps</a>
            <button type="button" className={secondary} onClick={refresh}>Refresh</button>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-[16px] text-[14px]">
            <button type="button" className={secondary} disabled={isValidating}
              onClick={refresh}>
              {isValidating ? 'Refreshing…' : 'Refresh drafts and apps'}
            </button>
            {!isValidating && data.waitingTotal > 0 && <a href="#setup" className="underline underline-offset-4 focus-visible:ring-2">Set up an assistant</a>}
            {!isValidating && <a href="#connections" className="underline underline-offset-4 focus-visible:ring-2">
              Connected apps ({data.connections.length})
            </a>}
          </div>
          {data.waitingTotal > 0 && waiting}
          <ConnectorSetup setup={data} />
          {data.waitingTotal === 0 && waiting}
          {!isValidating && <Connections connections={data.connections} review={review} />}
        </>
      )}
    </Shell>
  );
};
