// OURS (2026-12-17): existing V112 input and result, one claim per Calendar root.
import { Context } from '@temporalio/activity';
import type { Integration, Post, PrismaClient } from '@prisma/client';
import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import type {
  PostDetails,
  PostResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import {
  activePage, approvedPhoto, enabled, occurrence,
  configuredDestination,
  plainPageSettings,
} from '@gitroom/nestjs-libraries/ours/publishing/calendar.intent';
import { sendPageRequest } from './facebook.feed';

function hold(): never {
  throw new BadBody(
    'facebook',
    '{}',
    '{}',
    'Facebook publication is on hold. Check the Page and reconcile the attempt before posting again.'
  );
}

function receipt(page: string, id: unknown, url: unknown) {
  if (
    typeof id !== 'string' ||
    !/^\d+_\d+$/.test(id) ||
    !id.startsWith(page + '_') ||
    typeof url !== 'string' ||
    !/^https:\/\/(www\.)?facebook\.com\/[A-Za-z0-9.]+\/posts\/(?:[0-9]+|pfbid[A-Za-z0-9]+)\/?$/.test(
      url
    )
  )
    hold();
  const [, owner, resource, value] = new URL(url).pathname.split('/');
  if (
    resource !== 'posts' ||
    !value ||
    (/^\d+$/.test(owner) && owner !== page) ||
    (/^\d+$/.test(value) && id !== page + '_' + value)
  )
    hold();
  return { releaseId: id, releaseURL: url };
}

function graphId(response: unknown) {
  if (!response || typeof response !== 'object' || 'error' in response ||
      !('id' in response) || typeof response.id !== 'string') hold();
  return response.id;
}

export async function publishPage(
  db: PrismaClient, integration: Integration, posts: Post[], mapped: PostDetails[]
): Promise<PostResponse[] | undefined> {
  try {
    const { organizationId, id: integrationId, internalId: pageId, token } = integration;
    const [post] = posts;
    const [item] = mapped;
    if (!organizationId || !integrationId || !post?.id ||
        post.organizationId !== organizationId || post.integrationId !== integrationId) hold();
    const postId = post.id;
    const scope = { organizationId, postId };
    const pilot = await db.oursFacebookPilot.findFirst({
      where: { organizationId, OR: [{ integrationId }, { pageId }] },
    });
    const intent = await db.oursFacebookIntent.findFirst({
      where: { ...scope, postGroup: post.group },
    });
    if (!pilot && !intent) {
      // Only a completed negative lookup permits legacy dispatch. Even an
      // old group or a removed pilot row cannot release a previous claim.
      if (configuredDestination(organizationId, integrationId) ||
          await db.oursFacebookIntent.findFirst({
            where: { organizationId, OR: [{ postId }, { integrationId }, { pageId }] },
          }) ||
          await db.oursFacebookPublish.findFirst({ where: scope }) ||
          !await db.post.findFirst({ where: { organizationId, id: postId, integrationId }, select: { id: true } })) hold();
      return;
    }
    const { workflowType, workflowExecution: { workflowId, runId } } = Context.current().info;
    if (!pilot || !intent || !enabled(pilot) || !token ||
        pilot.integrationId !== integrationId || pilot.pageId !== pageId ||
        intent.ownerId !== pilot.ownerId || intent.integrationId !== integrationId || intent.pageId !== pageId ||
        workflowType !== 'postWorkflowV112' || workflowId !== 'post_' + postId || !runId ||
        posts.length !== 1 || mapped.length !== 1 || item.id !== postId ||
        post.creationMethod !== 'WEB' || post.state !== 'QUEUE' || post.intervalInDays !== null ||
        post.releaseId !== null || !post.group || post.group !== intent.postGroup ||
        +intent.publishDate !== +new Date(post.publishDate) || +intent.publishDate > Date.now() ||
        item.message !== post.content || !plainPageSettings(item.settings) ||
        JSON.stringify(item.settings) !== post.settings ||
        occurrence(item.message, intent.publishDate, post.image) !== intent.approvedHash) hold();

    const { saveId, postGroup, ownerId } = intent;
    const key = { ...scope, saveId, workflowId };
    const binding = { ...scope, integrationId, pageId, ownerId, saveId, postGroup, approvedHash: intent.approvedHash };
    const success = (id: unknown, url: unknown) => {
      const { releaseId, releaseURL } = receipt(pageId, id, url);
      return [{ id: postId, postId: releaseId, releaseURL, status: 'success' as const }];
    };
    if (intent.state === 'CONFIRMED') {
      const row = await db.oursFacebookPublish.findFirst({ where: key });
      if (!row?.confirmedAt || !!row.photoId !== !!JSON.parse(post.image).length ||
          !await db.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } })) hold();
      return success(row.releaseId, row.releaseURL);
    }
    if (intent.state !== 'QUEUED') hold();

    // HELD is committed before the first HTTP byte. A worker exit, timeout,
    // malformed result or lost DB acknowledgement cannot reopen the claim.
    const photo = await db.$transaction(async tx => {
      const locked = await tx.oursFacebookIntent.updateMany({
        where: { ...binding, state: 'QUEUED', publishDate: intent.publishDate }, data: { state: 'HELD' },
      });
      // A second scheduled root must not pass an unresolved Page send.
      const destination = await tx.oursFacebookPilot.updateMany({
        where: { organizationId, integrationId, pageId, ownerId, heldPostId: null }, data: { heldPostId: postId },
      });
      if (locked.count !== 1 || destination.count !== 1 || !await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } }) ||
          !await tx.userOrganization.findFirst({
            where: { organizationId, userId: ownerId, disabled: false, user: { deletedAt: null, activated: true },
              organization: { deletedAt: null } }, select: { id: true },
          }) || !await tx.post.findFirst({
            where: {
              organizationId, id: postId, integrationId, group: postGroup, state: 'QUEUE', creationMethod: 'WEB',
              content: item.message, publishDate: intent.publishDate, image: post.image, settings: post.settings,
              deletedAt: null, intervalInDays: null, parentPostId: null, automationId: null,
              publishedAt: null, releaseId: null, releaseURL: null,
              childrenPost: { none: { organizationId, deletedAt: null } }, integration: activePage(intent),
            }, select: { id: true },
          })) hold();
      const url = await approvedPhoto(tx, organizationId, post.image);
      if (url ? item.media?.length !== 1 || item.media[0].path !== url || item.media[0].type !== 'image'
              : item.media?.length) hold();
      await tx.oursFacebookPublish.create({ data: { ...key, runId } });
      return url;
    });

    let photoId: string;
    if (photo) {
      const upload = await sendPageRequest(pageId, token, JSON.stringify({ url: photo, published: false }), true);
      photoId = graphId(upload);
      if (!/^\d+$/.test(photoId) || (await db.oursFacebookPublish.updateMany({
        where: { ...key, runId, photoId: null, confirmedAt: null }, data: { photoId },
      })).count !== 1) hold();
    }
    const body = JSON.stringify({
      ...(photo && { attached_media: [{ media_fbid: photoId }] }), message: item.message, published: true,
    });
    const result = await sendPageRequest(pageId, token, body);
    const confirmed = receipt(pageId, graphId(result),
      result && typeof result === 'object' && 'permalink_url' in result && result.permalink_url);
    await db.$transaction(async tx => {
      const saved = await tx.oursFacebookPublish.updateMany({
        where: { ...key, runId, confirmedAt: null, releaseId: null, releaseURL: null, photoId: photoId ?? null },
        data: { ...confirmed, confirmedAt: new Date() },
      });
      const settled = await tx.oursFacebookIntent.updateMany({
        where: { ...binding, state: 'HELD' }, data: { state: 'CONFIRMED' },
      });
      const cleared = await tx.oursFacebookPilot.updateMany({
        where: { organizationId, integrationId, pageId, ownerId, heldPostId: postId }, data: { heldPostId: null },
      });
      if (saved.count !== 1 || settled.count !== 1 || cleared.count !== 1) hold();
    });
    return success(confirmed.releaseId, confirmed.releaseURL);
  } catch {
    // Never put a raw DB/HTTP failure, provider response or credential into history.
    hold();
  }
}
