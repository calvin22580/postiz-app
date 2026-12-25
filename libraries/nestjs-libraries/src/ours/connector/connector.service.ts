// OURS (2026-12-21): match unclosed blocks, stop looped replies at the first repeat.
// OURS (2026-12-20): name the business, explain each channel's availability,
// return an existing copy instead of saving a retry twice, and complete previews.
// OURS (2026-12-12): the assistant connector lists partial previews,
// manages draft deletion and connections, and checks access to saves.
// Scheduling belongs to the signed-in calendar editor, and to the few
// connections approved for it (connector.schedule.service.ts).
import { reviewHandle } from './connector.review';
import { canSchedule } from './connector.grant';
import { ConflictException, HttpException, Injectable } from '@nestjs/common';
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
import { TrialChannelService } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.service';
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
  RESTRICTED_NOTE,
  restrictedProviders,
  schedulingAllowed,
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

// A stored post's attachments, as the assistant supplies them.
export const mediaOf = (image: string | null) => {
  try {
    const list = JSON.parse(image || '[]') as { path?: unknown; alt?: unknown }[];
    return (Array.isArray(list) ? list : [])
      .filter((m) => typeof m?.path === 'string' && m.path)
      .map((m) => ({ path: m.path as string, ...(typeof m.alt === 'string' && m.alt ? { alt: m.alt } : {}) }));
  } catch {
    return [];
  }
};

const firstImage = (image: string | null) => mediaOf(image)[0]?.path || null;

// The words of a post without markup, links (which shortening or a
// platform's rules can change at save time) and spacing. Every tag goes,
// with a space around each block, closed or not, so the same words match
// whether they were sent as plain text or as editor paragraphs.
const plainWords = (html: string) =>
  stripHtmlValidation('none', (html || '').replace(/<\/?(?:p|li|ul|ol|h[1-6]|div|br)\b[^<>]*>/gi, ' $& '))
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

// Settings as stored, in a fixed key order and without the platform marker
// the writer adds.
const sameSettings = (stored: string | null, given: Record<string, unknown>) => {
  const sorted = (value: unknown) => JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v);
  try {
    const { __type, ...rest } = JSON.parse(stored || '{}');
    return sorted(rest) === sorted(given);
  } catch {
    return false;
  }
};

// How a connected channel stands, in words an assistant can pass on.
// needsPage: upstream's needsPageSelection, which also catches a channel
// whose token refresh cleared inBetweenSteps before a page was chosen.
export type ChannelStatus = 'ready' | 'disabled' | 'reconnect_needed' | 'setup_incomplete';
export const channelStatus = (
  row: { disabled?: boolean | null; refreshNeeded?: boolean | null; inBetweenSteps?: boolean | null },
  needsPage = false
): ChannelStatus =>
  row.disabled ? 'disabled' : row.refreshNeeded ? 'reconnect_needed'
    : row.inBetweenSteps || needsPage ? 'setup_incomplete' : 'ready';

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
    // as upstream's integrationList names it: a rename wins
    name: post.integration.customName || post.integration.name,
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
    private _trialChannels: TrialChannelService
  ) {}

  private assertOn() {
    if (!connectorOn()) {
      throw new HttpException(CONNECTOR_OFF, 404);
    }
  }

  // OURS (2026-12-15): share the same registered tools with the signed-in page.
  consentRevision(clientId: string, userId: string, orgId: string) {
    return this._oauthService.connectorRevision(clientId, userId, orgId);
  }

  consentCatalogue() {
    return this._oauthService.connectorCatalogue?.();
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
    // OURS (2026-12-15): use the mounted catalogue for this read only.
    const catalogue = this.consentCatalogue();
    const [connections, waiting, waitingTotal] = await Promise.all([
      this._connectorRepository.connections(orgId, userId, catalogue),
      this._connectorRepository.waitingPosts(orgId),
      this._connectorRepository.countWaiting(orgId),
    ]);
    return {
      on: true as const,
      url: connectorUrl(),
      installLink: claudeInstallLink(),
      profileShared: connectorProfileOn(),
      ...(schedulingAllowed(orgId) ? { scheduling: true } : {}),
      connections: connections.map((c) => ({
        id: c.id,
        name: c.name,
        connectedAt: c.createdAt.toISOString(),
        // OURS (2026-12-23): scheduling is an extra on top of the saving choice.
        choice: c.choice?.replace('-schedule', '') ?? null,
        ...(c.choice && canSchedule(c.choice) ? { schedule: true } : {}),
        destinationLookups: !!c.choice && c.choice !== 'read' && !!catalogue?.[c.choice]?.some(
          name => name === 'listDiscordChannels' || name === 'listPinterestBoards'
        ),
      })),
      waiting: waiting.map(presentWaiting),
      waitingTotal,
    };
  }

  // OURS (2026-12-15): verify a calendar marker using only the same
  // scoped projection. The ordinary group loader can repair stored media.
  async calendarDraft(orgId: string, matches: (post: ReturnType<typeof presentWaiting>) => boolean) {
    this.assertOn();
    const rows = (await this._connectorRepository.waitingPosts(orgId))
      .filter(row => matches(presentWaiting(row)));
    if (rows.length !== 1) throw new ConflictException('Check the latest drafts in the calendar.');
    const [row] = rows;
    return {
      id: row.id, group: row.group, channelId: row.integration.id,
      publishDate: row.publishDate.toISOString(), content: row.content,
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

  // OURS (2026-12-20): what the assistant needs to explain channels: the
  // state of each connected one and every platform Add channel offers this
  // business, marking those it already has a channel on. Others are not offered.
  async channelAvailability(orgId: string) {
    const restricted = restrictedProviders();
    const restriction = (platform: string) => restricted.includes(platform) ? { restriction: RESTRICTED_NOTE } : {};
    const [connected, catalogue] = await Promise.all([
      this._integrations.getIntegrationsList(orgId),
      this._trialChannels.available(orgId),
    ]);
    const taken = new Set(connected.map((c) => c.providerIdentifier));
    return {
      channels: Object.fromEntries(connected.map((c) => [
        c.id, {
          status: channelStatus(c, this._integrations.needsPageSelection(
            c, this._providers.getSocialIntegration(c.providerIdentifier))),
          ...restriction(c.providerIdentifier),
        },
      ])) as Record<string, { status: ChannelStatus; restriction?: string }>,
      availableToConnect: catalogue.social.map((p) => ({
        // some provider names carry a line break for the calendar's layout
        platform: p.identifier, name: p.name.replace(/\s+/g, ' '), alreadyConnected: taken.has(p.identifier), ...restriction(p.identifier),
      })),
    };
  }

  // OURS (2026-12-22): the business's channels by ID, checked before a save.
  async channelPlatforms(orgId: string) {
    return new Map((await this._integrations.getIntegrationsList(orgId)).map((c) => [c.id, c.providerIdentifier]));
  }

  // OURS (2026-12-22): the settings an assistant supplied that this platform
  // doesn't have.
  unknownSettings(platform: string, keys: string[]) {
    const settings: any = this.channelRules(platform, false)?.settings;
    const known = typeof settings === 'object' ? settings.properties : {};
    return known ? keys.filter((key) => !(key in known)) : [];
  }

  // OURS (2026-12-20): whether saving would work right now, without saving.
  // Only plan messages are meant for the owner; anything else stays generic.
  async savingAllowed(orgId: string) {
    try {
      await this.assertCanSave(orgId);
      return { allowed: true as const };
    } catch (e) {
      return {
        allowed: false as const,
        reason: e instanceof HttpException ? e.message : 'Saving could not be checked just now. Try again shortly.',
      };
    }
  }

  // OURS (2026-12-20): a retried save finds the post it already made: the
  // same channel and time, words, attachments and settings.
  async savedCopy(orgId: string, draft: {
    integrationId: string; date: Date; content: string; attachments: string[]; settings: Record<string, unknown>;
  }) {
    const words = plainWords(draft.content);
    const paths = JSON.stringify(draft.attachments);
    const rows = await this._connectorRepository.sameSlot(orgId, draft.integrationId, draft.date);
    return rows.find((row) =>
      plainWords(row.content) === words &&
      JSON.stringify(mediaOf(row.image).map((m) => m.path)) === paths &&
      sameSettings(row.settings, draft.settings)
    ) ?? null;
  }

  // OURS (2026-12-20): the attachments and replies of listed calendar posts.
  async postDetails(orgId: string, groups: string[]) {
    const rows = groups.length ? await this._connectorRepository.groupParts(orgId, groups) : [];
    const details: Record<string, { attachments: ReturnType<typeof mediaOf>; replies: { content: string; attachments: ReturnType<typeof mediaOf> }[] }> = {};
    for (const root of rows.filter((r) => !r.parentPostId)) {
      const replies = [];
      // Follow the chain the editor saved, one reply under the other. A
      // damaged chain that loops stops at the first part already listed.
      const seen = new Set([root.id]);
      let next = rows.find((r) => r.parentPostId === root.id);
      while (next && !seen.has(next.id)) {
        seen.add(next.id);
        replies.push({ content: next.content, attachments: mediaOf(next.image) });
        const parent: string = next.id;
        next = rows.find((r) => r.parentPostId === parent);
      }
      details[root.id] = { attachments: mediaOf(root.image), replies };
    }
    return details;
  }

  // OURS (2026-12-14): use only local rules and DTO metadata. Upstream's
  // integrationSchema also enumerates every callable provider method.
  channelRules(platform: string, isPremium: boolean) {
    const integration = socialIntegrationList.find(item => item.identifier === platform);
    if (!integration) return null;
    const schema = integration.dto && getValidationSchemas()[integration.dto.name];
    return {
      rules: this._providers.getAllRulesDescription()[platform] || 'No extra rules for this platform.',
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
