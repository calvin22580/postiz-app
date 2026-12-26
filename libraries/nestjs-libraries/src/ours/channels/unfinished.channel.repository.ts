// OURS (2026-12-24): a channel whose login was done but no Page or account was
// ever chosen (unfinished.channel.service.ts). Always one business's rows.
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class UnfinishedChannelRepository {
  constructor(private _channels: PrismaRepository<'integration'>) {}

  find(organizationId: string, id: string) {
    return this._channels.model.integration.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { providerIdentifier: true, internalId: true, rootInternalId: true },
    });
  }

  // Everything is asked again in the one write, so a Page chosen since `find`
  // keeps its channel. The flag alone isn't enough: upstream also sets it on a
  // working channel whose login fails. That one has its Page's id, not the
  // login's, or, when it is old enough to have the same id twice, has posts
  // (a deleted post keeps its row, so it counts too).
  async remove(organizationId: string, id: string, login: { providerIdentifier: string; internalId: string }) {
    const { count } = await this._channels.model.integration.updateMany({
      where: {
        id, organizationId, deletedAt: null, inBetweenSteps: true, posts: { none: {} },
        // still the login's own id, as it was read: choosing a Page replaces it
        providerIdentifier: login.providerIdentifier, internalId: login.internalId, rootInternalId: login.internalId,
      },
      data: { deletedAt: new Date() },
    });
    return count === 1;
  }
}
