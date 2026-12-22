// OURS (2026-12-22): a post saved while the scheduler (Temporal) can't be
// reached. Upstream ignored the failure: the calendar said the post was
// scheduled, but nothing was set up to send it until the hourly search for
// missing posts. Keep trying, so it goes out as soon as the scheduler is back.
// A restart loses these timers; the hourly search then finds the post.
import { WorkflowNotFoundError } from '@temporalio/client';
import { TypedSearchAttributes } from '@temporalio/common';
import type { TemporalService } from 'nestjs-temporal-core';
import { organizationId as organizationIdSearchParam, postId as postIdSearchParam } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { POST_WORKFLOW } from './send.outcome';

type PostRun = { taskQueue: string; postId: string; organizationId: string };

// Wakes the post's run, which then reads the post's date again, or starts one.
async function wakeRun(temporal: TemporalService, { taskQueue, postId, organizationId }: PostRun) {
  const { workflow } = temporal.client.getRawClient()!;
  const workflowId = `post_${postId}`;
  // A run on a frozen workflow can't be told about a new date: replace it.
  const run = workflow.getHandle(workflowId);
  const current = await run.describe().catch((err) => {
    if (err instanceof WorkflowNotFoundError) return undefined;
    throw err;
  });
  if (current?.status.name === 'RUNNING' && current.type !== POST_WORKFLOW) await run.terminate();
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
