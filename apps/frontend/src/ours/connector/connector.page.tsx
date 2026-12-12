'use client';
// OURS (2026-12-12): the assistant screen shows partial previews. The owner
// opens the saved day and chooses the draft to review in the calendar editor.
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
  ConnectorOverview,
  useConnector,
  WaitingPost,
} from '@gitroom/frontend/ours/connector/connector.hooks';

const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 bg-newBgColorInner overflow-auto p-[40px] mobile:p-[16px]">
    <div className="max-w-[820px] mx-auto flex flex-col gap-[28px]">{children}</div>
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

// The address, for apps that ask for it, with a Copy button.
const ConnectorAddress: FC<{ url: string }> = ({ url }) => {
  const toaster = useToaster();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toaster.show('Address copied', 'success');
    } catch {
      toaster.show('Select the address and copy it', 'warning');
    }
  };
  return (
    <div className="flex flex-wrap gap-[8px]" data-testid="connector-address">
      <input
        readOnly
        value={url}
        aria-label="Connector address"
        onFocus={(e) => e.currentTarget.select()}
        className="flex-1 min-w-[240px] h-[38px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[12px] text-[14px]"
      />
      <button type="button" className={secondary} onClick={copy}>
        Copy
      </button>
    </div>
  );
};

const Steps: FC<{ children: React.ReactNode }> = ({ children }) => (
  <ol className="flex flex-col gap-[10px] text-[15px] leading-[1.6] list-decimal ps-[20px]">{children}</ol>
);

const Aside: FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-[14px] leading-[1.6] text-textItemBlur">{children}</p>
);

const APPS = [
  { key: 'claude', label: 'Claude' },
  { key: 'chatgpt', label: 'ChatGPT' },
  { key: 'other', label: 'Other apps' },
] as const;
type AppKey = (typeof APPS)[number]['key'];

// Where ChatGPT adds a custom MCP server (its "Plugins" page). ChatGPT has no
// link that fills the form in, so the steps say what to enter.
const CHATGPT_PLUGINS = 'https://chatgpt.com/plugins';

const ConnectSteps: FC<{ data: Extract<ConnectorOverview, { on: true }> }> = ({ data }) => {
  const [app, setApp] = useState<AppKey>('claude');
  return (
    <Card testId="connector-connect">
      <h2 className="text-[17px] font-[600]">Connect an AI assistant</h2>
      <div role="tablist" aria-label="Choose your AI assistant" className="flex flex-wrap gap-[8px]">
        {APPS.map((a) => (
          <button
            key={a.key}
            type="button"
            role="tab"
            id={`connector-tab-${a.key}`}
            aria-selected={app === a.key}
            aria-controls={`connector-tabpanel-${a.key}`}
            data-testid={`connector-app-${a.key}`}
            onClick={() => setApp(a.key)}
            className={clsx(
              'h-[34px] px-[14px] rounded-full border text-[14px]',
              app === a.key ? 'border-btnPrimary bg-btnPrimary text-white' : 'border-newBorder hover:bg-newBgColorInner'
            )}
          >
            {a.label}
          </button>
        ))}
      </div>
      {app === 'claude' && (
        <div
          role="tabpanel"
          id="connector-tabpanel-claude"
          aria-labelledby="connector-tab-claude"
          className="flex flex-col gap-[16px]"
          data-testid="connector-panel-claude"
        >
          <Steps>
            <li>Choose “Add to Claude”. Claude opens with everything filled in: check it and choose Add.</li>
            <li>Choose Connect. Sign in to {brand.name} if you’re asked to, and allow access.</li>
            <li>
              Ask Claude for posts, for example: “Write three Facebook posts for next week about our winter opening
              hours.”
            </li>
          </Steps>
          <div>
            <a
              href={data.installLink}
              target="_blank"
              rel="noopener noreferrer"
              className={primary}
              data-testid="connector-add-to-claude"
            >
              Add to Claude
            </a>
          </div>
          {/* checked against Claude's help centre, 10/12/2026 */}
          <Aside>
            This works on every Claude plan. The free plan allows one custom connector. On a Team or Enterprise plan,
            an owner adds {brand.name} first, then you connect to it.
          </Aside>
        </div>
      )}
      {app === 'chatgpt' && (
        <div
          role="tabpanel"
          id="connector-tabpanel-chatgpt"
          aria-labelledby="connector-tab-chatgpt"
          className="flex flex-col gap-[16px]"
          data-testid="connector-panel-chatgpt"
        >
          <Steps>
            <li>
              In ChatGPT on the web, open Plugins, choose the plus button, then “Add custom MCP server”.
            </li>
            <li>
              Name it {brand.name}, paste the address below under Connection, and choose OAuth for authentication.
            </li>
            <li>
              Tick “I understand and want to continue”, choose “Create as a plugin”, then sign in to {brand.name} and
              allow access.
            </li>
          </Steps>
          <ConnectorAddress url={data.url} />
          <div>
            <a
              href={CHATGPT_PLUGINS}
              target="_blank"
              rel="noopener noreferrer"
              className={primary}
              data-testid="connector-open-chatgpt"
            >
              Open ChatGPT
            </a>
          </div>
          <Aside>
            At the moment ChatGPT lets an app like this save posts on its Business, Enterprise and Edu plans.
          </Aside>
        </div>
      )}
      {app === 'other' && (
        <div
          role="tabpanel"
          id="connector-tabpanel-other"
          aria-labelledby="connector-tab-other"
          className="flex flex-col gap-[16px]"
          data-testid="connector-panel-other"
        >
          <Aside>
            Le Chat, Claude Code, Cursor, VS Code and other apps that connect to MCP servers: add a connector with
            this address, and sign in to {brand.name} when the app asks. Which plans can add one is up to each app:
            look for “custom connectors” or “MCP servers” in its help pages.
          </Aside>
          <ConnectorAddress url={data.url} />
        </div>
      )}
      <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="connector-what-it-can-do">
        The assistant can read your channels, calendar posts and media library, and add pictures and videos from
        public links. It can save individual drafts and delete drafts saved by any connected assistant.
        {data.profileShared && ' It can also read your business profile and writing preferences.'} It can’t schedule or publish.
      </p>
    </Card>
  );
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
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        Select the draft at the suggested time on the right channel. Use “Show more” if needed.
        In the calendar editor, check every word, all replies, links and media, the destination account and
        the time. You can schedule it only there. Opening the calendar won’t schedule or publish anything.
      </p>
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
      <div className="flex flex-col">
        <span className="text-[15px] font-[600]">{connection.name}</span>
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
    <h2 className="text-[17px] font-[600]">Connected apps</h2>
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
  const { data, error, mutate } = useConnector();

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="text-[26px] font-[600]" data-testid="connector-heading">
          Use {brand.name} in Claude and ChatGPT
        </h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Ask your assistant to write posts in a chat. It saves each post as a draft. You review and schedule
          drafts in the calendar editor, where you can also add replies.
        </p>
      </div>
      {error ? (
        <Notice testId="connector-error">
          We couldn’t load this page.{' '}
          <button type="button" className="underline" onClick={() => mutate()}>
            Try again
          </button>
        </Notice>
      ) : !data ? (
        <div className="flex flex-col gap-[16px]" aria-busy="true">
          <div className="h-[200px] rounded-[14px] bg-newBgLineColor animate-pulse" />
          <div className="h-[160px] rounded-[14px] bg-newBgLineColor animate-pulse" />
        </div>
      ) : !data.on ? (
        <Notice testId="connector-off">This isn’t available yet.</Notice>
      ) : (
        <>
          <ConnectSteps data={data} />
          <Waiting posts={data.waiting} total={data.waitingTotal} />
          <Connections connections={data.connections} />
        </>
      )}
    </Shell>
  );
};
