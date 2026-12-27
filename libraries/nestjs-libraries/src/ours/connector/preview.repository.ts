// OURS (2026-12-15): public links carry only an ID. Resolve its scope first,
// then read the thread in that scope, without loading channel credentials.
import { NotFoundException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { checkCommentRoom } from '../preview/visitor.comment';
import { previewBranch, previewThread } from './preview.policy';

type Reader = Pick<Prisma.TransactionClient, 'post' | 'oursPreviewBlock'>;

async function previewScope(db: Reader, id: string, organizationId?: string) {
  const scope = await db.post.findUnique({
    where: { id, organizationId, deletedAt: null },
    select: { organizationId: true, group: true, integrationId: true },
  });
  if (!scope) return null;
  const where: Prisma.PostWhereInput = {
    ...scope, deletedAt: null, integration: { organizationId: scope.organizationId },
  };
  return { scope, where };
}

// We took this preview down (ours/scripts/preview-page.mjs).
const takenDown = (db: Reader, organizationId: string, rows: { id: string }[]) =>
  db.oursPreviewBlock.findFirst({ where: { organizationId, postId: { in: rows.map(row => row.id) } }, select: { postId: true } });

export async function publicPreview(db: Reader, id: string, organizationId?: string) {
  const match = await previewScope(db, id, organizationId);
  if (!match) return [];
  const rows = await db.post.findMany({
    where: match.where,
    // Only what the page shows, checks comments with or decides visibility by.
    select: {
      id: true, organizationId: true, parentPostId: true, creationMethod: true,
      content: true, image: true, publishDate: true,
      integration: { select: {
        id: true, name: true, picture: true, providerIdentifier: true, profile: true,
      } },
    },
  });
  if (await takenDown(db, match.scope.organizationId, rows)) return [];
  return previewThread(rows, id).map(({ integration, parentPostId, ...post }, index) => ({
    ...post, ...(!index ? { integration } : {}),
  }));
}

const closed = () => new NotFoundException('Post not found');

// Validation can take time. Recheck the branch and hold the target and its
// ancestors through commit. As in Calendar, writing back the same timestamp
// locks the row without advancing its edit version. At Read Committed each
// guard matches the current scope, origin, parent and version even after
// waiting for another writer. Two comments on unchanged posts can both save.
export async function savePreviewComment(
  db: Pick<PrismaClient, '$transaction'>, previewId: string, args: { data: Prisma.CommentsUncheckedCreateInput }
) {
  const { organizationId, postId, parentId, userId } = args.data;
  try {
    return await db.$transaction(async tx => {
      const match = await previewScope(tx, previewId, organizationId);
      if (!match) throw closed();
      const { scope, where } = match;
      const rows = await tx.post.findMany({
        where,
        select: { id: true, parentPostId: true, creationMethod: true, updatedAt: true },
      });
      const { ancestors, posts } = previewBranch(rows, previewId);
      const target = posts.findIndex(p => p.id === postId);
      if (target < 0 || await takenDown(tx, organizationId, rows)) throw closed();
      for (const row of [...ancestors, ...posts.slice(0, target + 1)]) {
        const held = await tx.post.updateMany({
          where: { ...scope, ...row, deletedAt: null },
          data: { updatedAt: row.updatedAt },
        });
        if (held.count !== 1) throw closed();
      }
      // the first post is held by now, so two visitors can't share the last place
      if (!userId) await checkCommentRoom(tx, organizationId, rows.map(row => row.id));
      if (parentId != null) {
        const parent: Prisma.CommentsWhereInput = { id: parentId, organizationId, postId, parentId: null, deletedAt: null };
        const version = await tx.comments.findFirst({ where: parent, select: { updatedAt: true } });
        if (!version) throw closed();
        const held = await tx.comments.updateMany({ where: { ...parent, ...version }, data: version });
        if (held.count !== 1) throw closed();
      }
      return tx.comments.create(args);
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    if ((error as Prisma.PrismaClientKnownRequestError)?.code === 'P2034') throw closed();
    throw error;
  }
}
