// OURS (2026-12-17): existing V112 and V113 input and result, one claim per Calendar root.
import { Context } from '@temporalio/activity';
import type { Integration, Post, Prisma, PrismaClient } from '@prisma/client';
import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import type {
  PostDetails,
  PostResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import {
  approvedPhoto, occurrence,
  pageHoldMessage,
  plainPageSettings, unheldPage,
} from '@gitroom/nestjs-libraries/ours/publishing/calendar.intent';
import { activePage, lockGrant, ownerWhere, requireValidity } from '@gitroom/nestjs-libraries/ours/publishing/facebook.authority';
import { isOurWorkflow, sendOutcome } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { NotSentYet } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
import { dispatching } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { sendPageRequest } from './facebook.feed';

// Allow a full transport timeout for each request, including after upload.
const dispatchMarginMs = 30_000;

// Post workflows whose single-post input and result this guard was reviewed
// against. V113 (upstream v2.30.0) adds post notes and stops comments on a
// post with no platform ID. V112 stays for runs already in flight. Ours
// (2026-12-22) calls the same activity with the same single post.
const reviewedWorkflows = ['postWorkflowV112', 'postWorkflowV113'];

// `asked`: Facebook may have published it (post.send.ts).
function hold(asked = false): never {
  const held = new BadBody(
    'facebook',
    '{}',
    '{}',
    'Facebook publication is on hold. Check the Page and reconcile the attempt before posting again.'
  );
  if (asked) Object.assign(held.details![0]!, { outcome: 'unconfirmed' });
  throw held;
}

export async function requireOrdinaryDelivery(db: PrismaClient, integration: Integration) {
  // Our own database failed: not sent, and safe to try again.
  const allowed = await unheldPage(db, integration).catch(() => {
    throw new NotSentYet(integration.providerIdentifier);
  });
  if (!allowed) hold();
  await dispatching(); // OURS (2026-12-22): comments and finalizePost are never published twice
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
  let [ordinary, asked] = [true, false];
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
      if (await db.oursFacebookIntent.findFirst({ where: scope, select: { postId: true } }) ||
          await db.oursFacebookPublish.findFirst({ where: scope }) ||
          !await db.post.findFirst({ where: { organizationId, id: postId, integrationId }, select: { id: true } })) hold();
      await requireOrdinaryDelivery(db, integration);
      return;
    }
    ordinary = false;
    // An earlier attempt got as far as asking.
    asked = intent?.state === 'HELD';
    const { workflowType, workflowExecution: { workflowId, runId } } = Context.current().info;
    if (!pilot || !intent || !intent.grantId || !token ||
        pilot.integrationId !== integrationId || pilot.pageId !== pageId ||
        intent.ownerId !== pilot.ownerId || intent.integrationId !== integrationId || intent.pageId !== pageId ||
        !(isOurWorkflow(workflowType) || reviewedWorkflows.includes(workflowType)) || workflowId !== 'post_' + postId || !runId ||
        posts.length !== 1 || mapped.length !== 1 || item.id !== postId ||
        post.creationMethod !== 'WEB' || post.intervalInDays !== null ||
        !post.group || post.group !== intent.postGroup ||
        +intent.publishDate !== +new Date(post.publishDate) || +intent.publishDate > Date.now() ||
        item.message !== post.content || !plainPageSettings(item.settings) ||
        JSON.stringify(item.settings) !== post.settings ||
        occurrence(item.message, intent.publishDate, post.image) !== intent.approvedHash) hold();

    const { saveId, postGroup, ownerId } = intent;
    const key = { ...scope, saveId, workflowId };
    const binding = { ...scope, grantId: intent.grantId, integrationId, pageId, ownerId, saveId, postGroup, approvedHash: intent.approvedHash };
    const success = (id: unknown, url: unknown) => {
      const { releaseId, releaseURL } = receipt(pageId, id, url);
      return [{ id: postId, postId: releaseId, releaseURL, status: 'success' as const }];
    };
    const calendar: Prisma.PostWhereInput = {
      organizationId, id: postId, integrationId, group: postGroup, creationMethod: 'WEB',
      content: item.message, publishDate: intent.publishDate, image: post.image, settings: post.settings,
      deletedAt: null, intervalInDays: null,
      parentPostId: null, automationId: null,
    };
    const unpublished: Prisma.PostWhereInput = {
      publishedAt: null, releaseId: null, releaseURL: null,
    };
    if (intent.state === 'CONFIRMED') {
      // A retry can carry the original snapshot or a freshly loaded publication.
      // Validate both against durable evidence without entering either HTTP path.
      return await db.$transaction(async tx => {
        const expiration = await lockGrant(tx, pilot, intent.grantId, integration);
        if (!await tx.oursFacebookIntent.findFirst({ where: { ...binding, state: 'CONFIRMED', publishDate: intent.publishDate } })) hold();
        const row = await tx.oursFacebookPublish.findFirst({ where: key });
        if (!row?.confirmedAt || !!row.photoId !== !!JSON.parse(post.image).length ||
            !await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } })) hold();
        const result = success(row.releaseId, row.releaseURL);
        if (post.state === 'PUBLISHED'
          ? post.releaseId !== row.releaseId || post.releaseURL !== row.releaseURL
          : !['QUEUE', 'ERROR'].includes(post.state) || post.releaseId !== null || post.releaseURL !== null) hold();
        if (!await tx.post.findFirst({
          where: { ...calendar, state: 'PUBLISHED', releaseId: row.releaseId, releaseURL: row.releaseURL,
            publishedAt: row.confirmedAt }, select: { id: true },
        })) hold();
        requireValidity(expiration);
        return result;
      });
    }
    if (intent.state !== 'QUEUED' || post.state !== 'QUEUE' ||
        post.releaseId !== null || post.releaseURL !== null || post.publishedAt !== null) hold();

    // HELD is committed before the first HTTP byte. A worker exit, timeout,
    // malformed result or lost DB acknowledgement cannot reopen the claim.
    const { photo, expiration } = await db.$transaction(async tx => {
      const expiration = await lockGrant(tx, pilot, intent.grantId, integration);
      const locked = await tx.oursFacebookIntent.updateMany({
        where: { ...binding, state: 'QUEUED', publishDate: intent.publishDate }, data: { state: 'HELD' },
      });
      // A second scheduled root must not pass an unresolved Page send.
      const destination = await tx.oursFacebookPilot.updateMany({
        where: { organizationId, integrationId, pageId, ownerId, heldPostId: null }, data: { heldPostId: postId },
      });
      if (locked.count !== 1 || destination.count !== 1 || !await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } }) ||
          !await tx.userOrganization.findFirst({
            where: ownerWhere(organizationId, ownerId), select: { id: true },
          }) || !await tx.post.findFirst({
            where: {
              ...calendar, ...unpublished, state: 'QUEUE',
              childrenPost: { none: { organizationId, deletedAt: null } }, integration: activePage(intent),
            }, select: { id: true },
          })) hold();
      const url = await approvedPhoto(tx, organizationId, post.image);
      if (url ? item.media?.length !== 1 || item.media[0].path !== url || item.media[0].type !== 'image'
              : item.media?.length) hold();
      await tx.oursFacebookPublish.create({ data: { ...key, runId } });
      requireValidity(expiration, dispatchMarginMs);
      return { photo: url, expiration };
    });

    let photoId: string;
    if (photo) {
      requireValidity(expiration, dispatchMarginMs);
      const upload = await sendPageRequest(pageId, token, JSON.stringify({ url: photo, published: false }), true);
      // Only the private upload ID is expected. A post ID, permalink, public
      // flag or unknown extra evidence must stop before the public request.
      if (!upload || typeof upload !== 'object' || Array.isArray(upload) ||
          Object.keys(upload).some(key => key !== 'id' && key !== 'published') ||
          ('published' in upload && upload.published !== false)) hold();
      photoId = graphId(upload);
      if (!/^\d+$/.test(photoId) || (await db.oursFacebookPublish.updateMany({
        where: { ...key, runId, photoId: null, confirmedAt: null }, data: { photoId },
      })).count !== 1) hold();
    }
    const body = JSON.stringify({
      ...(photo && { attached_media: [{ media_fbid: photoId }] }), message: item.message, published: true,
    });
    requireValidity(expiration, dispatchMarginMs);
    asked = true;
    const result = await sendPageRequest(pageId, token, body);
    const confirmed = receipt(pageId, graphId(result),
      result && typeof result === 'object' && 'permalink_url' in result && result.permalink_url);
    await db.$transaction(async tx => {
      if (!await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } })) hold();
      const confirmedAt = new Date();
      const saved = await tx.oursFacebookPublish.updateMany({
        where: { ...key, runId, confirmedAt: null, releaseId: null, releaseURL: null, photoId: photoId ?? null },
        data: { ...confirmed, confirmedAt },
      });
      const settled = await tx.oursFacebookIntent.updateMany({
        where: { ...binding, state: 'HELD', publishDate: intent.publishDate }, data: { state: 'CONFIRMED' },
      });
      // A matching workflow timeout may have recorded a hold while Graph
      // was in flight. Both writers lock the intent before the Calendar row.
      const published = await tx.post.updateMany({
        where: { ...calendar, ...unpublished, OR: [
          { state: 'QUEUE' }, { state: 'ERROR', error: pageHoldMessage },
        ] },
        data: { ...confirmed, state: 'PUBLISHED', publishedAt: confirmedAt, error: null },
      });
      const cleared = await tx.oursFacebookPilot.updateMany({
        where: { organizationId, integrationId, pageId, ownerId, heldPostId: postId }, data: { heldPostId: null },
      });
      if (saved.count !== 1 || settled.count !== 1 || published.count !== 1 || cleared.count !== 1) hold();
    });
    return success(confirmed.releaseId, confirmed.releaseURL);
  } catch (err) {
    // OURS (2026-12-22): not an approved post, so nothing was claimed or sent
    // here. A failed read of our own is tried again.
    if (ordinary && sendOutcome(err as BadBody)) throw err;
    if (ordinary && !(err instanceof BadBody)) throw new NotSentYet(integration.providerIdentifier);
    // Never put a raw DB/HTTP failure, provider response or credential into history.
    hold(asked);
  }
}
