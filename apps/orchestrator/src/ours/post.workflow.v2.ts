// OURS (2026-12-24): sends one post, its comments and its next repeat. It
// starts from upstream's postWorkflowV113 and differs in four ways:
// - Never twice. The activities keep a record of every send (post.send.ts), so
//   running one again is safe: it returns what already went out, or says that
//   only the owner can tell.
// - A busy platform is asked again for about an hour and a half before the
//   owner is told, and an outage of our own is waited out.
// - The post is read again whenever its time may have changed.
// - A failed repeat doesn't end the series, and a failed comment doesn't mark
//   the live post failed.
//
// OURS (2026-12-24): V2 is V1 with these changes:
// - A repeating post keeps its time of day when the clocks change: nextRepeat
//   says when the next one is due (V1 added days of 24 hours).
// - A series goes by the calendar: when the owner moves it with "just update",
//   its run is told (pokeRepeat in post.run.ts) and asks for the next date again.
//   In case it wasn't, it also asks once a day and before it sends.
// - Whether the owner moved it is read from its saved date, not from the interval.
// - A comment refused because the channel is signed out never tells the owner to
//   post again: the post itself is live.
// V1's series come here at their next date (handOver in repeat.run.ts).
//
// FROZEN once it is on main, like upstream's: runs last for weeks and replay
// this code. Change it by adding the next version and its name in
// send.outcome.ts. Imports must stay free of server code: this is bundled.
import type { PostActivity } from '@gitroom/orchestrator/activities/post.activity';
import {
  ActivityFailure,
  ApplicationFailure,
  condition,
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
  startChild,
} from '@temporalio/workflow';
import { TimeoutFailure, TypedSearchAttributes } from '@temporalio/common';
import { sortBy } from 'lodash';
import type { Integration } from '@prisma/client';
import type { PendingCheckResponse, PostResponse } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { postId as postIdSearchParam } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import {
  LATE_MS,
  notSentMessage,
  partIsLive,
  partlyLive,
  platformName,
  sendOutcome,
  sentence,
  type SendOutcome,
} from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
// Minutes between two tries while the platform is busy or something on our
// side is down.
const WAITS = [1, 5, 10, 15, 30, 30];
// Status checks, 20 seconds apart (upstream's budget).
const MAX_CHECKS = 90;
// After this many failures in a row a repeating post stops.
const MAX_MISSES = 5;

// Our own reads and writes. The database can be away for a while, and giving
// up would lose the post or its outcome.
const patient = (scheduleToCloseTimeout: '2 hours' | '1 day') =>
  proxyActivities<PostActivity>({
    startToCloseTimeout: '2 minutes',
    scheduleToCloseTimeout,
    retry: { initialInterval: '10 seconds', backoffCoefficient: 2, maximumInterval: '10 minutes' },
  });
const { getPost, getPostsList, isCommentable, changeState, setPostNote, nextRepeat } = patient('1 day');
const { updatePost } = patient('2 hours');
// Each try would show and email the notice again. The outcome was stored just
// before, so the database is there.
const { inAppNotification } = proxyActivities<PostActivity>({
  startToCloseTimeout: '2 minutes',
  retry: { maximumAttempts: 4, initialInterval: '10 seconds', backoffCoefficient: 2 },
});
// Each try would call every webhook of the customer again.
const { sendWebhooks } = proxyActivities<PostActivity>({
  startToCloseTimeout: '10 minutes',
  retry: { maximumAttempts: 1 },
});

type Thread = Awaited<ReturnType<PostActivity['getPostsList']>>;
type Failure = {
  // refused: by the platform, or because the channel is off or signed out.
  // skipped: a repeat too late to go out.
  failed: SendOutcome | 'refused' | 'skipped';
  message: string;
  // stored with the post (curatedError)
  error: unknown;
};
const isFailure = (result: unknown): result is Failure => !!(result as Failure)?.failed;

const RECONNECT = 'The channel needs to be reconnected. Reconnect it, then post again.';
const RECONNECT_COMMENT = 'The channel needs to be reconnected. Reconnect it, then add the comment on the platform itself.';
const UNCHECKED =
  'The channel needs to be reconnected, so we couldn’t see whether this post went out. Look at the channel first, and only post it again if it isn’t there.';
const WITHDRAWN: Failure = { failed: 'withdrawn', message: '', error: '' };
const UNCONFIRMED: Failure = { failed: 'unconfirmed', message: '', error: 'Could not confirm the post status' };
// What the activity threw, and how it left the send.
const read = (err: unknown) => {
  const cause = err instanceof ActivityFailure ? err.cause : undefined;
  const known = cause instanceof ApplicationFailure ? cause : undefined;
  const message = known?.message && known.message !== 'Unknown Error' ? known.message : '';
  return {
    type: known?.type,
    outcome: sendOutcome(known),
    // an earlier story of the same post is out
    partly: partIsLive(known),
    timeout: cause instanceof TimeoutFailure ? cause : undefined,
    failure: (failed: Failure['failed']): Failure => ({ failed, message, error: err }),
  };
};

const poke = defineSignal('poke');

// The date and interval as the calendar has them, to see whether the owner changed them.
const savedDates = (post: { publishDate: Date; savedDate?: Date; intervalInDays?: number | null }) =>
  `${+new Date(post.savedDate ?? post.publishDate)}/${post.intervalInDays || 0}`;

export async function oursPostWorkflowV2({
  taskQueue,
  postId,
  organizationId,
  dueAt,
  misses = 0,
}: {
  taskQueue: string;
  postId: string;
  organizationId: string;
  // a repeat: when this one is due, and how many before it failed in a row
  dueAt?: number;
  misses?: number;
}) {
  const { getIntegrationById, refreshTokenWithCause, internalPlugs, globalPlugs } = proxyActivities<PostActivity>({
    startToCloseTimeout: '10 minute',
    taskQueue,
    retry: { maximumAttempts: 3, backoffCoefficient: 1, initialInterval: '2 minutes' },
  });
  // A repost or an automatic comment has no record of its own, so it is tried once.
  const { processInternalPlug, processPlug } = proxyActivities<PostActivity>({
    startToCloseTimeout: '10 minute',
    taskQueue,
    retry: { maximumAttempts: 1 },
  });
  const { checkPostStatus } = proxyActivities<PostActivity>({
    startToCloseTimeout: '2 minute',
    taskQueue,
    retry: { maximumAttempts: 3, backoffCoefficient: 1, initialInterval: '10 seconds' },
  });
  // No retries by the scheduler: `send` decides.
  const { postSocialPending, postComment, finalizePost, finalizeRepeat } = proxyActivities<PostActivity>({
    startToCloseTimeout: '30 minute',
    heartbeatTimeout: '3 minutes',
    taskQueue,
    retry: { maximumAttempts: 1 },
  });

  let poked = false;
  // for those who wait for the next one
  let pokes = 0;
  setHandler(poke, () => {
    poked = true;
    pokes++;
  });

  const repeat = dueAt !== undefined;
  let due = dueAt ?? 0;
  // a repeat looks for its date from here on (the clocks, or an owner in another
  // time zone since, can make it a little earlier)
  let from = due - LATE_MS;
  // the saved date and interval that `due` was read from
  let savedAs = '';
  // its time has come: from here it is about this date
  let ready = false;
  let thread: Thread = [];
  // the worker stopped while it was sending, and its answer is lost
  let cutOff = false;

  // A notice that can't be saved must never stop or repeat a post.
  const tell = async (subject: string, message: string, type: 'fail' | 'info' | 'success' = 'fail', email = true) => {
    try {
      await inAppNotification(organizationId, subject, message, email, type === 'success', type);
    } catch (err) {
      /**empty**/
    }
  };

  const channel = () => thread[0]
    ? `${platformName(thread[0].integration?.providerIdentifier)} (${thread[0].integration?.name})` : 'your channel';

  const tellSkipped = () =>
    tell(
      `A repeating post was skipped on ${channel()}`,
      'It couldn’t go out on time and was more than two hours late, so we skipped it. The next one goes out as planned.',
      'info'
    );

  // Waits until the post is due and reads it as it is then. False when there
  // is nothing left to send: getPostsList leaves out a draft, a stopped
  // repeat, and a post it held back for being late.
  const load = async (): Promise<boolean> => {
    for (;;) {
      poked = false;
      const post = await getPost(organizationId, postId);
      if (post && repeat) {
        // Saved again since: that save started a run of its own.
        if (post.state === 'QUEUE') return false;
        // Not once it may be out: then only the record says how it ended.
        if (!cutOff || due > Date.now()) {
          const [seen, asked] = [pokes, Date.now()];
          due = Math.max(Math.min(dueAt, asked), (await nextRepeat(organizationId, postId, from)) ?? 0);
          if (due > Date.now()) {
            const moved = await condition(() => pokes !== seen, Math.min(DAY, due - Date.now()));
            // Told just as its time came: that date still counts.
            from = moved && due > Date.now() ? Date.now() : asked;
            continue;
          }
        }
      }
      if (post && !repeat) {
        if (post.state !== 'QUEUE') return false;
        // A repeating post with an old first date is read with its next date
        // as soon as this one has passed (atNextRepeat). Stay with this one
        // unless the owner saved another.
        const saved = savedDates(post);
        if (!ready || saved !== savedAs) due = +new Date(post.publishDate);
        savedAs = saved;
        const wait = due - Date.now();
        if (wait > 0 && (await condition(() => poked, wait))) continue;
      }

      thread = post ? await getPostsList(organizationId, postId) : [];
      const [root] = thread;
      if (root && repeat) {
        // saved again just now
        if (root.state === 'QUEUE') return false;
        // moved since `due` was read
        if (post && savedDates(root) !== savedDates(post)) continue;
        return true;
      }
      if (root) {
        if (!root.intervalInDays || Date.now() - due <= LATE_MS) {
          ready = true;
          return true;
        }
        // An outage: getPost now answers with the next date.
        await tellSkipped();
        ready = false;
        continue;
      }
      if (post && !repeat) {
        // Moved to a later time just as it was due: wait for that one.
        const current = await getPost(organizationId, postId);
        if (current && current.state === 'QUEUE' && +new Date(current.publishDate) > Date.now()) {
          ready = false;
          continue;
        }
      }
      await changeState(postId, 'ERROR', 'No Post');
      return false;
    }
  };

  // True when the channel has a new token, false when it must be reconnected.
  const refreshed = async (failure: Failure, integration = thread[0].integration as Integration): Promise<boolean | undefined> => {
    try {
      const refresh = await refreshTokenWithCause(integration, failure.message);
      if (!refresh || !refresh.accessToken) return false;
      integration.token = refresh.accessToken;
      return true;
    } catch (err) {
      return undefined;
    }
  };

  // Runs a publishing activity until the platform takes the post or there is a
  // reason to stop.
  const send = async <T>(run: () => Promise<T>): Promise<T | Failure> => {
    let [waits, restarts, refreshes, reloads] = [0, 0, 0, 0];
    for (;;) {
      try {
        return await run();
      } catch (err) {
        const { type, outcome, timeout, failure } = read(err);
        // The worker stopped: the record says how far it got.
        if (timeout) {
          cutOff = true;
          if (restarts++ < 3) continue;
          return UNCONFIRMED;
        }
        if (outcome === 'unconfirmed') return failure(outcome);
        // The owner changed it at the last moment: read it again.
        if (outcome === 'withdrawn') {
          if (reloads++ < 5) continue;
          return failure(outcome);
        }
        if (type === 'bad_body') return failure('refused');
        if (type === 'refresh_token') {
          const signedIn = refreshes++ < 2 && (await refreshed(failure('refused')));
          if (signedIn) continue;
          if (signedIn === false) return { ...failure('refused'), message: RECONNECT };
        }
        // Not sent: the platform is busy, or something of ours is down.
        if (waits < WAITS.length) {
          await sleep(WAITS[waits++] * MINUTE);
          continue;
        }
        return outcome === 'busy' ? failure(outcome) : { failed: 'busy', message: notSentMessage, error: notSentMessage };
      }
    }
  };

  // The platform took the post but is still working on it.
  const confirm = async (sent: PostResponse): Promise<PostResponse | Failure> => {
    const integration = thread[0].integration as Integration;
    const out = (result: PendingCheckResponse & { status: 'completed' }): PostResponse =>
      ({ id: sent.id, status: 'success', postId: result.postId, releaseURL: result.releaseURL, note: result.note });
    // Its answer was lost, but the platform may know that the post is out.
    const found = async (pendingData: unknown) => {
      for (let check = 0; check < 3; check++) {
        await sleep('20 seconds');
        try {
          const result: PendingCheckResponse = await checkPostStatus(integration, pendingData);
          if (result.status === 'completed') return out(result);
        } catch (err) {
          /**empty**/
        }
      }
    };

    let pendingData = sent.pendingData;
    let [errors, waits, refreshes] = [0, 0, 0];
    for (let check = 0; check < MAX_CHECKS; check++) {
      const before = pendingData;
      let finishing = false;
      try {
        let result: PendingCheckResponse = await checkPostStatus(integration, pendingData);
        if (result.status === 'ready') {
          // A repeat the owner moved while its media was being prepared. A move
          // after this look is seen by finalizeRepeat, just before it asks the
          // platform. Once it has asked, the post can't be moved any more.
          const post = repeat && (await getPost(organizationId, postId));
          if (post && savedDates(post) !== savedDates(thread[0])) return WITHDRAWN;
          finishing = true;
          result = await (repeat
            ? finalizeRepeat(integration, result.pendingData, thread[0].publishDate)
            : finalizePost(integration, result.pendingData));
        }
        if (result.status === 'completed') return out(result);
        pendingData = result.pendingData;
        errors = 0;
      } catch (err) {
        const { type, outcome, partly, failure } = read(err);
        // Whether finalizePost may run again is in the record of the send. The
        // provider's own mark ("confirmed") would call every retry a lost post.
        pendingData = before;
        if (outcome === 'unconfirmed') return (await found(before)) || failure(outcome);
        if (outcome === 'withdrawn') return failure(outcome);
        if (type === 'bad_body') return failure('refused');
        if (type === 'refresh_token') {
          const signedIn = refreshes++ < 3 && (await refreshed(failure('refused')));
          if (signedIn) continue;
          if (signedIn === false) {
            // turned away before anything was published
            if (finishing && !partly) return { ...failure('refused'), message: RECONNECT };
            return {
              ...UNCONFIRMED,
              message: partly ? partlyLive(integration.providerIdentifier, 'the channel needs to be reconnected') : UNCHECKED,
            };
          }
          // the new sign-in couldn't be asked for: that is on our side
        }
        // Busy, or down for a while. A worker that stopped halfway ends up here
        // too: the record then says whether the platform had been asked.
        if (outcome === 'busy' || ++errors >= 5) {
          if (waits === WAITS.length) return outcome === 'busy' ? failure(partly ? 'unconfirmed' : outcome) : UNCONFIRMED;
          await sleep(WAITS[waits++] * MINUTE);
          continue;
        }
      }
      await sleep('20 seconds');
    }
    return UNCONFIRMED;
  };

  // Sends the post or a comment and records that it is out. Undefined when
  // there was nothing to send.
  const publish = async (
    index: number, run: () => Promise<PostResponse[] | Failure | undefined>
  ): Promise<PostResponse | Failure | undefined> => {
    let sent: PostResponse | Failure = UNCONFIRMED;
    for (let restarts = 0; restarts < 5; restarts++) {
      const answer = await send(run);
      if (!answer || !Array.isArray(answer)) return answer as Failure | undefined;
      const [first] = answer;
      if (!first) return UNCONFIRMED;
      sent = first.status === 'pending' ? await confirm(first) : first;
      // The owner changed it while the platform was preparing the media:
      // start again with what they saved.
      if (!isFailure(sent) || sent.failed !== 'withdrawn') break;
    }
    if (isFailure(sent)) return sent;
    try {
      await updatePost(thread[index].id, sent.postId, sent.releaseURL);
    } catch (err) {
      return UNCONFIRMED;
    }
    return sent;
  };

  // The outcome is stored first, so the owner can act on the notice.
  const report = async ({ failed, message, error }: Failure, comment?: { more: boolean }) => {
    if (failed === 'skipped') return tellSkipped();
    await changeState(postId, 'ERROR', error, thread);
    if (comment) {
      const reason = failed === 'unconfirmed' || !message
        ? 'We couldn’t confirm a comment under it, so look at the post before you add it again.'
        : message === RECONNECT ? RECONNECT_COMMENT : message;
      return tell(
        `A comment didn’t go out on ${channel()}`,
        `Your post itself is live. ${sentence(reason)}${comment.more ? ' The comments after it weren’t sent.' : ''}`
      );
    }
    const platform = platformName(thread[0]?.integration?.providerIdentifier);
    const next = !thread[0]?.intervalInDays ? ''
      : misses + 1 < MAX_MISSES ? ' It’s a repeating post, so the next one still goes out as planned.'
      : ` It has now failed ${MAX_MISSES} times in a row, so we’ve stopped repeating it. To start again, open it in the calendar and save it.`;
    if (failed === 'unconfirmed') {
      return tell(
        `Check your post on ${channel()}`,
        `${sentence(message || `We couldn’t confirm whether it went out, so it may already be live. Check ${channel()} first, and only post it again if it isn’t there.`)}${next}`
      );
    }
    return tell(
      `Your post didn’t go out on ${channel()}`,
      `${sentence(message || `${platform} refused it without saying why.`)}${next}`
    );
  };

  const comments = async (live: PostResponse) => {
    // the platform gave no id for the post, there is nothing to comment on
    if (!live.postId || thread.length === 1 || !(await isCommentable(thread[0].integration as Integration))) return;
    let last: string | undefined;
    for (let index = 1; index < thread.length; index++) {
      const comment = thread[index];
      if (comment.delay) await sleep(Math.max(0, Number(comment.delay)) * MINUTE);
      const sent = await publish(index, () => postComment(live.postId, last, thread[0].integration as Integration, [comment]));
      if (!sent) return;
      // the owner took this one out just before it was sent
      if (isFailure(sent) && sent.failed === 'withdrawn') continue;
      if (isFailure(sent)) return report(sent, { more: index < thread.length - 1 });
      last = sent.postId;
    }
  };

  // Upstream's automatic actions after a post, such as a repost by another
  // channel.
  const plugs = async (live: PostResponse) => {
    const integration = thread[0].integration as Integration;
    const internal = await internalPlugs(integration, JSON.parse(thread[0].settings || '{}'));
    const global = (await globalPlugs(integration)).flatMap((plug) =>
      Array.from({ length: plug.totalRuns }, (_, run) => ({ ...plug, delay: plug.delay * (run + 1) }))
    );
    const done: string[] = [];
    for (const plug of sortBy([...internal, ...global] as any[], 'delay')) {
      if (done.includes(plug.plugId)) continue;
      await sleep(Math.max(0, Number(plug.delay ?? 0)));
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (plug.type === 'internal-plug') await processInternalPlug({ ...plug, post: live.postId });
          else if (await processPlug({ ...plug, postId: live.postId })) done.push(plug.plugId);
          break;
        } catch (err) {
          // It may have gone out: only a refused sign-in is tried again.
          const { type, outcome, failure } = read(err);
          if (type !== 'refresh_token') {
            // nor by its later runs
            if (plug.plugId && (type !== 'bad_body' || outcome === 'unconfirmed')) done.push(plug.plugId);
            break;
          }
          const other = plug.type === 'internal-plug' ? await getIntegrationById(organizationId, plug.integration) : undefined;
          if (!(await refreshed(failure('refused'), other as Integration | undefined))) break;
        }
      }
    }
  };

  // The next repeat keeps to the dates in the calendar, however long this one
  // took, and runs on its own.
  const repeatNext = async (missed: number) => {
    const interval = (thread[0]?.intervalInDays || 0) * DAY;
    if (interval <= 0 || missed >= MAX_MISSES) return;
    let next = 0;
    let after = Math.max(Date.now(), due + 1);
    while (!next || next > Date.now()) {
      const [seen, asked] = [pokes, Date.now()];
      // Can't be asked for a whole day: days of 24 hours are better than none.
      const date = await nextRepeat(organizationId, postId, after, due).catch(
        () => next || due + Math.max(1, Math.ceil((Date.now() - due) / interval)) * interval
      );
      // turned off meanwhile
      if (!date && !next) return;
      // Turned off while it waits: the next run finds out, unless it is back on by then.
      next = date || next;
      if (next <= Date.now()) break;
      const moved = await condition(() => pokes !== seen, Math.min(DAY, next - Date.now()));
      after = moved ? Date.now() : asked;
    }
    await startChild(oursPostWorkflowV2, {
      parentClosePolicy: 'ABANDON',
      args: [{ taskQueue, postId, organizationId, dueAt: next, misses: missed }],
      workflowId: `post_${postId}_${makeId(10)}`,
      typedSearchAttributes: new TypedSearchAttributes([{ key: postIdSearchParam, value: postId }]),
    });
  };

  // An approved Facebook post is stored as published by the activity itself. If
  // the answer was lost after that, what follows the post still has to happen.
  const alreadyOut = async (): Promise<PostResponse[] | undefined> => {
    const post = cutOff && !repeat && (await getPost(organizationId, postId));
    if (!post || post.state !== 'PUBLISHED') return undefined;
    return [{ id: postId, status: 'success', postId: post.releaseId || '', releaseURL: post.releaseURL || '' }];
  };

  const live = await publish(0, async () => {
    if (!(await load())) return alreadyOut();
    if (repeat && Date.now() - due > LATE_MS) return { failed: 'skipped', message: '', error: '' };
    const [root] = thread;
    if (root.integration?.refreshNeeded) return { failed: 'refused', message: RECONNECT, error: 'Refresh channel needed' };
    if (root.integration?.disabled) {
      return { failed: 'refused', message: 'The channel is switched off. Switch it on, then post again.', error: 'Channel disabled' };
    }
    return postSocialPending(root.integration as Integration, [root]);
  });
  if (!live) return;

  // Saved again since, while the scheduler couldn't be reached to end this
  // run. It is woken once that is back, and starts over with what was saved.
  const lookAgain = async () => {
    poked = false;
    const post = await getPost(organizationId, postId).catch(() => undefined);
    if (post && post.state === 'QUEUE') {
      await continueAsNew<typeof oursPostWorkflowV2>({ taskQueue, postId, organizationId });
    }
  };
  const savedAgain = async () => {
    for (;;) {
      await condition(() => poked);
      await lookAgain();
    }
  };

  if (isFailure(live)) {
    // Stored and told first. Until then the post still reads as waiting, and
    // the hourly search may have woken this run while it was sending.
    await report(live);
    // It may be the last thing this run does, so look once before it ends.
    if (poked) await lookAgain();
    await Promise.race([repeatNext(live.failed === 'skipped' ? misses : misses + 1), savedAgain()]);
    return;
  }

  // The post is out. Whatever goes wrong from here, the series carries on.
  const followUp = async () => {
    const platform = platformName(thread[0].integration?.providerIdentifier);
    await tell(
      `Your post has been published on ${platform}`,
      `Your post has been published on ${platform}${live.releaseURL ? ` at ${live.releaseURL}` : ''}`,
      'success'
    );
    if (live.note) {
      // emailed once per channel, the next notes are in-app only
      const first = await setPostNote(thread[0].id, live.note);
      await tell(`A note about your post on ${platform}`, live.note, 'info', first);
    }
    await comments(live);
    // without the platform's id the webhook finds the post by its own id
    await sendWebhooks(live.postId || thread[0].id, organizationId, thread[0].integration!.id);
    await plugs(live);
  };
  await Promise.race([Promise.all([repeatNext(0), followUp().catch(() => {})]), savedAgain()]);
}
