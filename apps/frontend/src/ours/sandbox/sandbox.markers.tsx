// OURS: the Sandbox label on upstream surfaces that show a post (calendar
// rows, the post preview and the post editor's preview), so a test post is
// never presented as one that will go out. Each is called from upstream by
// one marked line and renders nothing for any other channel.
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
