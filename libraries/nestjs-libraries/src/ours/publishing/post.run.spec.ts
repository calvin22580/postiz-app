// OURS (2026-12-22): a post saved while the scheduler can't be reached.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkflowNotFoundError } from '@temporalio/client';
import { keepStarting } from './post.run';
import { POST_WORKFLOW } from './send.outcome';

const describeRun = vi.fn();
const terminate = vi.fn();
const signalWithStart = vi.fn();
const temporal = {
  client: { getRawClient: () => ({ workflow: { getHandle: () => ({ describe: describeRun, terminate }), signalWithStart } }) },
} as any;
const getPostState = vi.fn();
const clearSends = vi.fn();
const posts = { getPostState, clearSends };
let id = 0;
const run = () => ({ taskQueue: 'facebook', postId: 'post' + ++id, organizationId: 'org' });
const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60 * 1000);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  describeRun.mockRejectedValue(new WorkflowNotFoundError('none', 'post', undefined));
  getPostState.mockResolvedValue({ state: 'QUEUE' });
});
afterEach(() => vi.useRealTimers());

it('keeps trying until the scheduler answers, then starts the post once', async () => {
  signalWithStart.mockRejectedValueOnce(new Error('unavailable')).mockRejectedValueOnce(new Error('unavailable'));
  const post = run();
  keepStarting(temporal, posts, post, true);
  await minutes(60);
  expect(signalWithStart).toHaveBeenCalledTimes(3);
  expect(signalWithStart).toHaveBeenLastCalledWith(POST_WORKFLOW, expect.objectContaining({
    workflowId: 'post_' + post.postId, signal: 'poke', workflowIdConflictPolicy: 'USE_EXISTING', args: [post],
  }));
});

it('replaces a run that can’t be told about the new date, and leaves ours', async () => {
  describeRun.mockResolvedValue({ type: 'postWorkflowV113', status: { name: 'RUNNING' } });
  keepStarting(temporal, posts, run(), true);
  await minutes(1);
  expect(terminate).toHaveBeenCalledTimes(1);
  describeRun.mockResolvedValue({ type: POST_WORKFLOW, status: { name: 'RUNNING' } });
  keepStarting(temporal, posts, run(), true);
  await minutes(1);
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(signalWithStart).toHaveBeenCalledTimes(2);
});

it.each([{ state: 'DRAFT' }, { state: 'PUBLISHED' }, null])('starts nothing for a post that is now %j', async (state) => {
  getPostState.mockResolvedValue(state);
  keepStarting(temporal, posts, run(), true);
  await minutes(60);
  expect(signalWithStart).not.toHaveBeenCalled();
});

it('keeps one timer for a post saved twice, and stops after about an hour', async () => {
  signalWithStart.mockRejectedValue(new Error('unavailable'));
  const post = run();
  keepStarting(temporal, posts, post, true);
  keepStarting(temporal, posts, post, true);
  await minutes(0.25);
  expect(signalWithStart).toHaveBeenCalledTimes(1);
  await minutes(180);
  const tries = signalWithStart.mock.calls.length;
  await minutes(180);
  expect(signalWithStart).toHaveBeenCalledTimes(tries);
});

it('forgets the last send once before it starts, when that failed too', async () => {
  clearSends.mockRejectedValueOnce(new Error('database unavailable'));
  signalWithStart.mockRejectedValueOnce(new Error('unavailable'));
  const post = run();
  keepStarting(temporal, posts, post, false);
  await minutes(60);
  expect(clearSends.mock.calls).toEqual([['org', post.postId], ['org', post.postId]]);
  expect(signalWithStart).toHaveBeenCalledTimes(2);
});
