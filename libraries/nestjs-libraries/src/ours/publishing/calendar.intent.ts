// OURS (2026-12-17): the normal signed-in Calendar is the only source of
// pilot approval. The save ID is an idempotency key, never authorisation.
import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Integration, Post, Prisma, PrismaClient } from '@prisma/client';
import type { CreatePostDto, Post as Edit } from '../../dtos/posts/create.post.dto';
import type { CalendarSession } from '../plans/calendar.editor';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';

import { asOneStep, refuseWhileSending } from './post.send'; // OURS (2026-12-22): the owner's changes wait for a send in progress
import { holdForSignOff } from '../sign-off/sign.off'; // OURS (2026-12-27): a post waiting for the owner's yes stays a draft
import { activePage, conflict, lockGrant, pageChecks, requireValidity, type PageChecks, type PageStore } from './facebook.authority';

type Store = PageStore;
export type IntentStore = Store & Pick<PrismaClient, '$transaction'>;
const submitted = new WeakMap<Edit, { grantId: string; ownerId: string; date: Date; hash: string; expiration?: Date | null }>();

// Read only the expiry pinned by this save, never a client-supplied value.
export function checkSubmissionExpiry(post: Edit) {
  const approval = submitted.get(post);
  if (approval) requireValidity(approval.expiration);
}

export const pageHoldMessage =
  'Publishing is on hold. Check the Facebook Page and contact support before posting again.';

// OURS (2026-12-22): fails only when that can't be read, so a post can wait for it.
export async function unheldPage(db: PrismaClient, integration: Integration) {
  const { providerIdentifier, organizationId, id, internalId } = integration;
  if (providerIdentifier !== 'facebook') return true;
  if (!internalId) return false;
  return pageChecks(db, organizationId, [id], undefined, internalId).then(checks => !checks.size, err => {
    // not the Page this channel is stored with
    if (err instanceof ConflictException) return false;
    throw err;
  });
}

export const ordinaryDeliveryAllowed = (db: PrismaClient, integration: Integration) =>
  unheldPage(db, integration).catch(() => false);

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
  checks: PageChecks, body: CreatePostDto, session: CalendarSession, raw?: CreatePostDto
) {
  if (!checks.size) return false;
  const [channel] = body.posts;
  const grantId = checks.get(channel.integration.id);
  if (!grantId || checks.size !== 1) conflict();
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
  submitted.set(channel, { grantId, ownerId: session.userId, date, hash: occurrence(message, date, JSON.stringify(root.image)) });
  return true;
}

export async function assertEditable(db: Store, organizationId: string, postId: string) {
  if (!organizationId || !postId || await db.oursFacebookIntent.findFirst({
    where: { organizationId, postId }, select: { postId: true },
  })) conflict();
  const row = await db.post.findFirst({ where: { organizationId, id: postId }, select: { integrationId: true } });
  if (row && (await pageChecks(db, organizationId, [row.integrationId])).size) conflict();
}

// OURS (2026-12-22): a new date or state. Not for the media the run itself
// refreshes while it sends (assertEditable alone).
export async function assertChangeable(db: Store, organizationId: string, postId: string) {
  await assertEditable(db, organizationId, postId);
  await refuseWhileSending(db, organizationId, { id: postId });
}

// Cancellation, edit and dispatch all compete on the same QUEUED revision.
// Nothing, including an operator turning off activation, unlocks a claim.
export async function cancelIntent(db: IntentStore, organizationId: string, postGroup: string) {
  if (!organizationId || !postGroup) conflict();
  const intent = await db.oursFacebookIntent.findFirst({ where: { organizationId, postGroup } });
  // OURS (2026-12-22): upstream's own deletion, but never of a post being sent
  if (!intent) return asOneStep(db, async tx => {
    await refuseWhileSending(tx, organizationId, { group: postGroup });
    await tx.post.updateMany({ where: { organizationId, group: postGroup }, data: { deletedAt: new Date() } });
    return tx.post.findFirst({ where: { organizationId, group: postGroup, parentPostId: null }, select: { id: true } });
  });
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

// OURS (2026-12-27): every save of a post passes both checks, and what each of
// them has to do once it is saved.
export async function prepareCalendarWrite(
  store: Store, tx: Prisma.TransactionClient | undefined, organizationId: string,
  body: Edit, creationMethod: string, keepGroup: boolean, state: string
) {
  const signedOff = await holdForSignOff((tx ?? store) as Prisma.TransactionClient, organizationId, body, state);
  const bind = await preparePageWrite(store, tx, organizationId, body, creationMethod, keepGroup, state);
  if (!signedOff) return bind;
  return async (root: Post) => {
    await bind?.(root);
    await signedOff(root);
  };
}

async function preparePageWrite(
  store: Store, tx: Prisma.TransactionClient | undefined, organizationId: string,
  body: Edit, creationMethod: string, keepGroup: boolean, state: string
) {
  if (!organizationId) conflict();
  const db = tx ?? store;
  const integrationId = body.integration.id;
  const ids = body.value.map(v => v.id).filter(Boolean);
  const group = body.group;
  await refuseWhileSending(db, organizationId, { OR: [{ id: { in: ids } }, { group: { in: group ? [group] : [] } }] }, false);
  const targets = await db.post.findMany({
    where: { organizationId, OR: [{ id: { in: ids } }, { group: { in: group ? [group] : [] }, deletedAt: null }] },
    select: { integrationId: true },
  });
  const checks = await pageChecks(db, organizationId, [integrationId, ...targets.map(row => row.integrationId)]);
  const previous = await db.oursFacebookIntent.findFirst({
    where: { organizationId, OR: [
      { postId: { in: ids } }, { editorRootId: { in: ids } },
      ...(group ? [{ postGroup: group }, { editorGroup: group }] : []),
    ] }, orderBy: { createdAt: 'desc' },
  });
  const approval = submitted.get(body);
  if (!checks.size && !approval) {
    if (previous) conflict();
    return;
  }
  if (!tx || !approval || !checks.has(integrationId) || checks.size !== 1) conflict();
  const pilot = await tx.oursFacebookPilot.findFirst({ where: { organizationId, integrationId } });
  const saveId = 'calendarSaveId' in body && body.calendarSaveId;
  if (!pilot || pilot.heldPostId || approval.ownerId !== pilot.ownerId ||
      creationMethod !== 'WEB' || keepGroup || typeof saveId !== 'string' ||
      !await tx.oursCalendarSave.findFirst({ where: { organizationId, integrationId, saveId } })) conflict();
  const { pageId, ownerId } = pilot;
  const destination = { organizationId, integrationId, pageId, ownerId };
  const grantId = approval.grantId;
  approval.expiration = await lockGrant(tx, destination, grantId);
  const [id] = ids;
  const original = await tx.post.findFirst({
    where: { organizationId, OR: [{ id }, { group }] },
    select: { id: true, group: true, state: true, integrationId: true, publishDate: true },
  });
  if (previous) {
    if (previous.grantId !== grantId || original?.id !== id || original.group !== group || original.state !== 'QUEUE' ||
        original.integrationId !== integrationId || previous.postId !== id || previous.postGroup !== group ||
        +original.publishDate <= Date.now() || (state === 'update' && +original.publishDate !== +approval.date)) conflict();
    const retired = await tx.oursFacebookIntent.updateMany({
      where: { ...destination, grantId, postId: id, postGroup: group, state: 'QUEUED' },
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
      ...destination, grantId, saveId, postId: root.id, postGroup: root.group, publishDate: root.publishDate,
      approvedHash: approval.hash, ...(!previous && { editorRootId: id, editorGroup: group }),
    } });
  };
}
