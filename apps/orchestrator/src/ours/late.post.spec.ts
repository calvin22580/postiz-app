// OURS (2026-12-22): posts found late, notices that name the post, and
// failures reported by the frozen workflows for a post that went out.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const activity = vi.hoisted(() => ({ info: { workflowExecution: { workflowId: 'post_root', runId: 'run' }, workflowType: 'postWorkflowV113' } }));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(), Context: { current: () => activity },
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));

import { missedMessage, POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { sendStore } from '@gitroom/nestjs-libraries/ours/publishing/send.test.store';
import { nameThePost, runNotice } from './delivery.notice';
import { SandboxProvider } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.provider';
import { recordRunFailure } from './failed.comment';
import { holdBackForgotten, keepSearching, leaveUnsent } from './late.post';

const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
const post = (change: object = {}): any => ({
  id: 'root', organizationId: 'org', parentPostId: null, deletedAt: null, state: 'QUEUE', content: '<p>Hello</p>',
  publishDate: ago(0), updatedAt: ago(48), intervalInDays: null, ...change,
});
const posts = { changeState: vi.fn(), updatePost: vi.fn(), getPostState: vi.fn() };
const notifications = { inAppNotification: vi.fn() };
let db: ReturnType<typeof sendStore>;
const left = (change: object) => {
  const row = post(change);
  db.posts.splice(0, db.posts.length, row);
  return leaveUnsent(db as any, notifications as any, { ...row, integration: { providerIdentifier: 'example' } });
};
const asked = (state: string, postId = 'root') => ({
  workflowId: 'post_' + postId, rootId: postId, postId, organizationId: 'org', state, releaseId: 'live', releaseURL: 'url',
});

beforeEach(() => {
  vi.resetAllMocks();
  db = sendStore([]);
  activity.info.workflowType = 'postWorkflowV113';
});

describe('a run that wakes', () => {
  it('sends a post that is on time, or up to two hours late', async () => {
    expect(await left({})).toBe(false);
    expect(await left({ publishDate: ago(1.9) })).toBe(false);
    expect(notifications.inAppNotification).not.toHaveBeenCalled();
  });

  it('leaves a post the owner moved to a later time', async () => {
    expect(await left({ publishDate: ago(-1) })).toBe(true);
    expect(db.posts[0].state).toBe('QUEUE');
  });

  it('holds back a later one and tells the owner which post it was', async () => {
    expect(await left({ publishDate: ago(3) })).toBe(true);
    expect(db.posts[0]).toMatchObject({ state: 'ERROR', error: missedMessage });
    expect(db.failures).toEqual([{ message: missedMessage, organizationId: 'org', platform: 'example', postId: 'root' }]);
    expect(notifications.inAppNotification).toHaveBeenCalledExactlyOnceWith(
      'org', 'Your post didn’t go out', `${missedMessage} The post: “Hello”`, true, false, 'fail'
    );
  });

  it('goes on with one the platform was asked about before the outage, to read how that ended', async () => {
    for (const state of ['SENT', 'SENDING', 'PROCESSING', 'UNCONFIRMED']) {
      db.sends = [asked(state)];
      expect(await left({ publishDate: ago(3) })).toBe(false);
    }
    expect(notifications.inAppNotification).not.toHaveBeenCalled();
    db.sends = [asked('PREPARING')];
    expect(await left({ publishDate: ago(3) })).toBe(true);
  });

  it('is told again when the notice could not be saved, before the post is marked', async () => {
    notifications.inAppNotification.mockRejectedValue(new Error('database unavailable'));
    await expect(left({ publishDate: ago(3) })).rejects.toThrow('unavailable');
    expect(db.posts[0].state).toBe('QUEUE');
  });

  it('keeps what the owner saves while they are being told', async () => {
    const later = { publishDate: ago(-24), updatedAt: ago(0) };
    notifications.inAppNotification.mockImplementation(async () => { Object.assign(db.posts[0], later); });
    // the frozen workflows stop, ours reads it again
    expect(await left({ publishDate: ago(3) })).toBe(true);
    activity.info.workflowType = POST_WORKFLOW;
    await expect(left({ publishDate: ago(3) })).rejects.toThrow('was changed');
    expect(db.posts[0]).toMatchObject({ state: 'QUEUE', ...later });
    expect(db.failures).toEqual([]);
  });

  it('sends a post the owner only just saved with an old date, and leaves repeats to their next date', async () => {
    expect(await left({ publishDate: ago(30), updatedAt: ago(0) })).toBe(false);
    expect(await left({ publishDate: ago(30), intervalInDays: 7 })).toBe(false);
  });

  it('carries a failed repeat on in our workflow only', async () => {
    const failed = { state: 'ERROR', intervalInDays: 7 };
    expect(await left(failed)).toBe(true);
    activity.info.workflowType = POST_WORKFLOW;
    expect(await left(failed)).toBe(false);
    expect(await left({ state: 'ERROR' })).toBe(true);
    expect(await left({ state: 'DRAFT', intervalInDays: 7 })).toBe(true);
  });
});

it('the hourly search tells the owner about a post it can no longer reach, once', async () => {
  const integration = { providerIdentifier: 'example' };
  const rows = [
    post({ publishDate: ago(72), integration }), post({ id: 'saved', publishDate: ago(72), updatedAt: ago(1), integration }),
    post({ id: 'live', publishDate: ago(72), integration }), post({ id: 'unclear', publishDate: ago(72), integration }),
  ];
  db.posts.push(...rows);
  db.post.findMany = async () => rows.map(row => ({ ...row }));
  db.sends = [asked('SENT', 'live'), asked('SENDING', 'unclear')];
  await holdBackForgotten(db as any, notifications as any);
  expect(rows.map(({ state, error }) => [state, error])).toEqual([
    ['ERROR', missedMessage], ['QUEUE', undefined], ['PUBLISHED', undefined], ['ERROR', 'Could not confirm the post status'],
  ]);
  expect(rows[2]).toMatchObject({ releaseId: 'live', releaseURL: 'url', publishedAt: expect.any(Date) });
  expect(notifications.inAppNotification.mock.calls.map(([, subject, message]) => [subject, message])).toEqual([
    ['Your post didn’t go out', expect.stringContaining('didn’t send it late')],
    ['Check your post', expect.stringContaining('may already be live')],
  ]);
});

describe('the hourly search', () => {
  it('leaves a new date the owner saves while the search runs, also on a post that went out', async () => {
    const integration = { providerIdentifier: 'example' };
    const rows = ['live', 'missed'].map(id => post({ id, publishDate: ago(72), integration }));
    const later = { publishDate: ago(-24), updatedAt: ago(0) };
    db.posts.push(...rows.map(row => ({ ...row, ...later })));
    db.post.findMany = async () => rows;
    db.sends = [asked('SENT', 'live')];
    await holdBackForgotten(db as any, notifications as any);
    for (const row of db.posts) expect(row).toMatchObject({ state: 'QUEUE', ...later });
    // They are told all the same, so the words fit both posts.
    expect(notifications.inAppNotification).toHaveBeenCalledExactlyOnceWith(
      'org', 'Your post didn’t go out', expect.stringContaining('If you haven’t already, choose a new time'), true, false, 'fail'
    );
  });

  it('goes on after a post it can’t handle', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const rows = ['bad', 'good'].map(id => post({ id, publishDate: ago(72), updatedAt: ago(72), integration: { providerIdentifier: 'example' } }));
    db.posts.push(...rows);
    db.post.findMany = async () => rows.map(row => ({ ...row }));
    notifications.inAppNotification.mockRejectedValueOnce(new Error('unexpected'));
    await holdBackForgotten(db as any, notifications as any);
    expect(rows.map(({ state }) => state)).toEqual(['QUEUE', 'ERROR']);
  });

  it('is tried three times in an outage, and never ends', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const search = vi.fn().mockRejectedValue(new Error('database unavailable'));
    for (const attempt of [1, 2]) {
      Object.assign(activity.info, { attempt: attempt });
      await expect(keepSearching(search)).rejects.toThrow('database unavailable');
    }
    Object.assign(activity.info, { attempt: 3 });
    await expect(keepSearching(search)).resolves.toBeUndefined();
  });
});

describe('a notice', () => {
  it('names the post in plain characters', () => {
    expect(nameThePost('Failed.', '<p>Tom &amp; Jo’s <b>"best"</b></p><p>bread</p>')).toBe('Failed. The post: “Tom Jo’s best bread”');
    expect(nameThePost('Failed.', '&lt;img src=x&gt; <img src=x>')).not.toMatch(/[<>&]/);
    expect(nameThePost('Failed.', 'a'.repeat(200))).toBe(`Failed. The post: “${'a'.repeat(60)}…”`);
    for (const nothing of ['', '<p></p>', null, undefined]) expect(nameThePost('Failed.', nothing)).toBe('Failed.');
  });

  it('is found through the run, and still sent when the post can’t be read', async () => {
    const db = sendStore([post()]);
    const notice = (type: string) => runNotice(db as any, 'org', 'Subject', 'Failed.', type);
    expect(await notice('fail')).toEqual({ subject: 'Subject', message: 'Failed. The post: “Hello”' });
    expect(await notice('success')).toEqual({ subject: 'Subject', message: 'Failed.' });
    db.post.findFirst = async () => { throw new Error('database unavailable'); };
    expect(await notice('fail')).toEqual({ subject: 'Subject', message: 'Failed.' });
  });

  // QA R21-004
  it('after a post went out, takes the channel’s own wording when it has one', async () => {
    const row = { id: 'root', releaseURL: 'https://app/sandbox/root', integration: { providerIdentifier: 'sandbox' } };
    const db = { post: { findFirst: vi.fn(async ({ where }: any) => (where.organizationId === 'org' ? row : null)) } };
    const channels: Record<string, unknown> = {
      sandbox: new SandboxProvider(),
      example: {},
    };
    const sent = 'Your post has been published on Sandbox';
    const notice = (subject = sent, org = 'org') =>
      runNotice(db as any, org, subject, `${subject} at https://app/sandbox/root`, 'success', (id) => channels[id]);
    expect(await notice()).toEqual({
      subject: 'Sandbox test recorded',
      message: 'Your test post was recorded on Sandbox. Nothing was published to a real account. See the test receipt at https://app/sandbox/root',
    });
    // another success notice, another business, a channel without its own wording
    expect((await notice('Subject')).subject).toBe('Subject');
    expect((await notice(sent, 'other')).subject).toBe(sent);
    row.integration.providerIdentifier = 'example';
    expect((await notice()).subject).toBe(sent);
    // no lookup passed, or the post can't be read: upstream's notice
    expect((await runNotice(db as any, 'org', sent, 'm', 'success')).subject).toBe(sent);
    row.integration.providerIdentifier = 'sandbox';
    db.post.findFirst.mockRejectedValue(new Error('database unavailable'));
    expect((await notice()).subject).toBe(sent);
  });
});

describe('a failure the workflow reports against the first post', () => {
  const thread = [post(), post({ id: 'one', parentPostId: 'root' }), post({ id: 'two', parentPostId: 'root' })];
  const send = (postId: string, state: string) => ({ workflowId: 'post_root', postId, organizationId: 'org', state, releaseId: 'live', releaseURL: 'url' });
  const report = (sends: object[], err: any, state = 'PUBLISHED') => {
    const db = sendStore(thread);
    db.sends.push(...sends as any);
    posts.getPostState.mockResolvedValue({ state, organizationId: 'org' });
    return recordRunFailure(db as any, posts as any, 'root', err, thread).then(done => ({ done, db }));
  };
  const comment = { activityType: 'postComment', cause: { type: 'bad_body' } };

  it('marks only the comments that did not go out when the post did', async () => {
    const { done } = await report([send('root', 'SENT'), send('one', 'SENT'), send('two', 'PREPARING')], comment);
    expect(done).toBe(true);
    expect(posts.changeState).toHaveBeenCalledExactlyOnceWith('two', 'ERROR', comment, [thread[2]]);
    expect(posts.updatePost).not.toHaveBeenCalled();
  });

  it('puts the live post right when its result was never written', async () => {
    const { done } = await report([send('root', 'SENT')], { activityType: 'updatePost' }, 'QUEUE');
    expect(done).toBe(true);
    expect(posts.updatePost).toHaveBeenCalledExactlyOnceWith('root', 'live', 'url');
  });

  it('is left as it is when the post did not go out, and settles the record', async () => {
    const { done, db } = await report([send('root', 'SENDING')], { activityType: 'postSocialPending' });
    expect(done).toBe(false);
    expect(db.sends[0].state).toBe('UNCONFIRMED');
    expect((await report([], 'No Post')).done).toBe(false);
  });

  it('never reads the record of another organisation, or of a post that is gone', async () => {
    const other = await report([{ ...send('root', 'SENDING'), organizationId: 'other' }], { activityType: 'postSocialPending' });
    expect(other.db.sends[0].state).toBe('SENDING');
    posts.getPostState.mockResolvedValue(null);
    expect(await recordRunFailure(other.db as any, posts as any, 'root', comment, thread)).toBe(false);
  });

  it('is shown on a live post the platform refused a part of', async () => {
    expect((await report([send('root', 'SENT')], { activityType: 'finalizePost', cause: { type: 'bad_body' } })).done).toBe(false);
  });
});
