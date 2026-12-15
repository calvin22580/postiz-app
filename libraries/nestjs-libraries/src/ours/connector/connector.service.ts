// OURS (2026-12-12): the assistant connector lists partial previews,
// manages draft deletion and connections, and checks access to saves.
// Scheduling belongs to the signed-in calendar editor.
import { reviewHandle } from './connector.review';
import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BusinessProfileRepository } from '@gitroom/nestjs-libraries/ours/profile/business.profile.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { getValidationSchemas } from '@gitroom/nestjs-libraries/chat/validation.schemas.helper';
import { IntegrationManager, socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import type { DiscordProvider } from '@gitroom/nestjs-libraries/integrations/social/discord.provider';
import type { PinterestProvider } from '@gitroom/nestjs-libraries/integrations/social/pinterest.provider';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import {
  PROFILE_FIELDS,
  ProfileField,
} from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  ConnectorRepository,
  WaitingPost,
} from '@gitroom/nestjs-libraries/ours/connector/connector.repository';
import {
  claudeInstallLink,
  connectorOn,
  connectorProfileOn,
  connectorUrl,
  issuerIfSet,
} from '@gitroom/nestjs-libraries/ours/connector/connector.config';

const PREVIEW_CHARS = 280;

export const CONNECTOR_OFF = 'This feature is not switched on.';
export const NOT_WAITING =
  'This draft is no longer available to delete. Check the calendar for changes.';

export const previewText = (html: string) => {
  const text = stripHtmlValidation('normal', html || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS - 1).trimEnd()}…` : text;
};

const firstImage = (image: string | null) => {
  try {
    const list = JSON.parse(image || '[]') as { path?: string }[];
    return list.find((m) => m?.path)?.path || null;
  } catch {
    return null;
  }
};

export const presentWaiting = (post: WaitingPost) => ({
  id: post.id,
  handle: reviewHandle(post.id),
  updatedAt: post.updatedAt.toISOString(),
  group: post.group,
  text: previewText(post.content),
  image: firstImage(post.image),
  publishDate: post.publishDate.toISOString(),
  createdAt: post.createdAt.toISOString(),
  channel: {
    id: post.integration.id,
    name: post.integration.name,
    picture: post.integration.picture,
    identifier: post.integration.providerIdentifier,
    disabled: post.integration.disabled,
  },
});

// The profile as the assistant reads it: each field's values, with the page
// a website fact came from. Fields with nothing found are left out.
export const presentFacts = (fields: Record<string, ProfileField | undefined>) =>
  PROFILE_FIELDS.reduce((all, def) => {
    const claims = fields[def.key]?.claims || [];
    if (claims.length) {
      all[def.key] = claims.map((c) => ({
        value: c.value,
        source: c.origin === 'owner' ? 'entered by the owner' : c.sources?.[0]?.url || 'website',
      }));
    }
    return all;
  }, {} as Record<string, { value: string; source: string }[]>);

@Injectable()
export class ConnectorService {
  constructor(
    private _connectorRepository: ConnectorRepository,
    private _oauthService: OAuthService,
    private _planService: PlanService,
    private _profiles: BusinessProfileRepository,
    private _brandMemoryService: BrandMemoryService,
    private _integrations: IntegrationService,
    private _providers: IntegrationManager,
    private _posts: PostsService
  ) {}

  private assertOn() {
    if (!connectorOn()) {
      throw new HttpException(CONNECTOR_OFF, 404);
    }
  }

  // Whether it is on, without reading anything (the menu and the consent screen).
  status() {
    return connectorOn()
      ? {
          on: true, profileShared: connectorProfileOn(), issuer: issuerIfSet(),
          lookups: { discord: this.supportsLookup('discord'), pinterest: this.supportsLookup('pinterest') },
        }
      : { on: false, profileShared: false };
  }

  async overview(orgId: string, userId: string) {
    if (!connectorOn()) {
      return { on: false as const };
    }
    const [connections, waiting, waitingTotal] = await Promise.all([
      this._connectorRepository.connections(orgId, userId),
      this._connectorRepository.waitingPosts(orgId),
      this._connectorRepository.countWaiting(orgId),
    ]);
    return {
      on: true as const,
      url: connectorUrl(),
      installLink: claudeInstallLink(),
      profileShared: connectorProfileOn(),
      connections: connections.map((c) => ({
        id: c.id,
        name: c.oauthApp?.name || 'AI assistant',
        connectedAt: c.createdAt.toISOString(),
      })),
      waiting: waiting.map(presentWaiting),
      waitingTotal,
    };
  }

  // OURS (2026-12-15): only an independent, listed assistant draft.
  // Derive the group from the waiting list, never from the request.
  async editor(orgId: string, handle: string, updatedAt: string) {
    this.assertOn();
    const unavailable = new ConflictException('Check the latest draft in the calendar.');
    if (!orgId || !handle || !updatedAt) throw unavailable;
    const matches = (await this._connectorRepository.waitingPosts(orgId))
      .filter(p => reviewHandle(p.id) === handle);
    const draft = matches[0];
    if (matches.length !== 1 || !draft.group || draft.updatedAt.toISOString() !== updatedAt ||
        draft.integration.disabled !== false) throw unavailable;

    const channel = (await this._integrations.getIntegrationsList(orgId))
      .find(p => p.id === draft.integration.id);
    if (!channel || channel.disabled !== false || channel.refreshNeeded || channel.inBetweenSteps ||
        channel.providerIdentifier !== draft.integration.providerIdentifier ||
        this._providers.isHiddenProvider(channel.providerIdentifier)) throw unavailable;
    const provider = this._providers.getSocialIntegration(channel.providerIdentifier);
    if (!provider || this._integrations.needsPageSelection(channel, provider)) throw unavailable;

    // Use the calendar's own settings, media and tags. Never import a
    // different root, another channel or a partially resolved thread.
    const data = await this._posts.getPostsByGroup(orgId, draft.group);
    const root = data.posts[0];
    if (data.siblings.length || data.group !== draft.group || data.integration !== channel.id ||
        root?.id !== draft.id || root.parentPostId !== null || root.creationMethod !== 'MCP' ||
        root.updatedAt.toISOString() !== updatedAt || root.publishDate.getTime() !== draft.publishDate.getTime() ||
        data.posts.some((p, index) => p.organizationId !== orgId || p.group !== draft.group ||
          p.integrationId !== channel.id || p.deletedAt !== null || p.state !== 'DRAFT' ||
          (index > 0 && p.parentPostId !== data.posts[index - 1].id))) throw unavailable;

    // Only the selected channel, with the fields the existing editor uses.
    return {
      data,
      channel: {
        id: channel.id, name: channel.customName || channel.name, originalName: channel.name,
        identifier: channel.providerIdentifier, internalId: channel.internalId,
        editor: provider.editor, stripLinks: !!provider.stripLinks?.(),
        picture: channel.picture || '/no-picture.jpg', display: channel.profile,
        type: channel.type, time: JSON.parse(channel.postingTimes),
        disabled: false, refreshNeeded: false, inBetweenSteps: false,
        additionalSettings: channel.additionalSettings || '[]',
        changeProfilePicture: !!provider.changeProfilePicture, changeNickName: !!provider.changeNickname,
      },
    };
  }

  // Both the signed-in screen and the assistant use this draft-only delete.
  async deleteWaiting(orgId: string, group: string, expected?: { id: string; updatedAt: string }) {
    this.assertOn();
    const post = await this._connectorRepository.deleteDraft(orgId, group, expected);
    if (!post) {
      throw new HttpException(NOT_WAITING, 409);
    }
    return { postId: post.id };
  }

  // Disconnect an app this person connected to this organisation.
  async disconnect(orgId: string, userId: string, id: string) {
    this.assertOn();
    if (!(await this._connectorRepository.connection(orgId, userId, id))) {
      throw new HttpException('Connection not found', 404);
    }
    return this._oauthService.revokeApp(userId, id);
  }

  // For the save tool: the plan or trial must still be running.
  assertCanSave(orgId: string) {
    return this._planService.assertActive(orgId);
  }

  // OURS (2026-12-14): use only local rules and DTO metadata. Upstream's
  // integrationSchema also enumerates every callable provider method.
  channelRules(platform: string, isPremium: boolean) {
    const integration = socialIntegrationList.find(item => item.identifier === platform);
    if (!integration) return null;
    const schema = integration.dto && getValidationSchemas()[integration.dto.name];
    return {
      rules: this._providers.getAllRulesDescription()[platform] || '',
      maxLength: integration.maxLength(isPremium),
      settings: schema || 'No additional settings required',
    };
  }

  // OURS (2026-12-14): only the two destination IDs required by draft
  // settings. Call the fixed reads directly. The general executor can also
  // refresh credentials, disconnect a channel and notify the business.
  supportsLookup(platform: 'discord' | 'pinterest') {
    return !this._providers.isHiddenProvider(platform);
  }

  private async destination(orgId: string, id: string, platform: 'discord' | 'pinterest') {
    if (!orgId || !id || !this.supportsLookup(platform)) return null;
    const channel = await this._integrations.getIntegrationById(orgId, id);
    if (!channel || channel.providerIdentifier !== platform || channel.deletedAt ||
        channel.disabled || channel.refreshNeeded || channel.inBetweenSteps) return null;
    return channel;
  }

  async discordChannels(orgId: string, id: string) {
    const channel = await this.destination(orgId, id, 'discord');
    if (!channel?.internalId) return null;
    const discord = this._providers.getSocialIntegration('discord') as DiscordProvider;
    // The Discord provider uses the bot and the stored server ID.
    return discord.channels('', {}, channel.internalId);
  }

  async pinterestBoards(orgId: string, id: string) {
    const channel = await this.destination(orgId, id, 'pinterest');
    if (!channel?.token) return null;
    const pinterest = this._providers.getSocialIntegration('pinterest') as PinterestProvider;
    return pinterest.boards(channel.token);
  }

  // For the profile tool: the facts the business has checked, and the style
  // notes brand memory has learnt (empty while memory is off).
  async businessFacts(orgId: string) {
    // Read the stored facts without the screen's stale-build cleanup, which
    // can mark a build failed and release an allowance.
    const profile = await this._profiles.getProfile(orgId);
    // a profile made by the labelled demo reader holds sample text, not facts
    const facts =
      profile?.fields && profile.extractor !== 'demo' ? presentFacts(profile.fields as any) : {};
    const styleNotes = await this._brandMemoryService.brief(orgId);
    return {
      facts,
      styleNotes: styleNotes || null,
      ...(Object.keys(facts).length
        ? {}
        : {
            note: 'The business profile is empty. The owner can build it from their website on the Business profile screen.',
          }),
    };
  }
}
