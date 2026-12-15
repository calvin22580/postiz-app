// OURS (2026-12-15): public links carry only an ID. Resolve its scope first,
// then read the thread in that scope, without loading channel credentials.
import { NotFoundException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { previewThread } from './preview.policy';

export async function publicPreview(db: Pick<Prisma.TransactionClient, 'post'>, id: string, organizationId?: string) {
  const scope = await db.post.findUnique({
    where: { id, organizationId, deletedAt: null },
    select: { organizationId: true, group: true, integrationId: true },
  });
  if (!scope) return [];
  const rows = await db.post.findMany({
    where: {
      ...scope, deletedAt: null,
      integration: { organizationId: scope.organizationId },
    },
    include: {
      integration: { select: {
        id: true, name: true, picture: true, providerIdentifier: true, profile: true,
      } },
      tags: { where: { tag: { deletedAt: null, orgId: scope.organizationId } }, select: { tag: true } },
    },
  });
  return previewThread(rows, id).map(({ integration, tags, ...post }, index) => ({
    ...post, ...(!index ? { integration, tags } : {}),
  }));
}

// Validation (including CAPTCHA) can take time. A reply might have moved
// under an assistant draft since the first read.
export function savePreviewComment(
  db: Pick<PrismaClient, '$transaction'>, previewId: string, args: { data: Prisma.CommentsUncheckedCreateInput }
) {
  return db.$transaction(async tx => {
    const posts = await publicPreview(tx, previewId, args.data.organizationId);
    if (!posts.some(p => p.id === args.data.postId)) throw new NotFoundException('Post not found');
    return tx.comments.create(args);
  }, { isolationLevel: 'RepeatableRead' });
}
