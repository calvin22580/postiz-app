// OURS (2026-12-22): a post saved while the scheduler (Temporal) can't be
// reached. Upstream ignored the failure: the calendar said the post was
// scheduled, but nothing was set up to send it until the hourly search for
// missing posts. Keep trying, so it goes out as soon as the scheduler is back.
// A restart loses these timers; the hourly search then finds the post.
import { WorkflowNotFoundError } from '@temporalio/client';
import { TypedSearchAttributes } from '@temporalio/common';
import type { TemporalService } from 'nestjs-temporal-core';
import { organizationId as organizationIdSearchParam, postId as postIdSearchParam } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { isOurWorkflow, POST_WORKFLOW } from './send.outcome';

type PostRun = { taskQueue: string; postId: string; organizationId: string };
type Runs = Pick<TemporalService, 'client'>;

// After its first date a repeating post runs as post_<id>_<random>. Saving it
// again ends those runs (startWorkflow). When that couldn't be done, the old
// series would go on beside the new one. A send of theirs is never cut off: a
// post being sent can't be saved, and whoever calls this later asks first
// (canEndRuns).
export async function endRepeats(temporal: Runs, postId: string) {
  const { workflow } = temporal.client.getRawClient()!;
  for await (const { workflowId } of workflow.list({ query: `postId="${postId}" AND ExecutionStatus="Running"` })) {
    if (!workflowId.startsWith(`post_${postId}_`)) continue;
    await workflow.getHandle(workflowId).terminate().catch((err) => {
      if (!(err instanceof WorkflowNotFoundError)) throw err;
    });
  }
}

// "Just update" moves a repeating post without starting its run again. Its runs
// are told, so the next one goes out on the new date. Should this fail, they
// find out within a day (a run on V1 at its next date).
export async function pokeRepeat(temporal: Runs, postId: string) {
  try {
    const { workflow } = temporal.client.getRawClient()!;
    for await (const { workflowId, type } of workflow.list({ query: `postId="${postId}" AND ExecutionStatus="Running"` })) {
      if (!isOurWorkflow(type)) continue;
      await workflow.getHandle(workflowId).signal('poke').catch((err) => {
        if (!(err instanceof WorkflowNotFoundError)) throw err;
      });
    }
  } catch (err) {
    console.error(`The run of repeating post ${postId} could not be told about its new date: ${(err as Error)?.message}`);
  }
}

// Wakes the post's run, which then reads the post's date again, or starts one.
async function wakeRun(temporal: Runs, { taskQueue, postId, organizationId }: PostRun) {
  await endRepeats(temporal, postId);
  const { workflow } = temporal.client.getRawClient()!;
  const workflowId = `post_${postId}`;
  // A run on a frozen workflow can't be told about a new date: replace it.
  const run = workflow.getHandle(workflowId);
  const current = await run.describe().catch((err) => {
    if (err instanceof WorkflowNotFoundError) return undefined;
    throw err;
  });
  if (current?.status.name === 'RUNNING' && !isOurWorkflow(current.type)) await run.terminate();
  await workflow.signalWithStart(POST_WORKFLOW, {
    workflowId,
    taskQueue: 'main',
    signal: 'poke',
    signalArgs: [],
    workflowIdConflictPolicy: 'USE_EXISTING',
    args: [{ taskQueue, postId, organizationId }],
    typedSearchAttributes: new TypedSearchAttributes([
      { key: postIdSearchParam, value: postId },
      { key: organizationIdSearchParam, value: organizationId },
    ]),
  });
}

const WAITS = [15, 30, 60, 120, 300].map((seconds) => seconds * 1000);
const GIVE_UP_MS = 65 * 60 * 1000;
const waiting = new Map<string, NodeJS.Timeout>();

export function keepStarting(
  temporal: TemporalService,
  posts: {
    getPostState(id: string): PromiseLike<{ state: string } | null>;
    clearSends(organizationId: string, id: string): PromiseLike<unknown>;
    canEndRuns(organizationId: string, id: string): PromiseLike<boolean>;
  },
  run: PostRun,
  cleared: boolean
) {
  const { postId, organizationId } = run;
  const started = Date.now();
  console.error(`The run for post ${postId} could not be started. Trying again`);
  const next = (attempt: number) => {
    clearTimeout(waiting.get(postId));
    if (Date.now() - started > GIVE_UP_MS) return waiting.delete(postId);
    waiting.set(postId, setTimeout(async () => {
      try {
        // since put back to draft, deleted or sent
        if ((await posts.getPostState(postId))?.state === 'QUEUE') {
          // by a run that was there before: let it finish
          if (!await posts.canEndRuns(organizationId, postId)) return next(attempt + 1);
          if (!cleared) await posts.clearSends(organizationId, postId);
          cleared = true;
          await wakeRun(temporal, run);
        }
        waiting.delete(postId);
      } catch {
        next(attempt + 1);
      }
    }, WAITS[Math.min(attempt, WAITS.length - 1)]).unref());
  };
  next(0);
}
