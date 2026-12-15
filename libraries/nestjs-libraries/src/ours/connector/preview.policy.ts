// OURS (2026-12-15): the calendar and the public reader use the same rule.
// A simulated release has a published state but never reaches a platform.
import { SANDBOX_IDENTIFIER } from '../sandbox/sandbox.config';

type Card = {
  creationMethod: string;
  state: string;
  integration: { providerIdentifier: string };
};

export const canSharePreview = (post: Card, assistantParent = false) =>
  (!assistantParent && post.creationMethod !== 'MCP') ||
  (post.state === 'PUBLISHED' && post.integration.providerIdentifier !== SANDBOX_IDENTIFIER);

// Calendar edits can add WEB replies. Resolve the ancestry even for a direct
// reply link. Only follow the requested branch, never the rest of a batch.
export function previewThread<T extends Card & { id: string; parentPostId: string | null }>(
  rows: T[], id: string
): T[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  const path: T[] = [];
  const seen = new Set<string>();
  const requested = byId.get(id);
  if (!requested) return [];
  let row = requested;
  while (true) {
    if (seen.has(row.id)) return [];
    seen.add(row.id);
    path.push(row);
    if (row.parentPostId === null) break;
    const parent = byId.get(row.parentPostId);
    if (!parent) return []; // Missing, deleted or outside this team, group or channel.
    row = parent;
  }

  let assistant = false;
  for (const ancestor of path.reverse()) {
    assistant ||= ancestor.creationMethod === 'MCP';
    if (!canSharePreview(ancestor, assistant)) return [];
  }

  const result = [requested];
  const children = new Map<string, T[]>();
  for (const child of rows) {
    if (child.parentPostId === null) continue;
    const siblings = children.get(child.parentPostId) ?? [];
    siblings.push(child);
    children.set(child.parentPostId, siblings);
  }
  let current = requested;
  while (true) {
    const child = children.get(current.id)?.find(item => canSharePreview(item, assistant));
    if (!child || seen.has(child.id)) return result;
    assistant ||= child.creationMethod === 'MCP';
    seen.add(child.id);
    result.push(child);
    current = child;
  }
}
