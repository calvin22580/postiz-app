// OURS (2026-12-15): only the signed-in group read and editor save use this
// check. Never put the session, or the check, in post settings or share links.
import { ConflictException } from '@nestjs/common';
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
    check: (root: Root, member: Membership) => createHmac('sha256', auth)
      .update(JSON.stringify(['calendar-edit', orgId, userId, sessionsValidAfter, member.id, member.updatedAt,
        root.id, root.group, root.integrationId, root.state, root.updatedAt, root.content, root.publishDate]))
      .digest('hex'),
  };
}

export function calendarGroup<T extends Group & { siblings: Group[] }>(data: T, session: CalendarSession, member?: Membership) {
  const mark = <G extends Group>(group: G) => {
    const root = group.posts[0];
    // Also mark a fresh read of a scheduled assistant post. The owner can
    // deliberately return it to drafts, but an older draft tab cannot.
    if (root?.creationMethod !== 'MCP') return group;
    if (!session || !member) throw calendarConflict();
    return { ...group, calendarCheck: session.check(root, member) };
  };
  return { ...mark(data), siblings: data.siblings.map(mark) };
}

// The editor supplies IDs even on new posts. Check stored assistant roots,
// including ones a group sweep could replace, before reserving any places.
export function checkCalendarEdits(posts: Edit[], existing: Map<string, Root>, session: CalendarSession, member?: Membership) {
  const roots = [...existing.values()].filter(row => row.creationMethod === 'MCP' && !row.parentPostId);
  for (const post of posts) {
    const check = 'calendarCheck' in post ? post.calendarCheck : undefined;
    const root = existing.get(post.value[0].id);
    if (roots.some(row => !row.deletedAt && row.group === post.group &&
        row.integrationId === post.integration.id && row.id !== root?.id)) throw calendarConflict();

    // Upsert also writes every reply by ID. Don't let a different channel
    // move a protected thread, or turn its root into a reply.
    for (const part of post.value.slice(1)) {
      const saved = existing.get(part.id);
      if (saved?.creationMethod === 'MCP' &&
          (!saved.parentPostId || saved.group !== root?.group || root.creationMethod !== 'MCP')) {
        throw calendarConflict();
      }
    }
    if (check === undefined && root?.creationMethod !== 'MCP') continue;
    if (!session || !member || !root || root.creationMethod !== 'MCP' || root.deletedAt || root.parentPostId ||
        root.group !== post.group || root.integrationId !== post.integration.id ||
        typeof check !== 'string' || !/^[0-9a-f]{64}$/.test(check) ||
        !timingSafeEqual(Buffer.from(check), Buffer.from(session.check(root, member)))) {
      throw calendarConflict();
    }
  }
}
