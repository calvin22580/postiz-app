// OURS (2026-12-22): a post saved while the scheduler can't be reached.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkflowNotFoundError } from '@temporalio/client';
import { endRepeats, keepStarting, pokeRepeat } from './post.run';
import { POST_WORKFLOW } from './send.outcome';

const describeRun = vi.fn();
const terminate = vi.fn();
const signalWithStart = vi.fn();
const list = vi.fn();
const getHandle = vi.fn();
const temporal = { client: { getRawClient: () => ({ workflow: { getHandle, list, signalWithStart } }) } } as any;
const getPostState = vi.fn();
const clearSends = vi.fn();
const canEndRuns = vi.fn();
const posts = { getPostState, clearSends, canEndRuns };
let id = 0;
const run = () => ({ taskQueue: 'facebook', postId: 'post' + ++id, organizationId: 'org' });
const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60 * 1000);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getHandle.mockReturnValue({ describe: describeRun, terminate });
  terminate.mockResolvedValue(undefined);
  list.mockReturnValue([]);
  describeRun.mockRejectedValue(new WorkflowNotFoundError('none', 'post', undefined));
  getPostState.mockResolvedValue({ state: 'QUEUE' });
  canEndRuns.mockResolvedValue(true);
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

it('lets a run that is sending the post finish first', async () => {
  canEndRuns.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('database unavailable'));
  describeRun.mockResolvedValue({ type: 'postWorkflowV113', status: { name: 'RUNNING' } });
  const post = run();
  keepStarting(temporal, posts, post, true);
  await minutes(0.8);
  expect(canEndRuns.mock.calls).toEqual([['org', post.postId], ['org', post.postId]]);
  expect(terminate).not.toHaveBeenCalled();
  await minutes(60);
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(signalWithStart).toHaveBeenCalledTimes(1);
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

it('ends the series a repeating post had before it was saved again, and no other run', async () => {
  const post = run();
  const ids = [`post_${post.postId}`, `post_${post.postId}_later`, `post_${post.postId}_gone`, 'post_other_later'];
  list.mockReturnValue(ids.map((workflowId) => ({ workflowId })));
  terminate.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new WorkflowNotFoundError('none', 'post', undefined));
  await endRepeats(temporal, post.postId);
  expect(list).toHaveBeenCalledWith({ query: `postId="${post.postId}" AND ExecutionStatus="Running"` });
  expect(getHandle.mock.calls).toEqual([[ids[1]], [ids[2]]]);
  // and before the new one starts
  terminate.mockRejectedValueOnce(new Error('unavailable'));
  keepStarting(temporal, posts, post, true);
  await minutes(0.25);
  expect(signalWithStart).not.toHaveBeenCalled();
  await minutes(1);
  expect(signalWithStart).toHaveBeenCalledTimes(1);
});

it('tells every run of ours that a repeating post was moved, and never fails the save', async () => {
  const signal = vi.fn().mockRejectedValueOnce(new WorkflowNotFoundError('just ended', 'post', undefined)).mockResolvedValue(undefined);
  getHandle.mockReturnValue({ signal });
  list.mockReturnValue([
    { workflowId: 'post_a', type: POST_WORKFLOW }, { workflowId: 'post_a_old', type: 'postWorkflowV113' }, { workflowId: 'post_a_x', type: 'oursPostWorkflowV1' },
  ]);
  await pokeRepeat(temporal, 'a');
  expect(getHandle.mock.calls).toEqual([['post_a'], ['post_a_x']]);
  expect(signal.mock.calls).toEqual([['poke'], ['poke']]);
  list.mockImplementation(() => { throw new Error('unavailable'); });
  await expect(pokeRepeat(temporal, 'a')).resolves.toBeUndefined();
});
