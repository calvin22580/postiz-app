// OURS (2026-12-22): a post is never published twice, whatever happens to the
// answer, the worker or the database in between.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationFailure } from '@temporalio/common';

const activity = vi.hoisted(() => ({ context: undefined as any }));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(),
  Context: { current: () => { if (!activity.context) throw new Error('no context'); return activity.context; } },
}));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: async () => {} }));

import { clearSends, currentSend, dispatching, recordSent, refuseWhileSending, sendOnce } from './post.send';
import { sendingFetch, sendingUpload } from './send.rules';
import { sendStore } from './send.test.store';
import { POST_WORKFLOW } from './send.outcome';

const HOUR = 60 * 60 * 1000;
const start = (runId = 'run', workflowType = POST_WORKFLOW, workflowId = 'post_root') => {
  activity.context = { info: { workflowExecution: { workflowId, runId }, workflowType } };
};
const root = () => ({
  id: 'root', organizationId: 'org', parentPostId: null, deletedAt: null as Date | null, state: 'QUEUE', group: 'g',
  publishDate: new Date(Date.now() - 1000), intervalInDays: null as number | null,
});
const comment = () => ({ ...root(), id: 'comment', parentPostId: 'root' });

const feed = 'https://platform.example/page/feed';
const photo = 'https://platform.example/page/photos';
const provider = {
  identifier: 'example',
  sending: {
    publishes: (url: string) => url.endsWith('/feed'),
    busy: (body: string) => body.includes('slow down'),
  },
  handleErrors: (body: string) => body.includes('not allowed') ? { type: 'bad-body' } : undefined,
};
const plain = { identifier: 'plain' };
const ok = (id = 'live') => new Response(JSON.stringify({ id }));
const web = vi.fn();

let db: ReturnType<typeof sendStore>;
const state = (postId = 'root') => db.sends.find(row => row.postId === postId)?.state;
// what a provider does in post()
const publish = async () => {
  const response = await sendingFetch(provider)(feed, { method: 'POST' });
  if (!response.ok) throw ApplicationFailure.create({ message: 'Not allowed', type: 'bad_body', nonRetryable: true });
  const { id } = await response.json();
  return [{ id: 'root', postId: id, releaseURL: 'https://platform.example/' + id, status: 'success' }];
};
const send = (run: () => Promise<any> = publish, step: Parameters<typeof sendOnce>[3] = 'post', by: any = provider, post: any = { id: 'root', group: 'g' }) =>
  sendOnce(db as any, by, 'org', step, step === 'finish' ? undefined : post, run);
const outcome = (promise: Promise<unknown>) => promise.then(() => 'sent', err => err.details?.[0]?.outcome ?? err.message);

beforeEach(() => {
  db = sendStore([root(), comment()]);
  web.mockReset().mockImplementation(async () => ok());
  vi.stubGlobal('fetch', web);
  start();
});

it('sends once, and gives any later run the same result without asking the platform', async () => {
  const [first] = await send();
  expect(first).toMatchObject({ postId: 'live', status: 'success' });
  expect(state()).toBe('SENT');
  start('another run');
  expect(await send()).toMatchObject([{ id: 'root', postId: 'live', releaseURL: 'https://platform.example/live', status: 'success' }]);
  expect(web).toHaveBeenCalledTimes(1);
});

describe('an answer that leaves it open', () => {
  it.each([
    ['is lost', async () => { throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } }); }],
    ['is an error page', async () => new Response('<html>', { status: 200 })],
    ['is a 500', async () => new Response('{"error":{"message":"unknown"}}', { status: 500 })],
    ['is a 503', async () => new Response('{"error":{"message":"unavailable"}}', { status: 503 })],
    ['is a 504', async () => new Response('', { status: 504 })],
  ])('that %s is never followed by a second post', async (_, answer) => {
    web.mockImplementation(answer);
    expect(await outcome(send())).toBe('unconfirmed');
    expect(state()).toBe('UNCONFIRMED');
    web.mockImplementation(async () => ok());
    // the same run, a new run and the hourly search
    for (const run of ['run', 'next', 'sweep']) {
      start(run);
      expect(await outcome(send())).toBe('unconfirmed');
    }
    expect(web).toHaveBeenCalledTimes(1);
  });

  it('is named to the frozen workflows as a refusal they stop at, with the advice to look first', async () => {
    start('run', 'postWorkflowV113');
    web.mockRejectedValue(new TypeError('fetch failed'));
    await expect(send()).rejects.toMatchObject({
      type: 'bad_body', nonRetryable: true, message: expect.stringContaining('Check Example first'),
    });
  });
});

describe('a platform that surely did not take the post', () => {
  it('is asked again when it is too busy, up to three times', async () => {
    web.mockImplementation(async () => new Response('{"error":"slow down"}', { status: 400 }));
    expect(await outcome(send())).toBe('busy');
    expect(web).toHaveBeenCalledTimes(3);
    expect(state()).toBe('PREPARING');
    web.mockImplementation(async () => ok());
    expect(await outcome(send())).toBe('sent');
  });

  it('is asked again when no connection was made', async () => {
    web.mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }));
    expect(await outcome(send())).toBe('sent');
    expect(web).toHaveBeenCalledTimes(2);
  });

  it('keeps its own reason for a refusal, and may be tried again by the owner', async () => {
    web.mockImplementation(async () => new Response('{"error":"not allowed"}', { status: 400 }));
    await expect(send()).rejects.toMatchObject({ type: 'bad_body', message: 'Not allowed' });
    expect(web).toHaveBeenCalledTimes(1);
    expect(state()).toBe('PREPARING');
  });

  it('stops the frozen workflows, which would repeat at once', async () => {
    start('run', 'postWorkflowV113');
    web.mockImplementation(async () => new Response('', { status: 429 }));
    await expect(send()).rejects.toMatchObject({ type: 'bad_body', message: expect.stringContaining('too busy') });
  });

  it('repeats a request that does not publish after a server error', async () => {
    web.mockResolvedValueOnce(new Response('', { status: 500 }));
    await send(async () => {
      expect((await sendingFetch(provider)(photo, { method: 'POST' })).ok).toBe(true);
      expect(state()).toBe('PREPARING');
      return publish();
    });
    expect(web.mock.calls.map(([url]) => url)).toEqual([photo, photo, feed]);
  });
});

describe('a worker that stopped halfway', () => {
  const dies = (by: any = provider) => new Promise<void>(resolve => {
    void send(async () => { await currentSend()!.claim(); resolve(); return new Promise(() => {}); }, 'post', by);
  });

  it('never sends again once the platform was asked', async () => {
    await dies();
    expect(await outcome(send())).toBe('unconfirmed');
    expect(web).not.toHaveBeenCalled();
  });

  it('makes a new run wait for the one still sending, then leaves it to the owner', async () => {
    await dies();
    start('sweep');
    expect(await outcome(send())).toBe('busy');
    db.sends[0].updatedAt = new Date(Date.now() - HOUR);
    expect(await outcome(send())).toBe('unconfirmed');
    expect(web).not.toHaveBeenCalled();
  });

  it('sends the post when the platform was not asked yet', async () => {
    void send(() => new Promise(() => {}));
    await vi.waitFor(() => expect(state()).toBe('PREPARING'));
    expect(await outcome(send())).toBe('sent');
  });

  it('lets only one of two runs publish', async () => {
    let slow!: () => void;
    const first = send(async () => { await new Promise<void>(resolve => { slow = resolve; }); return publish(); });
    const context = activity.context;
    await vi.waitFor(() => expect(slow).toBeTruthy());
    start('replacement');
    expect(await outcome(send())).toBe('sent');
    activity.context = context;
    slow();
    expect(await outcome(first)).toBe('withdrawn');
    expect(web).toHaveBeenCalledTimes(1);
  });
});

it('keeps the result when the database is away after the platform took the post', async () => {
  const { updateMany } = db.oursPostSend;
  db.oursPostSend.updateMany = async (args: any) => {
    if (args.data.state === 'SENT') throw new Error('database unavailable');
    return updateMany(args);
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await send()).toMatchObject([{ postId: 'live' }]);
  db.oursPostSend.updateMany = updateMany;
  // the workflow writes the result later
  await recordSent(db as any, 'root', 'live', 'https://platform.example/live');
  start('sweep');
  expect(await send()).toMatchObject([{ postId: 'live' }]);
  expect(web).toHaveBeenCalledTimes(1);
});

describe('a post the owner changed at the last moment', () => {
  it.each([
    ['deleted', { deletedAt: new Date() }],
    ['put back to draft', { state: 'DRAFT' }],
    ['moved to a later time', { publishDate: new Date(Date.now() + HOUR) }],
    ['edited', { group: 'edited' }],
    ['published by another run', { state: 'PUBLISHED' }],
  ])('is not sent after it was %s', async (_, change) => {
    expect(await outcome(send(async () => { Object.assign(db.posts[0], change); return publish(); }))).toBe('withdrawn');
    expect(web).not.toHaveBeenCalled();
    expect(state()).toBe('PREPARING');
  });

  it('is sent when it is a repeat, also after a failure', async () => {
    Object.assign(db.posts[0], { state: 'ERROR', intervalInDays: 7 });
    expect(await outcome(send())).toBe('sent');
  });
});

describe('a provider that does not say which request publishes', () => {
  const live = async () => { await dispatching(); web(); return [{ id: 'root', postId: 'live', releaseURL: '', status: 'success' }]; };

  it('is never called twice after an unknown failure', async () => {
    const fails = async () => { await dispatching(); web(); throw new Error('socket hang up'); };
    expect(await outcome(send(fails, 'post', plain))).toBe('unconfirmed');
    expect(await outcome(send(live, 'post', plain))).toBe('unconfirmed');
    expect(web).toHaveBeenCalledTimes(1);
  });

  it('is called again when what failed came before it', async () => {
    expect(await outcome(send(async () => { throw new Error('database unavailable'); }, 'post', plain))).toBe('database unavailable');
    expect(await outcome(send(live, 'post', plain))).toBe('sent');
  });

  it('prepares without publishing, and looks for its own unfinished publish', async () => {
    const pending = async () => [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }];
    await send(pending, 'prepare', plain);
    expect(state()).toBe('PREPARING');
    expect(await outcome(send(async () => { await dispatching(); throw new Error('timeout'); }, 'finish', plain))).toBe('timeout');
    expect(await outcome(send(async () => { await dispatching(); return { status: 'completed', postId: 'live', releaseURL: '' }; }, 'finish', plain))).toBe('sent');
    expect(state()).toBe('SENT');
  });
});

describe('a post published in parts', () => {
  const part = (status: string) => async () => { await publish(); return status === 'pending' ? { status, pendingData: {} } : { status, postId: 'live', releaseURL: '' }; };

  it('carries on with the next part, but never repeats one that was cut off', async () => {
    await send(async () => [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }], 'prepare');
    await send(part('pending'), 'finish');
    expect(state()).toBe('PROCESSING');
    void send(async () => { await currentSend()!.claim(); return new Promise(() => {}); }, 'finish');
    await vi.waitFor(() => expect(state()).toBe('SENDING'));
    expect(await outcome(send(part('completed'), 'finish'))).toBe('unconfirmed');
    expect(web).toHaveBeenCalledTimes(1);
  });
});

it('keeps comments apart from their post', async () => {
  await send();
  web.mockImplementation(async () => new Response('{"error":"not allowed"}', { status: 400 }));
  await expect(send(publish, 'comment', provider, { id: 'comment', group: 'g' })).rejects.toMatchObject({ type: 'bad_body' });
  expect(state('root')).toBe('SENT');
  expect(state('comment')).toBe('PREPARING');
});

it('finds the post of a repeat run by its name', async () => {
  start('run', POST_WORKFLOW, 'post_root_AbCdEfGhIj');
  await send(publish, 'comment', provider, { id: 'comment', group: 'g' });
  expect(db.sends[0]).toMatchObject({ rootId: 'root', postId: 'comment', workflowId: 'post_root_AbCdEfGhIj' });
});

describe('an upload that is the post itself', () => {
  const uploads = { ...provider, sending: { ...provider.sending, uploads: true } };
  const upload = (fails: unknown) => {
    const run = vi.fn(async () => { if (fails) throw fails; return { id: 'live' }; });
    return [run, send(async () => {
      const { id } = await sendingUpload(uploads, run)();
      return [{ id: 'root', postId: id, releaseURL: '', status: 'success' }];
    }, 'post', uploads)] as const;
  };

  it('is repeated only when the platform turned it away', async () => {
    const [busy, first] = upload({ response: { status: 429, data: '' } });
    expect(await outcome(first)).toBe('busy');
    expect(busy).toHaveBeenCalledTimes(3);
    const [lost, second] = upload({ code: 'ECONNRESET' });
    expect(await outcome(second)).toBe('unconfirmed');
    expect(lost).toHaveBeenCalledTimes(1);
  });
});

describe('the owner’s changes', () => {
  const refused = () => refuseWhileSending(db as any, 'org', { id: 'root' }).then(() => false, err => err.getResponse());

  it('are refused only while the post is going out', async () => {
    expect(await refused()).toBe(false);
    await send(async () => {
      expect(await refused()).toBe(false);
      await currentSend()!.claim();
      expect(await refused()).toMatchObject({ statusCode: 400, postSending: true, calendarRefused: true });
      return publish();
    });
    // sent, but the calendar still shows it as scheduled
    expect(await refused()).toMatchObject({ postSending: true });
    db.posts[0].state = 'PUBLISHED';
    expect(await refused()).toBe(false);
  });

  it('are not blocked for good by a worker that stopped', async () => {
    await send(async () => { await currentSend()!.claim(); return []; });
    expect(await refused()).toMatchObject({ postSending: true });
    db.sends[0].updatedAt = new Date(Date.now() - HOUR);
    expect(await refused()).toBe(false);
  });

  it('never cross to another organisation', async () => {
    await send(async () => { await currentSend()!.claim(); return []; });
    await expect(refuseWhileSending(db as any, 'other', { id: 'root' })).resolves.toBeUndefined();
    await clearSends(db as any, 'other', 'root');
    expect(db.sends).toHaveLength(1);
  });

  it('let a post they save again go out again', async () => {
    web.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await outcome(send())).toBe('unconfirmed');
    await clearSends(db as any, 'org', 'root');
    start('saved again');
    expect(await outcome(send())).toBe('sent');
    expect(web).toHaveBeenCalledTimes(2);
  });
});
