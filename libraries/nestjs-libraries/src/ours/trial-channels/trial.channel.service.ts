// OURS: only new self-service workspaces are restricted. Existing owners and
// review accounts retain upstream's catalogue and reconnect behaviour.
import { ForbiddenException, Injectable } from '@nestjs/common';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { TrialChannelRepository } from './trial.channel.repository';

const publicChannels = new Set(['facebook', 'instagram', 'tumblr', 'discord']);

@Injectable()
export class TrialChannelService {
  constructor(private workspaces: TrialChannelRepository, private providers: IntegrationManager) {}

  private allowed(identifier: string) {
    return (publicChannels.has(identifier) ||
      (identifier === 'x' && process.env.OURS_PUBLIC_TRIAL_X === 'true')) &&
      !this.providers.isHiddenProvider(identifier);
  }

  async available(orgId: string) {
    const restricted = await this.workspaces.fromPublicSignup(orgId);
    const catalogue = await this.providers.getAllIntegrations();
    if (!restricted) return catalogue;
    return { social: catalogue.social.filter(p => this.allowed(p.identifier)), article: [] };
  }

  // Check both ends of an upstream provider migration, including refreshes.
  async assertAllowed(orgId: string, identifier: string, target = identifier) {
    if (this.allowed(identifier) && this.allowed(target)) return;
    if (await this.workspaces.fromPublicSignup(orgId)) {
      // A stale add-channel dialog checks err before following the URL.
      throw new ForbiddenException({ err: true, message: 'This channel is unavailable for this workspace.' });
    }
  }
}
