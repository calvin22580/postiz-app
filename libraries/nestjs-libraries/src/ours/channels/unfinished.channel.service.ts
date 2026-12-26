// OURS (2026-12-24): signing in to Facebook, say, saves a channel before a Page
// is chosen, and it uses one of the plan's places. Anyone in the business may
// remove one that was never finished, to sign in again. Deleting any other
// channel stays with the owner and admins (TeamRolesGuard).
import { Injectable } from '@nestjs/common';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { ErasureService } from '@gitroom/nestjs-libraries/ours/erasure/erasure.service';
import { UnfinishedChannelRepository } from './unfinished.channel.repository';

@Injectable()
export class UnfinishedChannelService {
  constructor(
    private _repository: UnfinishedChannelRepository,
    private _integrationManager: IntegrationManager,
    private _erasureService: ErasureService
  ) {}

  // False, and nothing changes, for a channel that isn't plainly unfinished.
  // That includes a Google or LinkedIn login whose token was renewed before a
  // Page was chosen: upstream clears its flag then, so the owner or an admin
  // has to delete it. Facebook and Instagram logins aren't renewed.
  async remove(orgId: string, id: string) {
    const channel = await this._repository.find(orgId, id);
    if (!channel || channel.internalId !== channel.rootInternalId) return { removed: false };
    const provider = this._integrationManager.getSocialIntegration(channel.providerIdentifier);
    if (!provider?.pageRequiredToPost || provider.isPageId?.(channel.internalId)) return { removed: false };
    const removed = await this._repository.remove(orgId, id, channel);
    // its login is erased straight away, as after upstream's own delete
    if (removed) this._erasureService.sweep(orgId);
    return { removed };
  }
}
