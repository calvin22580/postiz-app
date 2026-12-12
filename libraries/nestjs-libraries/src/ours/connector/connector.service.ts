// OURS (2026-12-12): the assistant connector lists partial previews,
// manages draft deletion and connections, and checks access to saves.
// Scheduling belongs to the signed-in calendar editor.
import { HttpException, Injectable } from '@nestjs/common';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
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
    private _businessProfileService: BusinessProfileService,
    private _brandMemoryService: BrandMemoryService
  ) {}

  private assertOn() {
    if (!connectorOn()) {
      throw new HttpException(CONNECTOR_OFF, 404);
    }
  }

  // Whether it is on, without reading anything (the menu and the consent screen).
  status() {
    return connectorOn()
      ? { on: true, profileShared: connectorProfileOn(), issuer: issuerIfSet() }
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

  // Both the signed-in screen and the assistant use this draft-only delete.
  async deleteWaiting(orgId: string, group: string) {
    this.assertOn();
    const post = await this._connectorRepository.deleteDraft(orgId, group);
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

  // For the profile tool: the facts the business has checked, and the style
  // notes brand memory has learnt (empty while memory is off).
  async businessFacts(orgId: string) {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    // a profile made by the labelled demo reader holds sample text, not facts
    const facts =
      profile?.fields && !profile.demo ? presentFacts(profile.fields as any) : {};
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
