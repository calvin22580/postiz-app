// OURS (2026-12-21): the server's post checks (/posts/valid) name each channel
// by the name it was connected with, so after a rename the composer warned
// "Sandbox · Display (sandbox) post is too long" above a preview labelled
// Spindle. Each check takes the name the composer shows (the channel list's
// customName || name). The server's answer is left as it is: the public API
// and the assistant tools read it too.
// The answer stays untyped (any), as upstream reads it.
type Selected = { integration?: { id: string; name?: string } };

export const withCurrentNames = (checks: any, selected: Selected[]): any =>
  Array.isArray(checks)
    ? checks.map((check: { id: string; name?: string }) => {
        const name = selected.find((s) => s.integration?.id === check.id)?.integration?.name;
        return name ? { ...check, name } : check;
      })
    : checks;
