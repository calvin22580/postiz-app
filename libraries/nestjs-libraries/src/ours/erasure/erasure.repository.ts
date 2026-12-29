// OURS: erasing the data of deleted organisations and disconnected channels.
// Upstream "deletes" both by setting deletedAt (and, for a deleted account,
// hashing the user and channel identifiers), which leaves post text, media,
// our business profiles and captions, and disconnected channels' tokens in
// the database. The privacy policy promises removal, so this finishes the job.
//
// Rows that other rows point at are scrubbed, not deleted, so no upstream
// foreign key can block the erasure. Every write is scoped to one
// organisation; only the "which ones still need erasing" and "which files
// still need removing" lookups and the check that no other organisation uses a
// file look across organisations, because they run as a system sweep.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { SIGNUP_SOURCE_PERIOD } from '@gitroom/helpers/ours/signup.source';

export type ErasureKind = 'organisation' | 'channel';

// The last part of a stored file's address, which is what storage deletes by.
export const storedFileName = (path: string) => path.split('/').pop() || '';

// Storage deletes by the last part of the address, so only an address
// exactly as our storage hands it out is removed: for the cloud bucket, the
// bucket then one file name; for local storage, the app's /uploads/ folder
// then plain folder and file names (no "." or ".." parts, nothing empty).
const SAFE_PART = /^[A-Za-z0-9._-]+$/;
const safeParts = (rest: string) =>
  rest.split('/').every((part) => SAFE_PART.test(part) && part !== '.' && part !== '..');
export const isOurStoredFile = (path: string) => {
  // far longer than any we hand out, and too long for the list of files to remove
  if (path.length > 1000) return false;
  if (process.env.STORAGE_PROVIDER !== 'cloudflare') {
    const site = process.env.FRONTEND_URL || '';
    const local = site && path.startsWith(site + '/uploads/') ? path.slice(site.length) : path;
    return local.startsWith('/uploads/') && safeParts(local.slice('/uploads/'.length));
  }
  // The prefix exactly as upstream's CloudflareStorage builds it.
  const bucket = process.env.CLOUDFLARE_BUCKET_URL || '';
  const name = path.slice(bucket.length + 1);
  return !!bucket && path.startsWith(bucket + '/') && !name.includes('/') && safeParts(name);
};

// An account is closing (PlanRepository.closeAccount): upstream then clears its
// channels' pictures, and nothing else says where those files are. The sweep
// removes them, or leaves them if the closure stops after this and the channels
// still show them.
export async function listChannelPictures(
  tx: Pick<Prisma.TransactionClient, 'integration' | 'oursFileRemoval'>,
  orgIds: string[]
) {
  const channels = await tx.integration.findMany({
    where: { organizationId: { in: orgIds }, picture: { not: null } },
    select: { organizationId: true, picture: true },
  });
  await tx.oursFileRemoval.createMany({
    data: channels
      .filter(({ picture }) => isOurStoredFile(picture!))
      .map(({ organizationId, picture }) => ({ organizationId, path: picture! })),
    skipDuplicates: true,
  });
}

// Same hashing upstream uses when it deletes an account
// (IntegrationRepository.deleteIntegrationsForAccount).
const hash = (value: string) => createHash('md5').update(value).digest('hex');
const isHash = (value: string) => /^[0-9a-f]{32}$/.test(value);

// An erased channel's platform account id is replaced with this prefix and a
// random id. Before 11/12/2026 the erasure kept the account id and name, so a
// disconnected channel without the prefix still needs erasing.
const ERASED_CHANNEL_PREFIX = 'erased_';
export const isErasedChannel = (internalId: string) =>
  internalId.startsWith(ERASED_CHANNEL_PREFIX);
const DISCONNECTED_CHANNEL_NAME = 'Disconnected channel';

const DISCONNECTED_CHANNEL_SELECT = {
  internalId: true,
  rootInternalId: true,
  token: true,
  profile: true,
  customInstanceDetails: true,
  picture: true,
} satisfies Prisma.IntegrationSelect;

export type DisconnectedChannel = Prisma.IntegrationGetPayload<{
  select: typeof DISCONNECTED_CHANNEL_SELECT;
}>;

const PAGE = 200;

@Injectable()
export class ErasureRepository {
  constructor(
    private _erasure: PrismaRepository<'oursErasure' | 'oursFileRemoval'>,
    private _upstream: PrismaRepository<
      | 'organization'
      | 'integration'
      | 'post'
      | 'comments'
      | 'errors'
      | 'notifications'
      | 'signatures'
      | 'sets'
      | 'webhooks'
      | 'integrationsWebhooks'
      | 'autoPost'
      | 'thirdParty'
      | 'plugs'
      | 'oAuthAuthorization'
      | 'gitHub'
      | 'media'
      | 'tags'
      | 'customer'
      | 'clipping'
      | 'clippingClip'
      | 'oAuthApp'
    >,
    private _ours: PrismaRepository<
      | 'oursBusinessProfile'
      | 'oursBrandKit'
      | 'oursCalendarSave'
      | 'oursPostSend'
      | 'oursCaptionDraft'
      | 'oursCaptionWeek'
      | 'oursSeasonalSettings'
      | 'oursPostPerformance'
      | 'oursBrandSignal'
      | 'oursBrandMemory'
      | 'oursBrandMemoryRun'
      | 'oursBlogPost'
      | 'oursTrackedSearch'
      | 'oursFirstWeek'
      | 'oursFirstWeekAnswer'
      | 'oursPhoto'
      | 'oursPhotoBatch'
      | 'oursTeamInvite'
      | 'oursAutumnCustomer'
      | 'oursUsageCounter'
    >
  ) {}

  // Deleted organisations, a page at a time, oldest deletion first.
  deletedOrganisations(skip: number) {
    return this._upstream.model.organization.findMany({
      where: { deletedAt: { not: null } },
      orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }],
      skip,
      take: PAGE,
      select: { id: true },
    });
  }

  // Disconnected (deleted) channels, of one organisation or of all.
  deletedChannels(skip: number, orgId?: string) {
    return this._upstream.model.integration.findMany({
      where: {
        deletedAt: { not: null },
        ...(orgId ? { organizationId: orgId } : {}),
      },
      orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }],
      skip,
      take: PAGE,
      select: {
        id: true,
        organizationId: true,
        internalId: true,
        deletedAt: true,
      },
    });
  }

  // When each target was last erased. A channel can be connected again (the
  // same row comes back) and disconnected again, so the caller compares this
  // with the row's deletedAt.
  async lastErased(kind: ErasureKind, targetIds: string[]) {
    const rows = await this._erasure.model.oursErasure.findMany({
      where: { kind, targetId: { in: targetIds } },
      select: { targetId: true, erasedAt: true },
    });
    return new Map(rows.map((row) => [row.targetId, row.erasedAt]));
  }

  recordErasure(kind: ErasureKind, orgId: string, targetId: string) {
    return this._erasure.model.oursErasure.upsert({
      where: { kind_targetId: { kind, targetId } },
      create: { kind, organizationId: orgId, targetId },
      update: { erasedAt: new Date() },
      select: { id: true },
    });
  }

  // A stored file that couldn't be removed just now, or that something else
  // still uses, for a later sweep.
  fileNotRemoved(orgId: string, path: string, inUse = false) {
    const triedAt = new Date();
    return this._erasure.model.oursFileRemoval.upsert({
      where: { path },
      create: { organizationId: orgId, path, triedAt, inUse },
      update: { triedAt, inUse },
      select: { id: true },
    });
  }

  // Those files not tried since then, a page at a time, least recent try first.
  filesToRemove(since: Date) {
    return this._erasure.model.oursFileRemoval.findMany({
      where: { triedAt: { lt: since } },
      orderBy: [{ triedAt: 'asc' }, { id: 'asc' }],
      take: PAGE,
      select: { id: true, organizationId: true, path: true },
    });
  }

  // How many couldn't be removed, and since when.
  filesLeft() {
    return this._erasure.model.oursFileRemoval.aggregate({
      where: { inUse: false },
      _count: true,
      _min: { createdAt: true },
    });
  }

  fileRemoved(orgId: string, id: string) {
    return this._erasure.model.oursFileRemoval.deleteMany({
      where: { id, organizationId: orgId },
    });
  }

  // Files to remove from storage before their rows are scrubbed: the media
  // library, the graphics attached to our captions and the owner's photos
  // with their touch-ups.
  async storedFiles(orgId: string) {
    const [media, drafts, clippings, clips, photos] = await Promise.all([
      this._upstream.model.media.findMany({
        where: { organizationId: orgId, path: { not: '' } },
        select: { path: true, thumbnail: true },
      }),
      this._ours.model.oursCaptionDraft.findMany({
        where: { organizationId: orgId, graphicPath: { not: null } },
        select: { graphicPath: true },
      }),
      this._upstream.model.clipping.findMany({
        where: { organizationId: orgId, thumbnail: { not: null } },
        select: { thumbnail: true },
      }),
      this._upstream.model.clippingClip.findMany({
        where: { clipping: { organizationId: orgId } },
        select: { path: true, thumbnail: true },
      }),
      this._ours.model.oursPhoto.findMany({
        where: { organizationId: orgId },
        select: { originalPath: true, editedPath: true },
      }),
    ]);
    // an approved graphic is also in the media library: list each file once
    const paths = [
      ...media.flatMap((item) => [item.path, item.thumbnail]),
      ...drafts.map((draft) => draft.graphicPath),
      ...clippings.map((clipping) => clipping.thumbnail),
      ...clips.flatMap((clip) => [clip.path, clip.thumbnail]),
      ...photos.flatMap((photo) => [photo.originalPath, photo.editedPath]),
    ].filter((path): path is string => !!path);
    return [...new Set(paths)];
  }

  // Which of these stored files another organisation still points at, so
  // erasing one organisation never removes a file someone else uses. Without
  // an organisation: those that anyone still points at. Storage deletes by file
  // name, so a file counts as used when a row has any address ending in the
  // same name (the bucket's older address included). A post can show a file
  // that isn't in its own media library, an article in its text, so posts and
  // saved sets are looked through too. Only the matching paths come back,
  // nothing else from those rows.
  async filesUsedElsewhere(orgId: string | undefined, paths: string[]) {
    // An address without a file name can't be checked, so it counts as used.
    const used = new Set<string>(paths.filter((path) => !storedFileName(path)));
    const names = [...new Set(paths.map(storedFileName).filter((name) => !!name))];
    const found = new Set<string>();
    for (let i = 0; i < names.length; i += 100) {
      const batch = names.slice(i, i + 100);
      const endings = (column: string) =>
        batch.map((name) => ({ [column]: { endsWith: '/' + name } }));
      const naming = (column: string) =>
        batch.map((name) => ({ [column]: { contains: '/' + name } }));
      const other = orgId ? { not: orgId } : undefined;
      const [media, drafts, clippings, clips, channels, photos, posts, sets] = await Promise.all([
        this._upstream.model.media.findMany({
          where: { organizationId: other, OR: [...endings('path'), ...endings('thumbnail')] },
          select: { path: true, thumbnail: true },
        }),
        this._ours.model.oursCaptionDraft.findMany({
          where: { organizationId: other, OR: endings('graphicPath') },
          select: { graphicPath: true },
        }),
        this._upstream.model.clipping.findMany({
          where: { organizationId: other, OR: endings('thumbnail') },
          select: { thumbnail: true },
        }),
        this._upstream.model.clippingClip.findMany({
          where: { clipping: { organizationId: other }, OR: [...endings('path'), ...endings('thumbnail')] },
          select: { path: true, thumbnail: true },
        }),
        this._upstream.model.integration.findMany({
          where: { organizationId: other, OR: endings('picture') },
          select: { picture: true },
        }),
        this._ours.model.oursPhoto.findMany({
          where: { organizationId: other, OR: [...endings('originalPath'), ...endings('editedPath')] },
          select: { originalPath: true, editedPath: true },
        }),
        this._upstream.model.post.findMany({
          where: {
            organizationId: other,
            deletedAt: null,
            OR: [...naming('image'), ...naming('settings'), ...naming('content')],
          },
          select: { image: true, settings: true, content: true },
        }),
        this._upstream.model.sets.findMany({
          where: { organizationId: other, OR: naming('content') },
          select: { content: true },
        }),
      ]);
      for (const path of [
        ...media.flatMap((item) => [item.path, item.thumbnail]),
        ...drafts.map((draft) => draft.graphicPath),
        ...clippings.map((clipping) => clipping.thumbnail),
        ...clips.flatMap((clip) => [clip.path, clip.thumbnail]),
        ...channels.map((channel) => channel.picture),
        ...photos.flatMap((photo) => [photo.originalPath, photo.editedPath]),
      ]) {
        if (path) found.add(storedFileName(path));
      }
      const texts = [
        ...posts.flatMap((post) => [post.image, post.settings, post.content]),
        ...sets.map((set) => set.content),
      ];
      for (const name of batch) {
        if (texts.some((text) => text?.includes('/' + name))) found.add(name);
      }
    }
    for (const path of paths) {
      if (found.has(storedFileName(path))) used.add(path);
    }
    return used;
  }

  // A disconnected channel, while it is still disconnected.
  disconnectedChannel(orgId: string, channelId: string) {
    return this._upstream.model.integration.findFirst({
      where: { id: channelId, organizationId: orgId, deletedAt: { not: null } },
      select: DISCONNECTED_CHANNEL_SELECT,
    });
  }

  // Copies of one login's channel can show the same stored picture, and a
  // Slack bot picture is chosen from the media library, so the file stays
  // while anything else in the organisation uses it.
  async pictureInUse(orgId: string, channelId: string, picture: string) {
    const [channel, media] = await Promise.all([
      this._upstream.model.integration.findFirst({
        where: { organizationId: orgId, picture, id: { not: channelId } },
        select: { id: true },
      }),
      this._upstream.model.media.findFirst({
        where: {
          organizationId: orgId,
          OR: [{ path: picture }, { thumbnail: picture }],
        },
        select: { id: true },
      }),
    ]);
    return !!channel || !!media;
  }

  // A disconnected channel: everything the platform told us about it is
  // platform data, so it goes. Tokens, handle and picture are hashed or
  // cleared, the name becomes "Disconnected channel", and the platform's
  // account id is replaced with a random one. Connecting the same account
  // again then makes a fresh channel with its current name and picture, as
  // upstream already does for pages (checkForDeletedOnceAndUpdate), instead of
  // reviving this row through its upsert, which would keep the placeholder
  // name. The login id is kept only as the md5 hash upstream keeps for deleted
  // accounts, which its free-trial check (checkPreviousConnections) matches;
  // one upstream already hashed is left as it is. The refresh token is
  // emptied, not hashed. The channel's posts (upstream deleted them with the
  // channel) lose their links on the platform, and our results for them go.
  async eraseChannel(
    orgId: string,
    channelId: string,
    channel: DisconnectedChannel
  ) {
    const posts = { organizationId: orgId, integrationId: channelId };
    const postIds = (
      await this._upstream.model.post.findMany({
        where: posts,
        select: { id: true },
      })
    ).map((post) => post.id);
    if (postIds.length) {
      await this._ours.model.oursPostPerformance.deleteMany({
        where: { organizationId: orgId, postId: { in: postIds } },
      });
      await this._ours.model.oursPostSend.deleteMany({
        where: { organizationId: orgId, postId: { in: postIds } },
      });
      await this._upstream.model.post.updateMany({
        where: posts,
        data: { releaseURL: null, releaseId: null },
      });
    }
    await this._upstream.model.integration.updateMany({
      where: { id: channelId, organizationId: orgId, deletedAt: { not: null } },
      data: {
        name: DISCONNECTED_CHANNEL_NAME,
        customName: null,
        internalId: `${ERASED_CHANNEL_PREFIX}${makeId(20)}`,
        rootInternalId:
          channel.rootInternalId && !isHash(channel.rootInternalId)
            ? hash(channel.rootInternalId)
            : channel.rootInternalId,
        token: hash(channel.token),
        refreshToken: '',
        profile: channel.profile ? hash(channel.profile) : null,
        customInstanceDetails: channel.customInstanceDetails
          ? hash(channel.customInstanceDetails)
          : null,
        picture: null,
        additionalSettings: '[]',
      },
    });
  }

  // A deleted organisation: everything the business wrote or uploaded, every
  // credential it stored, and all of our own rows about it. Kept: our AI cost
  // log, plan and usage counters except the sign-up source (billing records,
  // no customer content), files still to be removed from storage, and the empty
  // shells of upstream rows that others point at.
  async isDeletedOrganisation(orgId: string) {
    const deleted = await this._upstream.model.organization.findFirst({
      where: { id: orgId, deletedAt: { not: null } },
      select: { id: true },
    });
    return !!deleted;
  }

  // Only call for an organisation isDeletedOrganisation confirmed.
  async eraseOrganisation(orgId: string) {
    const org = { organizationId: orgId };
    const now = new Date();

    // our own rows
    await this._ours.model.oursCalendarSave.deleteMany({ where: org });
    await this._ours.model.oursPostSend.deleteMany({ where: org });
    await this._ours.model.oursPostPerformance.deleteMany({ where: org });
    await this._ours.model.oursBrandSignal.deleteMany({ where: org });
    await this._ours.model.oursBrandMemory.deleteMany({ where: org });
    await this._ours.model.oursBrandMemoryRun.deleteMany({ where: org });
    await this._ours.model.oursCaptionDraft.deleteMany({ where: org });
    await this._ours.model.oursCaptionWeek.deleteMany({ where: org });
    await this._ours.model.oursBlogPost.deleteMany({ where: org });
    await this._ours.model.oursBusinessProfile.deleteMany({ where: org });
    await this._ours.model.oursBrandKit.deleteMany({ where: org });
    await this._ours.model.oursSeasonalSettings.deleteMany({ where: org });
    await this._ours.model.oursTrackedSearch.deleteMany({ where: org });
    await this._ours.model.oursFirstWeek.deleteMany({ where: org });
    await this._ours.model.oursFirstWeekAnswer.deleteMany({ where: org });
    await this._ours.model.oursPhoto.deleteMany({ where: org });
    await this._ours.model.oursPhotoBatch.deleteMany({ where: org });
    await this._ours.model.oursTeamInvite.deleteMany({ where: org });
    // the billing row stays; the country only with a payment's tax records
    await this._ours.model.oursAutumnCustomer.updateMany({
      where: { ...org, paidFrom: null },
      data: { country: null },
    });
    // which page or advert they came from. The other counters are kept.
    await this._ours.model.oursUsageCounter.deleteMany({ where: { ...org, period: SIGNUP_SOURCE_PERIOD } });

    // upstream rows nothing points at
    await this._upstream.model.errors.deleteMany({ where: org });
    await this._upstream.model.notifications.deleteMany({ where: org });
    await this._upstream.model.signatures.deleteMany({ where: org });
    await this._upstream.model.sets.deleteMany({ where: org });
    await this._upstream.model.plugs.deleteMany({ where: org });
    await this._upstream.model.autoPost.deleteMany({ where: org });
    await this._upstream.model.gitHub.deleteMany({ where: org });
    await this._upstream.model.integrationsWebhooks.deleteMany({
      where: { webhook: org },
    });
    await this._upstream.model.webhooks.deleteMany({ where: org });

    // upstream rows other rows point at: scrubbed
    await this._upstream.model.post.updateMany({
      where: org,
      data: {
        content: '',
        title: null,
        description: null,
        settings: null,
        image: null,
        error: null,
        releaseURL: null,
      },
    });
    await this._upstream.model.post.updateMany({
      where: { ...org, deletedAt: null },
      data: { deletedAt: now },
    });
    await this._upstream.model.comments.updateMany({
      where: org,
      data: { content: '', displayName: null, anchorQuote: null },
    });
    await this._upstream.model.comments.updateMany({
      where: { ...org, deletedAt: null },
      data: { deletedAt: now },
    });
    await this._upstream.model.media.updateMany({
      where: org,
      data: {
        name: 'deleted',
        originalName: null,
        path: '',
        thumbnail: null,
        alt: null,
      },
    });
    await this._upstream.model.media.updateMany({
      where: { ...org, deletedAt: null },
      data: { deletedAt: now },
    });
    await this._upstream.model.oAuthAuthorization.updateMany({
      where: org,
      data: {
        accessToken: null,
        authorizationCode: null,
        codeChallenge: null,
        revokedAt: now,
      },
    });
    const thirdParties = await this._upstream.model.thirdParty.findMany({
      where: org,
      select: { id: true, apiKey: true, name: true },
    });
    for (const item of thirdParties) {
      await this._upstream.model.thirdParty.updateMany({
        where: { id: item.id, ...org },
        data: {
          apiKey: hash(item.apiKey),
          name: hash(item.name),
          deletedAt: now,
        },
      });
    }
    await this._upstream.model.tags.updateMany({
      where: { orgId },
      data: { name: 'deleted' },
    });
    // customer names are part of a unique key, so each gets its own hash
    const customers = await this._upstream.model.customer.findMany({
      where: { orgId },
      select: { id: true, name: true },
    });
    for (const customer of customers) {
      await this._upstream.model.customer.updateMany({
        where: { id: customer.id, orgId },
        data: { name: hash(customer.name) },
      });
    }
    await this._upstream.model.clippingClip.updateMany({
      where: { clipping: org },
      data: { title: '', content: '', path: null, thumbnail: null, error: null },
    });
    await this._upstream.model.clipping.updateMany({
      where: org,
      data: { url: '', title: null, thumbnail: null, error: null },
    });
    await this._upstream.model.clipping.updateMany({
      where: { ...org, deletedAt: null },
      data: { deletedAt: now },
    });
    // without a secret the app can no longer sign anyone in
    await this._upstream.model.oAuthApp.updateMany({
      where: org,
      data: { name: 'deleted', description: null, clientSecret: null },
    });
    await this._upstream.model.integration.updateMany({
      where: org,
      data: { additionalSettings: '[]' },
    });
    await this._upstream.model.organization.updateMany({
      where: { id: orgId, deletedAt: { not: null } },
      data: { name: 'Deleted organisation', description: null, apiKey: null },
    });
  }
}
