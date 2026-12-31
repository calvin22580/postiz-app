// OURS (2026-12-24): what the runs of a repeating post ask about its dates,
// which keep their time of day when the clocks change (repeat.dates.ts). An
// activity, because a workflow must not read the time zone rules or the
// database: its replay would then depend on them.
import { Context } from '@temporalio/activity';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { TypedSearchAttributes } from '@temporalio/common';
import type { Post, PrismaClient } from '@prisma/client';
import type { TemporalService } from 'nestjs-temporal-core';
import { organizationId as organizationIdSearchParam, postId as postIdSearchParam } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { dayIn, repeatFrom, repeatLast, repeatZone } from '@gitroom/nestjs-libraries/ours/publishing/repeat.dates';
import { isOurWorkflow, LATE_MS, POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

type Db = Pick<PrismaClient, 'post' | 'userOrganization' | 'oursPostSend'>;
type Root = Pick<Post, 'id' | 'organizationId' | 'state' | 'intervalInDays' | 'publishDate'>;

// Upstream's reanchorInterval, with these dates: a post saved again long after
// its first date is read with its next one. `savedDate` is the date it has in
// the calendar, so a run can tell a date that has passed from one the owner moved.
export async function atNextRepeat<T extends Root>(db: Db, post: T): Promise<T & { savedDate?: Date }> {
  // An interval that isn't a number of days repeats nothing.
  if (post?.intervalInDays && post.intervalInDays < 1) return { ...post, intervalInDays: null };
  if (!post?.intervalInDays || post.state !== 'QUEUE') return post;
  if (Date.now() - +new Date(post.publishDate) <= LATE_MS) return post;
  const publishDate = repeatFrom(post, await repeatZone(db, post.organizationId), Date.now());
  return { ...post, publishDate, savedDate: post.publishDate };
}

// The first date of a repeating post from `from` on, as the calendar has it now.
// Null once it no longer repeats. It goes out at most once a day: with `sent`,
// the date that went out last, that day is over, also when the owner has since
// moved the post to later that day or chosen another time zone.
export async function nextRepeat(db: Db, organizationId: string, postId: string, from: number, sent?: number) {
  const post = await db.post.findFirst({
    where: { id: postId, organizationId, deletedAt: null }, select: { publishDate: true, intervalInDays: true },
  });
  if (!post?.intervalInDays || post.intervalInDays < 1) return null;
  const zone = await repeatZone(db, organizationId);
  const date = +repeatFrom(post, zone, from);
  return sent && dayIn(zone, date) <= dayIn(zone, sent) ? +repeatFrom(post, zone, date + 1) : date;
}

// A series that began on an earlier version of our workflow counts its dates in
// days of 24 hours, and a frozen workflow can't be told otherwise. So when its
// next run comes for the post, that date goes to a run on the current version,
// and the old run is told that the post is waiting for another: it ends there.
// (How many failed in a row isn't known here, so that count starts again.)
export async function handOver(
  db: Db, temporal: Pick<TemporalService, 'client'>, root: Root & { integration?: { providerIdentifier: string } }
) {
  const { workflowType, workflowExecution: { workflowId } } = Context.current().info;
  if (!isOurWorkflow(workflowType) || workflowType === POST_WORKFLOW) return false;
  // Its first run isn't a repeat yet. It counts from the saved date, and its next one comes here.
  // One saved again since has a run of its own, and this one ends by itself.
  if (!workflowId.startsWith(`post_${root.id}_`) || root.state === 'QUEUE' || !root.intervalInDays || root.intervalInDays < 1 || !root.integration) return false;
  const { id: postId, organizationId, integration: { providerIdentifier } } = root;
  // It may have asked the platform already and lost the answer. The record of
  // that is under its own id, so it finishes this date itself. What it only
  // prepared is taken from it first, as canEndRuns does.
  const mine = { organizationId, workflowId };
  await db.oursPostSend.updateMany({ where: { ...mine, state: 'PREPARING' }, data: { runId: '' } });
  if (await db.oursPostSend.findFirst({ where: { ...mine, state: { not: 'PREPARING' } }, select: { id: true } })) return false;
  // V1 comes an hour early once the clocks have gone back.
  const dueAt = repeatLast(root, await repeatZone(db, organizationId), Date.now() + LATE_MS);
  try {
    await temporal.client.getRawClient()!.workflow.start(POST_WORKFLOW, {
      // the same one when this is asked twice
      workflowId: `${workflowId}-${POST_WORKFLOW}`,
      workflowIdReusePolicy: 'REJECT_DUPLICATE',
      taskQueue: 'main',
      args: [{ taskQueue: providerIdentifier.split('-')[0].toLowerCase(), postId, organizationId, dueAt }],
      typedSearchAttributes: new TypedSearchAttributes([
        { key: postIdSearchParam, value: postId },
        { key: organizationIdSearchParam, value: organizationId },
      ]),
    });
  } catch (err) {
    if (!(err instanceof WorkflowExecutionAlreadyStartedError)) throw err;
  }
  return true;
}
