// OURS (2026-12-15): Calendar cards are roots. A published state can survive
// unsent edits, so assistant threads never have an anonymous Kanosena preview.
type Card = { creationMethod: string };
type Row = Card & { id: string; parentPostId: string | null };

export const canSharePreview = (post: Card) => post.creationMethod !== 'MCP';

// A direct link to a WEB reply must also pass every ancestor. Keep those
// ancestors separate from the visible posts so only writes need to hold them.
export function previewBranch<T extends Row>(rows: T[], id: string): { ancestors: T[]; posts: T[] } {
  const byId = new Map(rows.map(row => [row.id, row]));
  const ancestors: T[] = [];
  const seen = new Set<string>();
  const requested = byId.get(id);
  let row = requested;
  while (true) {
    // Missing, deleted, outside this team/group/channel, circular or private.
    if (!row || seen.has(row.id) || !canSharePreview(row)) return { ancestors: [], posts: [] };
    seen.add(row.id);
    if (row !== requested) ancestors.push(row);
    if (row.parentPostId === null) break;
    row = byId.get(row.parentPostId);
  }

  const posts = [requested];
  const children = new Map<string, T>();
  for (const child of rows) {
    if (child.parentPostId !== null && !children.has(child.parentPostId) && canSharePreview(child)) {
      children.set(child.parentPostId, child);
    }
  }
  let current = requested;
  while (true) {
    const child = children.get(current.id);
    if (!child || seen.has(child.id)) return { ancestors: ancestors.reverse(), posts };
    seen.add(child.id);
    posts.push(child);
    current = child;
  }
}

export const previewThread = <T extends Row>(rows: T[], id: string) => previewBranch(rows, id).posts;
