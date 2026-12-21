// OURS: the Sandbox label on upstream surfaces that show a post (calendar
// rows, the post preview and the post editor's preview) or a channel (the
// channel lists), so a test post is never presented as one that will go out.
// Each is called from upstream by one marked line and renders nothing for any
// other channel.
import { FC } from 'react';
import { SandboxNotice } from '@gitroom/frontend/ours/sandbox/sandbox.notice';

export const isSandboxChannel = (identifier?: string) => identifier === 'sandbox';

// Calendar rows: the full label where a row is wide enough to read it (day
// and list views), the short Sandbox badge in the narrow week and month
// cells, so every view says which posts are tests.
export const SandboxCalendarMarker: FC<{ identifier?: string; display: string }> = ({
  identifier,
  display,
}) =>
  isSandboxChannel(identifier) ? (
    <div className="text-start" data-testid="sandbox-calendar-marker">
      {display === 'day' ? (
        <SandboxNotice compact text="Test only, never publishes" />
      ) : (
        <SandboxNotice compact title="Sandbox: test only, never publishes" />
      )}
    </div>
  ) : null;

// Channel lists (the calendar's channel sidebar, the calendar's channel
// filter and the phone channel picker): a Sandbox channel's name says
// "Sandbox" until the owner renames it, so the label can't live in the name.
// Called in place of the bare name. A Sandbox channel gets the name on a
// truncating line of its own (so it keeps its "…" in every browser) and the
// badge on the line under it; any other channel's name is the same plain text
// as before.
export const SandboxChannelName: FC<{ name: string; identifier?: string }> = ({ name, identifier }) =>
  isSandboxChannel(identifier) ? (
    <>
      <div className="truncate">{name}</div>
      <div className="mt-[2px] leading-none" data-testid="sandbox-channel-marker">
        <SandboxNotice compact label="Test only" title="Sandbox: test only, never publishes" />
      </div>
    </>
  ) : (
    <>{name}</>
  );

export const SandboxPreviewMarker: FC<{ identifier?: string }> = ({ identifier }) =>
  isSandboxChannel(identifier) ? (
    <div data-testid="sandbox-preview-marker">
      <SandboxNotice />
    </div>
  ) : null;

// The post editor's shared ("global") preview, before a channel's own tab is
// opened: says which of the chosen channels are Sandbox ones. All Sandbox: the
// full notice. Some: what happens to each.
export const SandboxEditorMarker: FC<{ identifiers: (string | undefined)[] }> = ({ identifiers }) => {
  const sandbox = identifiers.filter(isSandboxChannel).length;
  if (!sandbox) {
    return null;
  }
  return (
    <div className="mb-[12px]" data-testid="sandbox-editor-marker">
      {sandbox === identifiers.length ? (
        <SandboxNotice />
      ) : (
        <SandboxNotice
          text={`What goes to your Sandbox ${sandbox === 1 ? 'channel is' : 'channels is'} a test and is never published. Your other channels publish as normal.`}
        />
      )}
    </div>
  );
};
