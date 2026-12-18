// OURS (2026-12-17): atomically invalidate a scoped login even if the
// provider returns the same ID, token and timestamp. Never issue a grant.
import type { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';

export function connectionWrite<T>(
  db: Pick<PrismaClient, '$transaction'>, organizationId: string, provider: string,
  tx: Prisma.TransactionClient | undefined, write: (client?: Prisma.TransactionClient) => Promise<T>
) {
  if (provider !== 'facebook') return write(tx);
  if (!organizationId) throw new Error('Missing connection workspace');
  const run = async (client: Prisma.TransactionClient) => {
    const result = await write(client);
    if (result) await client.oursFacebookScope.updateMany({
      where: { organizationId }, data: { generation: randomUUID() },
    });
    return result;
  };
  return tx ? run(tx) : db.$transaction(run);
}
