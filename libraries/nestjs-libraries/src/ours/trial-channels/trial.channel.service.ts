// OURS: only new self-service workspaces are restricted. Existing owners and
// review accounts retain upstream's catalogue and reconnect behaviour.
import { ForbiddenException, Injectable } from '@nestjs/common';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { RESTRICTED_NOTE, restrictedProviders } from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import { TrialChannelRepository } from './trial.channel.repository';

// The rest wait for a platform's review or a first checked post
// (ours/docs/platform-review/more-platforms.md). New owners see them in this
// order: most start with Facebook.
const publicChannels = new Set([
  'facebook', 'instagram', 'threads', 'x', 'tumblr', 'discord', 'bluesky', 'wordpress', 'listmonk', 'telegram',
]);

@Injectable()
export class TrialChannelService {
  constructor(private workspaces: TrialChannelRepository, private providers: IntegrationManager) {}

  private allowed(identifier: string) {
    return publicChannels.has(identifier) && !this.providers.isHiddenProvider(identifier);
  }

  async available(orgId: string) {
    const restricted = await this.workspaces.fromPublicSignup(orgId);
    const catalogue = await this.providers.getAllIntegrations();
    if (!restricted) return catalogue;
    const place = (p: { identifier: string }) => [...publicChannels].indexOf(p.identifier);
    return { social: catalogue.social.filter(p => this.allowed(p.identifier)).sort((a, b) => place(a) - place(b)), article: [] };
  }

  // OURS (2026-12-21): what Add Channel, onboarding and the phone list offer.
  // A platform still limited by its review (OURS_RESTRICTED_PROVIDERS) says so
  // on the tile, with the same explanation the assistant connector gives. The
  // connector reads available() as it is.
  async offered(orgId: string) {
    const restricted = restrictedProviders();
    const catalogue = await this.available(orgId);
    return {
      ...catalogue,
      social: catalogue.social.map(p => restricted.includes(p.identifier) ? {
        ...p,
        name: `${p.name} (limited until review)`,
        toolTip: [RESTRICTED_NOTE, p.toolTip].filter(Boolean).join(' '),
      } : p),
    };
  }

  // Check both ends of an upstream provider migration, including refreshes.
  async assertAllowed(orgId: string, identifier: string, target = identifier) {
    if (this.allowed(identifier) && this.allowed(target)) return;
    if (await this.workspaces.fromPublicSignup(orgId)) {
      throw new ForbiddenException({
        err: true, channelUnavailable: true, message: 'This channel is unavailable for this workspace.',
      });
    }
  }
}
