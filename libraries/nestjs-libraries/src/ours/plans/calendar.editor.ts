// OURS (2026-12-15): only the signed-in group read and editor save use this
// check. Never put the session, or the check, in post settings or share links.
import type { PageChecks } from '../publishing/facebook.authority'; // OURS (2026-12-17): bind pilot edits to their opened version
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Post, User, UserOrganization } from '@prisma/client';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';

type Root = Pick<Post, 'id' | 'group' | 'integrationId' | 'creationMethod' | 'state' | 'content' | 'publishDate' | 'updatedAt' | 'deletedAt' | 'parentPostId'>;
type Membership = Pick<UserOrganization, 'id' | 'updatedAt'>;
type Group = { posts: Root[] };
export type CalendarRequest = Request & { user?: Pick<User, 'id' | 'sessionsValidAfter'> };
export type CalendarSession = ReturnType<typeof calendarSession>;

export function calendarConflict() {
  return new ConflictException('This post or your sign-in has changed. Copy your edits, then reopen the post in Calendar.');
}

// AuthMiddleware has verified this cookie (or header) and resolved the
// effective user and business. Bind each root separately for split saves.
export function calendarSession(orgId: string, req?: CalendarRequest) {
  const auth = req?.cookies?.auth || req?.headers?.auth;
  const user = req?.user;
  if (!orgId || !user?.id || user.sessionsValidAfter === undefined || !auth || typeof auth !== 'string') return undefined;
  const { id: userId, sessionsValidAfter } = user;
  return {
    userId, sessionsValidAfter,
    check: (root: Root, member: Membership, grantId?: string) => createHmac('sha256', auth)
      .update(JSON.stringify(['calendar-edit', orgId, userId, sessionsValidAfter, member.id, member.updatedAt,
        root.id, root.group, root.integrationId, root.state, root.updatedAt, root.content, root.publishDate, ...(grantId ? [grantId] : [])]))
      .digest('hex'),
  };
}

export function checkedRoot(root?: Root, checks?: PageChecks) {
  return root?.creationMethod === 'MCP' ||
    (root?.creationMethod === 'WEB' && checks?.has(root.integrationId));
}

export function calendarGroup<T extends Group & { siblings: Group[] }>(data: T, session: CalendarSession, member?: Membership, checks?: PageChecks) {
  const mark = <G extends Group>(group: G) => {
    const root = group.posts[0];
    // Also mark a fresh read of a scheduled assistant post. The owner can
    // deliberately return it to drafts, but an older draft tab cannot.
    if (!checkedRoot(root, checks)) return group;
    if (!session || !member) throw calendarConflict();
    return { ...group, calendarCheck: session.check(root, member, checks?.get(root.integrationId)) };
  };
  return { ...mark(data), siblings: data.siblings.map(mark) };
}

// A Calendar reply can be WEB even when its original root is MCP. Resolve
// every active chain once, including rows that the group sweep could remove.
// Missing, deleted or cyclic ancestors and competing owners are unsafe.
function threadOwners(existing: Map<string, Root>) {
  const byId = new Map<string, Root>();
  const byGroup = new Map<string, Root>();
  for (const row of existing.values()) {
    if (row.deletedAt || byId.has(row.id)) continue;
    const path = new Set<Root>();
    let owner = row;
    while (owner.parentPostId && !byId.has(owner.id)) {
      if (path.has(owner)) throw calendarConflict();
      path.add(owner);
      owner = existing.get(owner.parentPostId);
      if (!owner || owner.deletedAt) throw calendarConflict();
    }
    owner = byId.get(owner.id) ?? owner;
    path.add(owner);
    for (const part of path) {
      const other = byGroup.get(part.group);
      if ((other && other.id !== owner.id) || part.integrationId !== owner.integrationId ||
          (part.creationMethod === 'MCP' && owner.creationMethod !== 'MCP') ||
          (owner.creationMethod === 'MCP' && part.group !== owner.group)) throw calendarConflict();
      byId.set(part.id, owner);
      byGroup.set(part.group, owner);
    }
  }
  return { byId, byGroup };
}

// The editor supplies IDs even on new posts. Check the whole request before
// reserving any places, then the current channel in its write transaction.
export function checkCalendarEdits(posts: Edit[], existing: Map<string, Root>, session: CalendarSession, member?: Membership, checks?: PageChecks) {
  const { byId, byGroup } = threadOwners(existing);
  const used = new Set<string>();
  for (const post of posts) {
    const check = 'calendarCheck' in post ? post.calendarCheck : undefined;
    const root = existing.get(post.value[0].id);
    if (root?.deletedAt && root.creationMethod !== 'MCP' && check === undefined) {
      throw new NotFoundException('Post not found');
    }
    const swept = byGroup.get(post.group);
    if (swept?.creationMethod === 'MCP' && swept.integrationId === post.integration.id &&
        swept.id !== root?.id) throw calendarConflict();

    for (const part of post.value) {
      if (!existing.has(part.id)) continue;
      const owner = byId.get(part.id);
      if (!owner || used.has(part.id) || (owner.creationMethod === 'MCP' && owner.id !== root?.id)) {
        throw calendarConflict();
      }
      used.add(part.id);
    }
    if (check === undefined && !checkedRoot(root, checks)) continue;
    if (!session || !member || !root || !checkedRoot(root, checks) || root.deletedAt || root.parentPostId ||
        root.group !== post.group || root.integrationId !== post.integration.id ||
        typeof check !== 'string' || !/^[0-9a-f]{64}$/.test(check) ||
        !timingSafeEqual(Buffer.from(check), Buffer.from(session.check(root, member, checks?.get(root.integrationId))))) {
      throw calendarConflict();
    }
  }
}
