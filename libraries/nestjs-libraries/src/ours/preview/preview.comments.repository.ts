// OURS (2026-12-27): deleting comments left on a post's preview page.
import { Injectable } from '@nestjs/common';
import { PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class PreviewCommentsRepository {
  constructor(private _transaction: PrismaTransaction) {}

  // With its replies. The comment goes first, so that a reply being saved at
  // that moment is either refused or found here.
  delete(organizationId: string, id: string) {
    const deletedAt = new Date();
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.comments.updateMany({ where: { id, organizationId, deletedAt: null }, data: { deletedAt } });
      if (count) await tx.comments.updateMany({ where: { parentId: id, organizationId, deletedAt: null }, data: { deletedAt } });
      return count > 0;
    });
  }
}
