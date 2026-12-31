// OURS (2026-12-22): a post is never published twice, whatever happens to the
// answer, the worker or the database in between.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationFailure } from '@temporalio/common';
import { Prisma } from '@prisma/client';

const activity = vi.hoisted(() => ({ context: undefined as any }));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(),
  Context: { current: () => { if (!activity.context) throw new Error('no context'); return activity.context; } },
}));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: async () => {} }));

import {
  asOneStep, canEndRuns, clearSends, currentSend, dispatching, partSent, recordSent, refuseWhileSending, sendOnce, sendUnrecorded, whileProcessing,
} from './post.send';
import { LostAnswer } from './send.errors';
import { sendingFetch, sendingUpload } from './send.rules';
import { sendStore } from './send.test.store';
import { POST_WORKFLOW } from './send.outcome';

const HOUR = 60 * 60 * 1000;
const start = (runId = 'run', workflowType = POST_WORKFLOW, workflowId = 'post_root') => {
  activity.context = { info: { workflowExecution: { workflowId, runId }, workflowType } };
};
const root = () => ({
  id: 'root', organizationId: 'org', parentPostId: null, deletedAt: null as Date | null, state: 'QUEUE', group: 'g',
  publishDate: new Date(Date.now() - 1000), intervalInDays: null as number | null, updatedAt: new Date(0),
});
const comment = () => ({ ...root(), id: 'comment', parentPostId: 'root' });

const feed = 'https://platform.example/page/feed';
const photo = 'https://platform.example/page/photos';
const provider = {
  identifier: 'example',
  sending: {
    publishes: (url: string) => url.endsWith('/feed'),
    busy: (body: string) => body.includes('slow down'),
    unsure: (body: string) => body.includes('unknown'),
  },
  handleErrors: (body: string) => body.includes('not allowed') ? { type: 'bad-body' }
    : body.includes('not ready') || body.includes('unknown') ? { type: 'retry' } : undefined,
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
    ['is a 400 that doesn’t know', async () => new Response('{"error":{"message":"unknown"}}', { status: 400 })],
    ['is a 503', async () => new Response('{"error":{"message":"unavailable"}}', { status: 503 })],
    ['is a 500 with a reason we know', async () => new Response('{"error":"not allowed"}', { status: 500 })],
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

  it('is asked again when it is not ready yet', async () => {
    web.mockResolvedValueOnce(new Response('{"error":"not ready"}', { status: 400 }));
    expect(await outcome(send())).toBe('sent');
    expect(web).toHaveBeenCalledTimes(2);
  });

  it('is believed when it confirms the post in a header', async () => {
    web.mockImplementation(async () => new Response('', { status: 201, headers: { 'x-id': 'live' } }));
    const by = { ...provider, sending: { ...provider.sending, confirms: ({ headers }: Response) => headers.has('x-id') } };
    await send(async () => {
      expect((await sendingFetch(by)(feed, { method: 'POST' })).headers.get('x-id')).toBe('live');
      return [{ id: 'root', postId: 'live', releaseURL: '', status: 'success' }];
    }, 'post', by);
    expect(state()).toBe('SENT');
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

  it('is waited for by every version of our workflow', async () => {
    web.mockImplementation(async () => new Response('', { status: 429 }));
    for (const version of ['oursPostWorkflowV1', 'oursPostWorkflowV2']) {
      start('run', version);
      await expect(send()).rejects.toMatchObject({ type: 'platform_busy' });
    }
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

describe('a database that fails between the claim and the request', () => {
  // the last look at the post, before the platform is asked
  const failOnce = () => {
    const { findMany } = db.post;
    db.post.findMany = async () => { db.post.findMany = findMany; throw new Error('database unavailable'); };
  };

  it('leaves a post that can be sent later', async () => {
    failOnce();
    expect(await outcome(send())).toBe('database unavailable');
    expect(web).not.toHaveBeenCalled();
    expect(state()).toBe('PREPARING');
    expect(await outcome(send())).toBe('sent');
    expect(web).toHaveBeenCalledTimes(1);
  });

  it('leaves the next part of a post to be sent later', async () => {
    await send(async () => { await publish(); return { status: 'pending', pendingData: {} }; }, 'finish');
    failOnce();
    expect(await outcome(send(publish, 'finish'))).toBe('database unavailable');
    expect(state()).toBe('PARTLY');
    expect(await outcome(send(publish, 'finish'))).toBe('sent');
    expect(web).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['is sent later when the record can be put back after a while', 4, 'sent', 1],
    ['is left to the owner when the record can’t be put back', 6, 'unconfirmed', 0],
  ])('%s', async (_, away, result, asked) => {
    failOnce();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { updateMany } = db.oursPostSend;
    db.oursPostSend.updateMany = async (args: any) => {
      if (args.data.state === 'PREPARING' && away-- > 0) throw new Error('database unavailable');
      return updateMany(args);
    };
    expect(await outcome(send())).toBe('database unavailable');
    expect(web).not.toHaveBeenCalled();
    expect(await outcome(send())).toBe(result);
    expect(web).toHaveBeenCalledTimes(asked);
  }, 15000);

  // the answer to the first try was lost, and a new activity sends meanwhile
  it('never takes back what a later activity of the same run is sending', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { $transaction } = db;
    let later: Promise<unknown> | undefined;
    db.$transaction = async (run) => {
      await $transaction(run);
      db.$transaction = $transaction;
      await new Promise((resolve) => setTimeout(resolve, 5));
      const first = activity.context;
      start();
      later = send();
      await vi.waitFor(() => expect(web).toHaveBeenCalledTimes(2));
      activity.context = first;
      throw new Error('connection closed');
    };
    let answer = () => {};
    web.mockImplementationOnce(async () => new Response('{"error":"slow down"}', { status: 400 }))
      .mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve(ok()); }));
    expect(await outcome(send())).toBe('withdrawn');
    expect(state()).toBe('SENDING');
    answer();
    expect(await later).toMatchObject([{ postId: 'live' }]);
    expect(state()).toBe('SENT');
    expect(web).toHaveBeenCalledTimes(2);
  }, 15000);
});

describe('a post the platform gave no id for', () => {
  const unnamed = async () => { await publish(); return [{ id: 'root', postId: '', releaseURL: '', status: 'success' }]; };

  it('comes with a note for the owner, also when it is read from the record', async () => {
    const note = 'Example published this but didn’t give us its ID, so it may have no link here, and any comments weren’t posted.';
    expect(await send(unnamed)).toMatchObject([{ postId: '', note }]);
    expect(state()).toBe('SENT');
    expect(await send(unnamed)).toMatchObject([{ postId: '', note }]);
    expect(await send(unnamed, 'finish')).toMatchObject({ status: 'completed', note });
    expect(web).toHaveBeenCalledTimes(1);
  });

  it('keeps the provider’s own note, and one with an id gets none', async () => {
    expect(await send(async () => [{ ...(await unnamed())[0], note: 'Look in the group' }])).toMatchObject([{ note: 'Look in the group' }]);
    db.sends.length = 0;
    expect((await send())[0]).not.toHaveProperty('note');
    db.sends.length = 0;
    expect((await send(async () => [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }], 'prepare'))[0]).not.toHaveProperty('note');
  });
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

  it('leaves a repeat that was moved since to our own workflow, and sends it for the frozen ones', async () => {
    const { publishDate } = Object.assign(db.posts[0], { state: 'PUBLISHED', intervalInDays: 7 });
    const post = { id: 'root', group: 'g', publishDate };
    db.posts[0].publishDate = new Date(+publishDate + 6 * HOUR);
    expect(await outcome(send(publish, 'post', provider, post))).toBe('withdrawn');
    expect(web).not.toHaveBeenCalled();
    start('run', 'postWorkflowV113', 'post_root_older');
    expect(await outcome(send(publish, 'post', provider, post))).toBe('sent');
  });

  it('is not sent when a change lands between the last look and the request', async () => {
    const { updateMany } = db.post;
    db.post.updateMany = async (args: any) => {
      Object.assign(db.posts[0], { group: 'edited', updatedAt: new Date() });
      db.post.updateMany = updateMany;
      return updateMany(args);
    };
    expect(await outcome(send())).toBe('withdrawn');
    expect(web).not.toHaveBeenCalled();
  });

  it('sends no comment that is deleted at that moment', async () => {
    const { updateMany } = db.post;
    db.post.updateMany = async (args: any) => {
      expect(args.where.id).toBe('comment');
      Object.assign(db.posts[1], { deletedAt: new Date(), updatedAt: new Date() });
      db.post.updateMany = updateMany;
      return updateMany(args);
    };
    expect(await outcome(send(publish, 'comment', provider, { id: 'comment', group: 'g' }))).toBe('withdrawn');
    expect(web).not.toHaveBeenCalled();
    expect(state('comment')).toBe('PREPARING');
  });

  it('is sent when only something else about it was written', async () => {
    const { updateMany } = db.post;
    db.post.updateMany = async (args: any) => {
      db.posts[0].updatedAt = new Date();
      db.post.updateMany = updateMany;
      return updateMany(args);
    };
    expect(await outcome(send())).toBe('sent');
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

  it('prepares without publishing, and finishes once', async () => {
    const pending = async () => [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }];
    const finish = (run: () => Promise<any>) => outcome(send(async () => { await dispatching(); web(); return run(); }, 'finish', plain));
    await send(pending, 'prepare', plain);
    expect(state()).toBe('PREPARING');
    // some providers ask for one more look before they publish
    expect(await finish(async () => ({ status: 'pending', pendingData: {} }))).toBe('sent');
    expect(await finish(async () => { throw new Error('timeout'); })).toBe('unconfirmed');
    expect(await finish(async () => ({ status: 'completed', postId: 'live', releaseURL: '' }))).toBe('unconfirmed');
    expect(web).toHaveBeenCalledTimes(2);
  });
});

// TikTok: the request that starts a post isn't the post
it('believes a refusal after a post was only started', async () => {
  const starts = { ...provider, sending: { ...provider.sending, starts: true } };
  const refusedLater = async () => {
    await publish();
    throw ApplicationFailure.create({ message: 'Video too short', type: 'bad_body', nonRetryable: true });
  };
  expect(await outcome(send(refusedLater, 'prepare', starts))).toBe('Video too short');
  expect(state()).toBe('PREPARING');
  // but never a lost answer
  expect(await outcome(send(async () => { await publish(); throw new Error('socket hang up'); }, 'prepare', starts))).toBe('unconfirmed');
});

describe('a post published in parts', () => {
  const part = (status: string) => async () => { await publish(); return status === 'pending' ? { status, pendingData: {} } : { status, postId: 'live', releaseURL: '' }; };

  it('carries on with the next part, but never repeats one that was cut off', async () => {
    await send(async () => [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }], 'prepare');
    await send(part('pending'), 'finish');
    expect(state()).toBe('PARTLY');
    void send(async () => { await currentSend()!.claim(); return new Promise(() => {}); }, 'finish');
    await vi.waitFor(() => expect(state()).toBe('SENDING'));
    expect(await outcome(send(part('completed'), 'finish'))).toBe('unconfirmed');
    expect(web).toHaveBeenCalledTimes(1);
  });

  it('says that a part is live when the next one is refused', async () => {
    await send(part('pending'), 'finish');
    web.mockImplementation(async () => new Response('{"error":"not allowed"}', { status: 400 }));
    await expect(send(part('completed'), 'finish')).rejects.toMatchObject({
      message: 'Some of this is already live on Example, but the rest couldn’t be sent: Not allowed. Check Example before you post it again.',
      details: [{ outcome: 'unconfirmed' }],
    });
    expect(state()).toBe('UNCONFIRMED');
  });

  it('never shows our own words for an error without a reason', async () => {
    await send(part('pending'), 'finish');
    const unknown = async () => { throw ApplicationFailure.create({ message: 'Unknown Error', type: 'bad_body', nonRetryable: true }); };
    await expect(send(unknown, 'finish')).rejects.toMatchObject({
      message: 'Some of this is already live on Example, but the rest couldn’t be sent: Example didn’t say why. Check Example before you post it again.',
    });
  });

  it('waits with the rest when the platform gets busy halfway', async () => {
    const both = async () => { await publish(); await publish(); return { status: 'completed', postId: 'live', releaseURL: '' }; };
    web.mockResolvedValueOnce(ok()).mockImplementation(async () => new Response('', { status: 429 }));
    await expect(send(both, 'finish')).rejects.toMatchObject({
      message: expect.stringContaining('Some of this is already live on Example'), details: [{ outcome: 'busy', partly: true }],
    });
    expect(state()).toBe('PARTLY');
    web.mockImplementation(async () => ok());
    expect(await outcome(send(part('completed'), 'finish'))).toBe('sent');
    expect(state()).toBe('SENT');
    // the frozen workflows don't come back
    db.sends.length = 0;
    start('run', 'postWorkflowV113');
    web.mockResolvedValueOnce(ok()).mockImplementation(async () => new Response('', { status: 429 }));
    expect(await outcome(send(both, 'finish'))).toBe('unconfirmed');
  });

  it('tells the workflow that a part is live when the sign-in is refused halfway', async () => {
    await send(part('pending'), 'finish');
    const signedOut = async () => { throw ApplicationFailure.create({ message: 'Expired', type: 'refresh_token', nonRetryable: true }); };
    await expect(send(signedOut, 'finish')).rejects.toMatchObject({ type: 'refresh_token', details: [{ partly: true }] });
    expect(await outcome(send(part('completed'), 'finish'))).toBe('sent');
  });

  it('says so too when the platform refuses the next part while it prepares it', async () => {
    const refused = ApplicationFailure.create({ message: 'Video too short', type: 'bad_body', nonRetryable: true });
    const check = () => whileProcessing(db as any, provider, 'org', async () => { throw refused; });
    await send(async () => [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }], 'prepare');
    await expect(check()).rejects.toBe(refused);
    await send(part('pending'), 'finish');
    await expect(check()).rejects.toMatchObject({
      message: expect.stringContaining('Some of this is already live on Example, but the rest couldn’t be sent: Video too short.'),
      details: [{ outcome: 'unconfirmed' }],
    });
  });

  it('counts the parts a provider without rules reports itself', async () => {
    const albums = async () => { await dispatching(); partSent(); throw ApplicationFailure.create({ message: 'Too big', type: 'bad_body', nonRetryable: true }); };
    await expect(send(albums, 'post', plain)).rejects.toMatchObject({
      message: expect.stringContaining('Some of this is already live on Plain'), details: [{ outcome: 'unconfirmed' }],
    });
  });
});

it('asks for an automatic action once, though it keeps no record of it', async () => {
  web.mockImplementation(async () => new Response('', { status: 500 }));
  expect(await outcome(sendUnrecorded(publish))).toBe('unconfirmed');
  expect(web).toHaveBeenCalledTimes(1);
  expect(db.sends).toEqual([]);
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

  it('is repeated when our own media couldn’t be read, and never when it answered without an id', async () => {
    const [unread, first] = upload(new TypeError('fetch failed'));
    expect(await outcome(first)).toBe('busy');
    expect(unread).toHaveBeenCalledTimes(3);
    expect(state()).toBe('PREPARING');
    const [unclear, second] = upload(new LostAnswer('example'));
    expect(await outcome(second)).toBe('unconfirmed');
    expect(unclear).toHaveBeenCalledTimes(1);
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

  it('are refused for as long as the platform works on the post', async () => {
    const later = (minutes: number) => { db.sends[0].updatedAt = new Date(Date.now() - minutes * 60 * 1000); };
    await send(async () => { await publish(); return [{ id: 'root', postId: '', releaseURL: '', status: 'pending' }]; }, 'prepare');
    later(44);
    expect(await refused()).toMatchObject({ postSending: true });
    later(60);
    expect(await refused()).toBe(false);
    // each look at the status keeps the record fresh
    await whileProcessing(db as any, provider, 'org', async () => ({}));
    expect(await refused()).toMatchObject({ postSending: true });
  });

  it('are checked again when a run got there first', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });
    const change = vi.fn(async () => {
      await refuseWhileSending(db as any, 'org', { id: 'root' });
      await send(async () => { await currentSend()!.claim(); return []; });
      throw conflict;
    });
    await expect(asOneStep(db as any, change)).rejects.toMatchObject({ status: 400 });
    expect(change).toHaveBeenCalledTimes(2);
  });

  it('give up after three conflicts, and at once on any other error', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });
    const change = vi.fn().mockRejectedValue(conflict);
    await expect(asOneStep(db as any, change)).rejects.toBe(conflict);
    expect(change).toHaveBeenCalledTimes(3);
    change.mockReset().mockRejectedValue(new Error('unavailable'));
    await expect(asOneStep(db as any, change)).rejects.toThrow('unavailable');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('end an older run only when it isn’t sending the post, and hasn’t just sent it', async () => {
    const ends = (organizationId = 'org') => canEndRuns(db as any, organizationId, 'root');
    expect(await ends()).toBe(true);
    await send(async () => { expect(await ends()).toBe(true); await currentSend()!.claim(); expect(await ends()).toBe(false); return publish(); });
    // sent, but the post isn't marked yet
    for (const result of ['SENT', 'UNCONFIRMED']) {
      db.sends[0].state = result;
      expect(await ends()).toBe(false);
    }
    expect(await ends('other')).toBe(true);
    // the owner saved it again since
    db.posts[0].updatedAt = new Date(Date.now() + 1000);
    expect(await ends()).toBe(true);
    // a worker that stopped
    db.sends[0].state = 'SENDING';
    expect(await ends()).toBe(false);
    db.sends[0].updatedAt = new Date(Date.now() - HOUR);
    expect(await ends()).toBe(true);
  });

  it('end a series that is preparing the post before it can send it', async () => {
    start('old', 'postWorkflowV113', 'post_root_series');
    const refused = send(async () => {
      expect(await canEndRuns(db as any, 'other', 'root')).toBe(true);
      expect(db.sends[0].runId).toBe('old');
      expect(await canEndRuns(db as any, 'org', 'root')).toBe(true);
      return publish();
    });
    expect(await outcome(refused)).toBe('withdrawn');
    expect(web).not.toHaveBeenCalled();
    start('new');
    await send();
    expect(web).toHaveBeenCalledTimes(1);
  });

  it('end a series whose picture is still with the platform before it can publish that', async () => {
    start('old', 'postWorkflowV113', 'post_root_series');
    await send(async () => ({ status: 'pending', pendingData: {} }), 'prepare');
    expect(await canEndRuns(db as any, 'org', 'root')).toBe(true);
    // the scheduler was away again, so it couldn't be ended after all
    expect(await outcome(send(publish, 'finish'))).toBe('withdrawn');
    expect(web).not.toHaveBeenCalled();
  });

  it('leave what the post’s own run prepared: the next one takes it over', async () => {
    await send(async () => { expect(await canEndRuns(db as any, 'org', 'root')).toBe(true); return publish(); });
    expect(state()).toBe('SENT');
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
