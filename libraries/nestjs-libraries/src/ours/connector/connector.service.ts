// OURS: the AI assistant connector (MCP), see connector.config.ts.
// - The "Use Kanosena in Claude and ChatGPT" screen: the address, the install link, the
//   apps connected, and the posts an assistant saved that wait for approval
//   (approve, or delete).
// - What the connector's own tools need: the plan check before saving, and
//   the business facts the assistant may read.
// Approving schedules the saved draft through upstream's PostsService as a
// signed-in action (WEB), the same way the calendar's "Add to calendar" does.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { CreationMethod } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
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

dayjs.extend(utc);

// An approved post needs a moment before its time to be scheduled safely
// (the same lead the weekly posts screen uses).
export const MIN_LEAD_MS = 2 * 60 * 1000;
const PREVIEW_CHARS = 280;

export const CONNECTOR_OFF = 'This feature is not switched on.';
export const NOT_WAITING =
  'This post is no longer waiting for approval. It may have been approved, changed or deleted already.';
export const TIME_PASSED =
  'The time suggested for this post has passed. Open it in the calendar to choose a new time.';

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
  private _logger = new Logger(ConnectorService.name);

  constructor(
    private _connectorRepository: ConnectorRepository,
    private _postsService: PostsService,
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

  // A draft the assistant saved, still waiting: the main post of its group
  // is an MCP draft and nothing in the group was scheduled.
  private async waitingGroup(orgId: string, group: string) {
    const main = await this._connectorRepository.mainPost(orgId, group);
    if (
      !main ||
      main.state !== 'DRAFT' ||
      main.creationMethod !== CreationMethod.MCP ||
      (await this._connectorRepository.countNotDraftInGroup(orgId, group))
    ) {
      throw new HttpException(NOT_WAITING, 409);
    }
    return main;
  }

  // The owner approves: the draft is scheduled at the time it was saved with.
  async approve(orgId: string, group: string, now: Date = new Date()) {
    this.assertOn();
    await this._planService.assertActive(orgId, now);
    const main = await this.waitingGroup(orgId, group);
    if (main.publishDate.getTime() < now.getTime() + MIN_LEAD_MS) {
      throw new HttpException(TIME_PASSED, 400);
    }

    const editor = await this._postsService.getPostsByGroup(orgId, group);
    const body = await this._postsService.mapTypeToPost(
      {
        type: 'schedule',
        shortLink: false,
        date: dayjs.utc(main.publishDate).format('YYYY-MM-DDTHH:mm:ss'),
        tags: [],
        posts: [
          {
            integration: { id: editor.integration },
            group,
            settings: editor.settings,
            value: editor.posts.map((p: any) => ({
              id: p.id,
              content: p.content,
              delay: p.delay || 0,
              image: (p.image || []).map((m: any) => ({
                id: m.id,
                path: m.path,
                ...(m.alt ? { alt: m.alt } : {}),
                ...(m.thumbnail ? { thumbnail: m.thumbnail } : {}),
                ...(m.thumbnailTimestamp !== undefined
                  ? { thumbnailTimestamp: m.thumbnailTimestamp }
                  : {}),
              })),
            })),
          },
        ],
      } as unknown as CreatePostDto,
      orgId
    );

    const [validation] = await this._postsService.validatePosts(orgId, body.posts);
    const problem = !validation
      ? 'This post can’t be checked.'
      : validation.emptyContent
      ? 'This post is empty.'
      : !validation.valid
      ? validation.settingsError || 'Some of this post’s settings need fixing.'
      : validation.errors !== true
      ? String(validation.errors)
      : validation.tooLong
      ? `This post is longer than ${validation.name} allows (${validation.maximumCharacters} characters).`
      : '';
    if (problem) {
      throw new HttpException(`${problem} Open it in the calendar to fix it, then schedule it there.`, 400);
    }

    try {
      const [created] = await this._postsService.createPost(orgId, body, CreationMethod.WEB);
      return { postId: created?.postId || main.id };
    } catch (e) {
      this._logger.error(
        `Approving assistant post failed for org=${orgId} group=${group}: ${(e as Error)?.message}`
      );
      throw new HttpException('We couldn’t schedule this post. Please try again.', 400);
    }
  }

  // Delete a post the assistant saved that is still waiting. Used by the
  // screen and by the connector's delete tool.
  async deleteWaiting(orgId: string, group: string) {
    this.assertOn();
    const main = await this.waitingGroup(orgId, group);
    await this._postsService.deletePost(orgId, group);
    return { postId: main.id };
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
