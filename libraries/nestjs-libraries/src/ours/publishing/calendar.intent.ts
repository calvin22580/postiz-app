// OURS (2026-12-17): the normal signed-in Calendar is the only source of
// pilot approval. The save ID is an idempotency key, never authorisation.
import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Integration, OursFacebookPilot, Post, Prisma, PrismaClient } from '@prisma/client';
import type { CreatePostDto, Post as Edit } from '../../dtos/posts/create.post.dto';
import type { CalendarSession } from '../plans/calendar.editor';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';

type Store = Pick<Prisma.TransactionClient, 'oursFacebookIntent' | 'oursFacebookPilot'>;
export type IntentStore = Store & Pick<PrismaClient, '$transaction'>;
type Destination = Pick<OursFacebookPilot, 'organizationId' | 'integrationId' | 'pageId' | 'ownerId'>;
const submitted = new WeakMap<Edit, { ownerId: string; date: Date; hash: string }>();

export const pageHoldMessage =
  'Publishing is on hold. Check the Facebook Page and contact support before posting again.';

export function conflict(): never {
  throw new ConflictException('This post is on hold. Check Calendar and the Page before making any changes.');
}

export function configuredDestination(organizationId: string, integrationId: string, pageId?: string) {
  try {
    const selected = JSON.parse(process.env.OURS_FACEBOOK_PILOT || 'null');
    return Array.isArray(selected) && (
      (selected[0] === organizationId && selected[1] === integrationId) ||
      (!!pageId && selected[2] === pageId)
    );
  } catch {
    return false;
  }
}

// OURS (2026-12-17): ordinary delivery has no pilot authority. Resolve the
// exact destination in the sending organisation before testing occupancy of
// its unique Page key. Never fetch a different tenant's row or cache a miss.
export async function ordinaryDeliveryAllowed(db: PrismaClient, integration: Integration) {
  const { providerIdentifier, organizationId, id: integrationId, internalId: pageId } = integration;
  if (providerIdentifier !== 'facebook') return true;
  if (!organizationId || !integrationId || typeof pageId !== 'string' ||
      !/^[1-9]\d*$/.test(pageId) || configuredDestination(organizationId, integrationId, pageId)) return false;
  try {
    const channel = await db.integration.findFirst({
      where: { organizationId, id: integrationId, providerIdentifier, internalId: pageId, deletedAt: null },
      select: { internalId: true },
    });
    if (!channel || await db.oursFacebookPilot.findFirst({
      where: { organizationId, integrationId }, select: { integrationId: true },
    }) || await db.oursFacebookIntent.findFirst({
      where: { organizationId, OR: [{ integrationId }, { pageId }] }, select: { postId: true },
    })) return false;
    // System-wide uniqueness check only. The key comes from the scoped
    // channel above, never directly from an activity argument or a request.
    return await db.oursFacebookPilot.count({ where: { pageId: channel.internalId } }) === 0;
  } catch {
    return false;
  }
}

export function enabled({ organizationId, integrationId, pageId, ownerId }: Destination) {
  return !!ownerId && /^\d+$/.test(pageId) &&
    process.env.OURS_FACEBOOK_PILOT === JSON.stringify([organizationId, integrationId, pageId, ownerId]);
}

export function occurrence(message: string, date: Date, image: string) {
  const [photo] = JSON.parse(image);
  return createHash('sha256')
    .update(JSON.stringify([message, date, photo?.path ?? null]))
    .digest('hex');
}

export function plainPageSettings(settings: Record<string, unknown>) {
  return settings?.__type === 'facebook' &&
    Object.keys(settings).every(key =>
      ['__type', 'post_type', 'made_with_ai', 'url', 'title', 'text_format_preset_id'].includes(key)
    ) && !settings.made_with_ai && !settings.url && !settings.title &&
    !settings.text_format_preset_id && (!settings.post_type || settings.post_type === 'post');
}

// Only immutable, ready images on the operator's exact HTTPS origin. Never
// let a media normalisation, deleted upload or another tenant substitute one.
export async function approvedPhoto(db: Prisma.TransactionClient, organizationId: string, image: string) {
  const images = JSON.parse(image);
  if (!Array.isArray(images) || images.length > 1) conflict();
  if (!images.length) return;
  const { id, path, alt, thumbnail } = images[0];
  if (!id || typeof path !== 'string' || alt || thumbnail ||
      !/^https:\/\/[^/?#@]+\/[A-Za-z0-9_./-]+\.(?:jpe?g|png)$/.test(path) ||
      new URL(path).origin !== process.env.OURS_FACEBOOK_PHOTO_ORIGIN ||
      new URL(path).href !== path) conflict();
  if (!await db.media.findFirst({
    where: { organizationId, id, path, type: 'image', status: 'ready', deletedAt: null },
    select: { id: true },
  })) conflict();
  return path as string;
}

export function prepareSubmission(
  organizationId: string, body: CreatePostDto, session: CalendarSession, raw?: CreatePostDto
) {
  if (!body.posts.some(post => configuredDestination(organizationId, post.integration.id))) return false;
  const [channel] = body.posts;
  const [root] = channel.value;
  const html = raw?.posts?.[0]?.value?.[0]?.content;
  const utc = channel.date ?? body.date;
  const date = new Date(utc + 'Z');
  if (!session || !raw || !['schedule', 'update'].includes(body.type) ||
      body.posts.length !== 1 || channel.value.length !== 1 ||
      !root.id || !channel.group || !('calendarSaveId' in channel) ||
      root.delay || root.image.length > 1 || body.tags.length || body.shortLink ||
      body.inter != null || body.republish || body.order || channel.automationId ||
      !plainPageSettings({ ...channel.settings }) ||
      typeof html !== 'string' || html.replace(/<p dir="auto">/g, '<p>') !== root.content.replace(/<p dir="auto">/g, '<p>') ||
      /[<>]/.test(html.replace(/<p(?: dir="auto")?>|<\/p>|<br\s*\/?>/g, '')) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(utc) ||
      !(+date > Date.now()) || date.toISOString() !== utc + '.000Z') {
    throw new ConflictException('Schedule one future Facebook post with plain text and up to one photo. Check the Page and time.');
  }
  const message = stripHtmlValidation('normal', root.content, true, false, !root.content.includes('<'));
  if ((!message.trim() && !root.image.length) || /[<>]|\(post:/.test(message)) conflict();
  channel.date = date.toISOString();
  root.content = message;
  submitted.set(channel, { ownerId: session.userId, date, hash: occurrence(message, date, JSON.stringify(root.image)) });
  return true;
}

export async function assertEditable(db: Store, organizationId: string, postId: string) {
  if (!organizationId || !postId || await db.oursFacebookIntent.findFirst({
    where: { organizationId, postId }, select: { postId: true },
  })) conflict();
}

// Cancellation, edit and dispatch all compete on the same QUEUED revision.
// Nothing, including an operator turning off activation, unlocks a claim.
export async function cancelIntent(db: IntentStore, organizationId: string, postGroup: string) {
  if (!organizationId || !postGroup) conflict();
  const intent = await db.oursFacebookIntent.findFirst({ where: { organizationId, postGroup } });
  if (!intent) return;
  const { postId: id, integrationId } = intent;
  return db.$transaction(async tx => {
    const cancelled = await tx.oursFacebookIntent.updateMany({
      where: { organizationId, postGroup, state: 'QUEUED' }, data: { state: 'CANCELLED' },
    });
    if (cancelled.count !== 1) conflict();
    const removed = await tx.post.updateMany({
      where: { organizationId, id, integrationId, group: postGroup, deletedAt: null, state: 'QUEUE' },
      data: { deletedAt: new Date() },
    });
    if (removed.count !== 1) conflict();
    return { id };
  });
}

export async function prepareCalendarWrite(
  store: Store, tx: Prisma.TransactionClient | undefined, organizationId: string,
  body: Edit, creationMethod: string, keepGroup: boolean, state: string
) {
  if (!organizationId) conflict();
  const db = tx ?? store;
  const integrationId = body.integration.id;
  const ids = body.value.map(v => v.id).filter(Boolean);
  const group = body.group;
  const pilot = await db.oursFacebookPilot.findFirst({ where: { organizationId, integrationId } });
  const previous = await db.oursFacebookIntent.findFirst({
    where: { organizationId, OR: [
      { postId: { in: ids } }, { editorRootId: { in: ids } },
      ...(group ? [{ postGroup: group }, { editorGroup: group }] : []),
    ] }, orderBy: { createdAt: 'desc' },
  });
  const approval = submitted.get(body);
  if (!pilot && !approval && !configuredDestination(organizationId, integrationId)) {
    if (previous) conflict();
    return;
  }
  const saveId = 'calendarSaveId' in body && body.calendarSaveId;
  if (!pilot || pilot.heldPostId || !enabled(pilot) || !tx || !approval || approval.ownerId !== pilot.ownerId ||
      creationMethod !== 'WEB' || keepGroup || typeof saveId !== 'string' ||
      !await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } })) conflict();
  const { pageId, ownerId } = pilot;
  const destination = { organizationId, integrationId, pageId, ownerId };
  const [id] = ids;
  const original = await tx.post.findFirst({
    where: { organizationId, OR: [{ id }, { group }] },
    select: { id: true, group: true, state: true, integrationId: true, publishDate: true },
  });
  if (previous) {
    if (original?.id !== id || original.group !== group || original.state !== 'QUEUE' ||
        original.integrationId !== integrationId || previous.postId !== id || previous.postGroup !== group ||
        +original.publishDate <= Date.now() || (state === 'update' && +original.publishDate !== +approval.date)) conflict();
    const retired = await tx.oursFacebookIntent.updateMany({
      where: { ...destination, postId: id, postGroup: group, state: 'QUEUED' },
      data: { state: 'SUPERSEDED' },
    });
    if (retired.count !== 1) conflict();
  } else if (original || state !== 'schedule' || !/^[A-Za-z0-9]{10}$/.test(id) || !/^[A-Za-z0-9]{10}$/.test(group)) {
    conflict();
  }

  return async (root: Post) => {
    if (root.organizationId !== organizationId || root.integrationId !== integrationId ||
        root.creationMethod !== 'WEB' || root.state !== 'QUEUE' || root.intervalInDays !== null ||
        root.parentPostId || root.deletedAt || root.releaseId || root.publishedAt || root.automationId ||
        (previous ? root.id !== id : root.id === id) || root.group === group ||
        +root.publishDate !== +approval.date || +root.publishDate <= Date.now() ||
        !plainPageSettings(JSON.parse(root.settings || '{}')) ||
        occurrence(root.content, root.publishDate, root.image) !== approval.hash ||
        !await tx.integration.findFirst({ where: activePage(destination), select: { id: true } })) conflict();
    await approvedPhoto(tx, organizationId, root.image);
    await tx.oursFacebookIntent.create({ data: {
      ...destination, saveId, postId: root.id, postGroup: root.group, publishDate: root.publishDate,
      approvedHash: approval.hash, ...(!previous && { editorRootId: id, editorGroup: group }),
    } });
  };
}

export function activePage({ organizationId, integrationId, pageId }: Destination): Prisma.IntegrationWhereInput {
  return {
    organizationId, id: integrationId, internalId: pageId, providerIdentifier: 'facebook',
    disabled: false, deletedAt: null, refreshNeeded: false, inBetweenSteps: false,
  };
}
