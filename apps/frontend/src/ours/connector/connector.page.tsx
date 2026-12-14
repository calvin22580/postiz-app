'use client';
// OURS (2026-12-12): the assistant screen shows partial previews. The owner
// opens the saved day and chooses the draft to review in the calendar editor.
// OURS (2026-12-14): share the signed-out setup and prioritise drafts on return.
import { ConnectorSetup } from './connector.setup';
import { FC, useId, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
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
const calendarLink = (date: string) => {
  const d = newDayjs(date).format('YYYY-MM-DD');
  return `/launches?display=day&startDate=${d}&endDate=${d}`;
};

// Sends a change and reloads the screen. Returns the error to show, if any.
const useConnectorDelete = () => {
  const fetch = useFetch();
  const { mutate } = useConnector();
  return async (path: string) => {
    const res = await fetch(`/ours/connector${path}`, { method: 'DELETE' });
    if (!res.ok) return (await readError(res)) || 'Something went wrong. Please try again.';
    await mutate();
    return null;
  };
};

const WaitingRow: FC<{ post: WaitingPost }> = ({ post }) => {
  const detailsId = useId();
  const removeFromConnector = useConnectorDelete();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const suggested = newDayjs(post.publishDate);
  const remove = async () => {
    if (!(await deleteDialog(
      'Delete this draft and any replies? Close the draft in the calendar first. Deleting it can’t be undone.',
      'Delete draft'
    ))) {
      return;
    }
    setBusy(true);
    try {
      const problem = await removeFromConnector(`/posts/${encodeURIComponent(post.group)}`);
      toaster.show(problem || 'Draft deleted', problem ? 'warning' : 'success');
    } catch {
      toaster.show('We couldn’t confirm the deletion. Refresh the page to check.', 'warning');
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex gap-[14px] py-[16px] first:pt-0 last:pb-0" data-testid="connector-waiting-post">
      {post.image && (
        <img src={post.image} alt="" className="w-[72px] h-[72px] mobile:w-[44px] mobile:h-[44px] rounded-[8px] object-cover shrink-0" />
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-[8px]">
        <div id={detailsId} className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] text-[14px]">
          <img
            src={post.channel.picture || '/no-picture.jpg'}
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
          <p className="text-[14px]">This time has passed. Open the draft on the day shown and choose a future time.</p>
        )}
        {post.channel.disabled && (
          <p className="text-[14px]">This channel is switched off. Switch it on before scheduling.</p>
        )}
        <div className="flex flex-wrap items-center gap-[16px]">
          {busy ? (
            <span role="status">Deleting draft…</span>
          ) : (
            <>
              <a
                href={calendarLink(post.publishDate)}
                aria-describedby={detailsId}
                className={clsx(primary, 'focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2')}
                data-testid="connector-open-calendar"
              >
                Open in calendar
              </a>
              <button type="button" className={quiet} onClick={remove} data-testid="connector-delete">
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    </li>
  );
};

const Waiting: FC<{ posts: WaitingPost[]; total: number }> = ({ posts, total }) => (
  <Card testId="connector-waiting">
    <div className="flex flex-col gap-[4px]">
      <h2 className="text-[17px] font-[600]">Drafts for review{total ? ` (${total})` : ''}</h2>
      {!!total && <p className="text-[14px] leading-[1.6] text-textItemBlur">
        Select the draft at the suggested time on the right channel. Use “Show more” if needed.
        In the calendar editor, check every word, all replies, links and media, the destination account and
        the time. You can schedule it only there. Opening the calendar won’t schedule or publish anything.
      </p>}
    </div>
    {posts.length ? (
      <ul className="flex flex-col divide-y divide-newBorder">
        {posts.map((p) => (
          <WaitingRow key={p.id} post={p} />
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

const ConnectionRow: FC<{ connection: AssistantConnection }> = ({ connection }) => {
  const removeFromConnector = useConnectorDelete();
  const toaster = useToaster();
  const disconnect = async () => {
    if (
      !(await deleteDialog(
        `Disconnect ${connection.name}? It won’t be able to see your channels or save posts until you connect it again.`,
        'Disconnect'
      ))
    ) {
      return;
    }
    const problem = await removeFromConnector(`/connections/${connection.id}`);
    toaster.show(problem || `${connection.name} disconnected`, problem ? 'warning' : 'success');
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-[12px] py-[12px] first:pt-0 last:pb-0" data-testid="connector-connection">
      <div className="flex flex-col min-w-0 [overflow-wrap:anywhere]">
        <span className="text-[15px] font-[600]"><bdi>{connection.name}</bdi></span>
        <span className="text-[14px] text-textItemBlur">
          Connected {newDayjs(connection.connectedAt).format('DD/MM/YYYY')}
        </span>
      </div>
      <button type="button" className={quiet} onClick={disconnect}>
        Disconnect
      </button>
    </li>
  );
};

const Connections: FC<{ connections: AssistantConnection[] }> = ({ connections }) => (
  <Card testId="connector-connections">
    <h2 id="connections" tabIndex={-1} className="text-[17px] font-[600]">Connected apps</h2>
    {connections.length ? (
      <ul className="flex flex-col divide-y divide-newBorder">
        {connections.map((c) => (
          <ConnectionRow key={c.id} connection={c} />
        ))}
      </ul>
    ) : (
      <p className="text-[15px] leading-[1.6]">No apps are connected yet.</p>
    )}
  </Card>
);

export const ConnectorPage: FC = () => {
  const { data, error, mutate, isValidating } = useConnector();
  // SWR exposes failures via error, including a failed manual retry.
  const refresh = (): void => { void mutate().catch(() => undefined); };
  const waiting = data?.on && <Waiting posts={data.waiting} total={data.waitingTotal} />;

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="text-[26px] font-[600]" data-testid="connector-heading">
          AI assistants
        </h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Your assistant writes the posts in chat. {brand.name} saves drafts for you to check and schedule in the calendar editor. You’ll need a connected channel and an active plan or trial to save.
        </p>
      </div>
      {error ? (
        <Notice testId="connector-error">
          We couldn’t load this page.{' '}
          <button type="button" className="underline" disabled={isValidating} onClick={refresh}>
            {isValidating ? 'Trying again…' : 'Try again'}
          </button>
        </Notice>
      ) : !data ? (
        <div className="flex flex-col gap-[16px]" aria-busy="true">
          <span role="status" className="sr-only">Loading AI assistants…</span>
          <div className="h-[200px] rounded-[14px] bg-newBgLineColor animate-pulse" />
          <div className="h-[160px] rounded-[14px] bg-newBgLineColor animate-pulse" />
        </div>
      ) : !data.on ? (
        <Notice testId="connector-off">AI assistants are unavailable. You can still review existing drafts in your <a className="underline focus-visible:ring-2" href="/launches">calendar</a>.</Notice>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-[16px] text-[14px]">
            <button type="button" className={secondary} disabled={isValidating}
              onClick={refresh}>
              {isValidating ? 'Refreshing…' : 'Refresh drafts and apps'}
            </button>
            {data.waitingTotal > 0 && <a href="#setup" className="underline underline-offset-4 focus-visible:ring-2">Set up an assistant</a>}
            <a href="#connections" className="underline underline-offset-4 focus-visible:ring-2">
              Connected apps ({data.connections.length})
            </a>
          </div>
          {data.waitingTotal > 0 && waiting}
          <ConnectorSetup setup={data} />
          {data.waitingTotal === 0 && waiting}
          <Connections connections={data.connections} />
        </>
      )}
    </Shell>
  );
};
