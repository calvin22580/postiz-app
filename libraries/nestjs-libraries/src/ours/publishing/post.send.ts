// OURS (2026-12-22): one record per post or comment a run sets out to send
// (OursPostSend). It answers what the workflow can't know after a crash, a
// lost answer or a database outage: was the platform already asked to publish?
//
// PREPARING  nothing sent. The newest run owns the record, so a run replaced
//            by an edit can no longer publish.
// SENDING    set before the platform is asked. From here no other run sends.
// PROCESSING the platform accepted it and is still working on it.
// PARTLY     a part of it (a story) is live, and the same run sends the rest.
// SENT       another run gets this result instead of sending again.
// UNCONFIRMED it may be live. Only the owner's next save clears it.
import { BadRequestException } from '@nestjs/common';
import { ApplicationFailure, Context } from '@temporalio/activity';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { timer } from '@gitroom/helpers/utils/timer';
import { Prisma, type OursPostSendState, type Post, type PrismaClient } from '@prisma/client';
import type { PendingCheckResponse, PostResponse } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { isOurWorkflow, partlyLive, platformName, publishedWithoutId, sendOutcome } from './send.outcome';
import { chargedPlace, monthFull, monthShort, monthUsed, returnPlace, takePlace, type Place } from './charged.posts';
import { LostAnswer, neverSent, NotAllowed, PartlyLive, PlatformBusy, PostWithdrawn } from './send.errors';
import type { SendRules } from './send.rules';

export type SendStore = Pick<Prisma.TransactionClient, 'oursPostSend' | 'post' | 'oursUsageCounter'>;
type RunStore = SendStore & Pick<PrismaClient, '$transaction'>;

// Asked, and not settled yet.
const OPEN: OursPostSendState[] = ['SENDING', 'PROCESSING', 'PARTLY'];
// Longer than a publishing activity or the longest wait between two status
// checks (30 minutes), so only a record left by a crash gets this old. That
// one can't lock the owner out for good.
const IN_PROGRESS_MS = 45 * 60 * 1000;
// Clocks differ a little, and the workflow wakes on the second.
const EARLY_MS = 60 * 1000;

// The post a run is for: post_<id> when scheduled, post_<id>_<random> for a repeat.
export async function runRoot(db: Pick<SendStore, 'post'>, organizationId: string, workflowId: string) {
  const id = workflowId.replace(/^post_/, '');
  const root = await db.post.findFirst({
    where: { organizationId, id: { in: [id, id.replace(/_[^_]*$/, '')] } }, select: { id: true },
  });
  return root?.id;
}

export const movedLater = (post: Pick<Post, 'state' | 'publishDate'>) =>
  post.state === 'QUEUE' && +new Date(post.publishDate) > Date.now() + EARLY_MS;

const SEND = Symbol.for('ours.postSend');
const READ_WITH = Symbol.for('ours.readWith');
export function currentSend(): PostSend | undefined {
  try {
    return (Context.current() as any)[SEND];
  } catch {
    // API requests and analytics use the same fetch
    return undefined;
  }
}

type Subject = {
  organizationId: string; rootId: string; postId: string; workflowId: string; runId: string; postGroup?: string | null;
};
type Outcome = PostResponse[] | PendingCheckResponse;

export class PostSend {
  // this activity asked the platform to publish / the platform said yes
  claimed = false;
  landed = false;
  // taking the claim back failed, so what the record says isn't known
  private unsettled = false;
  // tells this claim from one that a later activity of the same run made
  private claimedAt?: Date;
  // finalizePost carries on from what its own run left behind
  private from: OursPostSendState = 'PREPARING';
  private resumed = false;
  // taken from the month's posts on a platform that charges us
  private place?: Place;

  private identifier: string;

  constructor(
    private db: RunStore, private subject: Subject, private provider: Provider,
    // the provider doesn't say which request publishes
    private atDispatch: boolean,
    // the date it had when the workflow decided that it is due
    private savedDate?: Date
  ) {
    this.identifier = provider.identifier;
  }

  private get key() {
    const { organizationId, workflowId, postId } = this.subject;
    return { organizationId, workflowId, postId };
  }

  // Before any work. Returns what an earlier run already published.
  async begin(resume: boolean) {
    const { organizationId, workflowId, postId, runId, postGroup } = this.subject;
    this.resumed = resume;
    for (let tries = 0; tries < 3; tries++) {
      const row = await this.db.oursPostSend.findUnique({ where: { workflowId_postId: { workflowId, postId }, organizationId } });
      if (!row) {
        // two runs can only create it once: the other one reads it back
        const { count } = await this.db.oursPostSend.createMany({ data: [this.subject], skipDuplicates: true });
        if (count) return;
        continue;
      }
      // finalizePost isn't given the post, only its run
      if (resume) this.subject.postGroup = row.postGroup;
      if (row.state === 'SENT') return { postId: row.releaseId || '', releaseURL: row.releaseURL || '' };
      if (row.state === 'PREPARING') {
        // finalizePost carries on what its own run prepared
        if (resume && row.runId !== runId) throw new PostWithdrawn(this.identifier);
        const { count } = await this.db.oursPostSend.updateMany({
          where: { ...this.key, state: 'PREPARING' }, data: { runId, ...(resume ? {} : { postGroup }) },
        });
        if (count) return;
        continue;
      }
      // the next part of a post sent in parts (stories)
      if (resume && row.runId === runId && ['PROCESSING', 'PARTLY'].includes(row.state)) {
        this.from = row.state;
        return;
      }
      // Another run is still sending it: come back for its result.
      if (row.runId !== runId && row.state !== 'UNCONFIRMED' && +row.updatedAt > Date.now() - IN_PROGRESS_MS) {
        throw new PlatformBusy(this.identifier);
      }
      throw new LostAnswer(this.identifier);
    }
    throw new PlatformBusy(this.identifier);
  }

  // A post that can't go out isn't worth uploading its pictures or video for.
  // Both rules hold again at the request that publishes: `charge`, sendingFetch.
  // A thread is looked at as a whole, so it isn't cut off after its first post.
  async allowed() {
    const { monthly, refuses } = this.provider.sending ?? {};
    if (!monthly && !refuses) return;
    const { organizationId, rootId, postId } = this.subject;
    const row = await this.db.post.findFirst({
      where: { organizationId, id: postId, deletedAt: null }, select: { content: true, group: true, integrationId: true },
    });
    // taken out by the owner: the claim says so
    if (!row) return;
    const replies = postId !== rootId ? [] : await this.db.post.findMany({
      where: { organizationId, group: row.group, integrationId: row.integrationId, parentPostId: { not: null }, deletedAt: null },
      select: { content: true },
    });
    const parts = [row, ...replies];
    for (const { content } of parts) {
      const reason = refuses?.(stripHtmlValidation('normal', content || '', true));
      if (reason) throw new NotAllowed(this.identifier, reason);
    }
    if (!monthly) return;
    const place = chargedPlace(organizationId, this.identifier);
    const free = monthly - await monthUsed(this.db, place);
    if (parts.length > free) {
      throw new NotAllowed(this.identifier, monthShort(this.identifier, monthly, place.period, parts.length, free, parts.length > 1));
    }
  }

  async dispatch() {
    if (this.atDispatch) await this.claim();
  }

  // The last step before the platform is asked to publish.
  async claim() {
    // Not again while the record may say that nothing is being sent.
    if (this.unsettled) throw new PlatformBusy(this.identifier);
    if (this.claimed) return;
    const { runId } = this.subject;
    const claimedAt = new Date();
    const { count } = await this.db.oursPostSend.updateMany({
      where: { ...this.key, runId, state: this.from }, data: { state: 'SENDING', updatedAt: claimedAt },
    });
    if (count !== 1) throw new PostWithdrawn(this.identifier);
    this.claimed = true;
    this.claimedAt = claimedAt;
    // After the claim: an owner's change is either seen here, or is refused
    // because the record says the post is being sent.
    try {
      for (let tries = 0; tries < 3; tries++) {
        const row = await this.stillWanted();
        if (!row) break;
        if (await this.pin(row)) return await this.charge();
      }
    } catch (err) {
      // the platform wasn't asked, so this may be tried again
      await this.release();
      throw err;
    }
    await this.release();
    throw new PostWithdrawn(this.identifier);
  }

  private async charge() {
    const monthly = this.provider.sending?.monthly;
    if (!monthly) return;
    const place = chargedPlace(this.subject.organizationId, this.identifier);
    if (!await takePlace(this.db, place, monthly)) {
      throw new NotAllowed(this.identifier, monthFull(this.identifier, monthly, place.period));
    }
    this.place = place;
  }

  // A change that began before the claim can't see it. It writes this row in a
  // RepeatableRead transaction (the calendar, `asOneStep`), so touching the
  // row here makes it fail, or makes this wait for it and find the row changed.
  private async pin({ id, updatedAt }: Pick<Post, 'id' | 'updatedAt'>) {
    const { count } = await this.db.post.updateMany({
      where: { organizationId: this.subject.organizationId, id, updatedAt, deletedAt: null }, data: { updatedAt },
    });
    return count === 1;
  }

  // The row to send, the post or a comment, as it is now.
  private async stillWanted() {
    const { organizationId, rootId, postId, postGroup } = this.subject;
    const rows = await this.db.post.findMany({
      where: { organizationId, id: { in: [rootId, postId] }, deletedAt: null },
      select: { id: true, state: true, publishDate: true, intervalInDays: true, group: true, updatedAt: true },
    });
    const root = rows.find(({ id }) => id === rootId);
    const row = rows.find(({ id }) => id === postId);
    // its comments follow a post that is already out
    if (!root || !row || postId !== rootId) return root && row;
    // A repeat that went out before isn't QUEUE, and keeps its first date. The
    // owner moved it since: the workflow works out when it is due now.
    const moved = root.state !== 'QUEUE' && (root.intervalInDays ?? 0) > 0 &&
      !!this.savedDate && +new Date(this.savedDate) !== +new Date(root.publishDate);
    const wanted = root.state !== 'DRAFT' && !movedLater(root) && !moved &&
      !(root.state === 'PUBLISHED' && !((root.intervalInDays ?? 0) > 0)) &&
      (!postGroup || root.group === postGroup);
    return wanted ? root : undefined;
  }

  // The platform surely didn't publish it. The record and the month's place go
  // back in one step, which finds nothing left to do if it is repeated. It
  // doesn't throw, as the platform's own answer is what the owner needs. The
  // claim is kept until it worked: `failed` tries again after such an answer.
  async release() {
    for (let tries = 0; this.claimed && !this.landed && tries < 3; tries++) {
      try {
        if (tries) await timer(1000);
        await this.db.$transaction(async (tx) => {
          const { count } = await tx.oursPostSend.updateMany({
            where: { ...this.key, runId: this.subject.runId, state: 'SENDING', updatedAt: this.claimedAt }, data: { state: this.from },
          });
          if (count && this.place) await returnPlace(tx, this.place);
        });
        this.claimed = this.unsettled = false;
        this.place = undefined;
      } catch (err) {
        this.unsettled = true;
        console.error(`Could not take back the send of post ${this.subject.postId}: ${(err as Error)?.message}`);
      }
    }
  }

  // The post is out (or stopped) whatever the database says, so a failed write
  // here never fails the send. An unsettled record is read as unconfirmed.
  private async mark(state: 'PROCESSING' | 'PARTLY' | 'SENT' | 'UNCONFIRMED', release?: { postId?: string; releaseURL?: string }) {
    try {
      await this.db.oursPostSend.updateMany({
        where: this.key,
        data: { state, ...(release && { releaseId: release.postId || '', releaseURL: release.releaseURL || '' }) },
      });
    } catch (err) {
      console.error(`Could not record the send of post ${this.subject.postId}: ${(err as Error)?.message}`);
    }
  }

  async settle(result: Outcome) {
    const [first] = Array.isArray(result) ? result : [result];
    if (!first) return;
    if (first.status !== 'pending') return this.mark('SENT', first as { postId?: string; releaseURL?: string });
    if (this.claimed) await this.mark(this.resumed && this.landed ? 'PARTLY' : 'PROCESSING');
  }

  // The failure to report, once the record says what it means. `resumes`: our
  // own workflow comes back for what is left, the frozen ones don't.
  async failed(err: any, resumes: boolean) {
    if (err?.type === 'published_with_error') {
      await this.mark('SENT', { postId: err.releaseId, releaseURL: err.releaseURL });
      return err;
    }
    const outcome = sendOutcome(err);
    if (outcome === 'unconfirmed') {
      await this.mark('UNCONFIRMED');
      return err;
    }
    const verdict = ['bad_body', 'refresh_token', 'disconnect'].includes(err?.type);
    if (verdict && this.provider.sending?.starts) this.landed = false;
    // an earlier story, or a video whose last step was refused
    const partly = this.landed || this.from === 'PARTLY' ||
      (this.from === 'PROCESSING' && !this.atDispatch && err?.type === 'bad_body');
    // our own trouble before the next part: the record still says where it was
    const untouched = !this.claimed && !this.landed && !outcome && !verdict;
    // unsettled: only a send that surely didn't publish is taken back
    if (untouched || (!partly && (!this.claimed || this.unsettled || outcome || verdict || neverSent(err)))) {
      await this.release();
      return err;
    }
    const reason = outcome === 'busy' ? `${platformName(this.identifier)} was too busy` : err?.message;
    // The stories before this one are out: finalizePost skips them next time.
    if (this.resumed && resumes && (outcome === 'busy' || err?.type === 'refresh_token')) {
      await this.mark('PARTLY');
      return ApplicationFailure.create({
        message: outcome === 'busy' ? partlyLive(this.identifier, reason) : reason,
        type: err.type, nonRetryable: true, details: [{ ...err.details?.[0], partly: true }],
      });
    }
    await this.mark('UNCONFIRMED');
    if (err?.type === 'disconnect') return err;
    return verdict || outcome === 'busy' ? new PartlyLive(this.identifier, reason) : new LostAnswer(this.identifier);
  }
}

type Provider = { identifier: string; sending?: SendRules };

// It is out, but the platform gave no id for it, so it gets no comments. The
// note tells the owner, also when the provider's own note was lost with the
// answer and the result comes from the record.
const noted = <R extends { status?: string; postId?: string; note?: string }>(identifier: string, result: R): R =>
  !result || result.postId || result.note || ['pending', 'ready'].includes(result.status!)
    ? result : { ...result, note: publishedWithoutId(identifier) };

// Wraps one publishing activity:
// - post, comment: the platform is asked to publish.
// - prepare: postPending. A provider without rules only prepares there.
// - finish: finalizePost, which carries on what the same run prepared.
// A provider that declares its rules claims the send at the request that
// publishes (send.rules.ts), any other when it is called (dispatching).
export async function sendOnce<T extends Outcome>(
  db: RunStore, provider: Provider, organizationId: string,
  step: 'post' | 'prepare' | 'comment' | 'finish', post: (Pick<Post, 'id' | 'group'> & { publishDate?: Date }) | undefined, run: () => Promise<T>
): Promise<T> {
  const context = Context.current();
  const { workflowExecution: { workflowId, runId }, workflowType } = context.info;
  const { identifier, sending } = provider;
  const patient = isOurWorkflow(workflowType);
  // The frozen workflows know neither: they would repeat it at once, five
  // times, and then say it may have been sent. bad_body stops them.
  const report = (failure: any) => !patient && ['busy', 'withdrawn'].includes(sendOutcome(failure)!)
    ? ApplicationFailure.create({ message: failure.message, type: 'bad_body', nonRetryable: true, details: failure.details })
    : failure;
  const root = step === 'post' || step === 'prepare' ? post : undefined;
  const rootId = root?.id ?? await runRoot(db, organizationId, workflowId);
  if (!rootId) throw report(new PostWithdrawn(identifier));
  const send = new PostSend(
    db, { organizationId, rootId, postId: post?.id ?? rootId, workflowId, runId, postGroup: post?.group },
    provider, !sending && step !== 'prepare',
    // the frozen workflows would fail the post instead of reading its date again
    patient ? root?.publishDate ?? (context as any)[READ_WITH] : undefined
  );
  try {
    const published = await send.begin(step === 'finish');
    if (published) {
      const result = noted(identifier, { status: post ? 'success' : 'completed', ...published });
      return (post ? [{ id: post.id, ...result }] : result) as T;
    }
    if (step !== 'finish') await send.allowed();
    (context as any)[SEND] = send;
    const result = await run();
    await send.settle(result);
    return (Array.isArray(result) ? result.map((one) => noted(identifier, one)) : noted(identifier, result as PendingCheckResponse)) as T;
  } catch (err) {
    throw report(await send.failed(err, patient));
  }
}

// finalizePost isn't given the post: the date our workflow read it with.
export const readWith = (publishDate: Date) => {
  (Context.current() as any)[READ_WITH] = publishDate;
};

// The provider is called next (guarded.publish.ts, facebook.publish.ts).
export const dispatching = () => currentSend()?.dispatch();

// A provider without rules sent one part of the post, and there is more.
export const partSent = () => {
  const send = currentSend();
  if (send) send.landed = true;
};

// checkPostStatus, while the platform works on the post: the record stays
// fresh, and a story refused after an earlier one is not "didn't go out".
export async function whileProcessing<T>(
  db: SendStore, { identifier }: Provider, organizationId: string, run: () => Promise<T>
): Promise<T> {
  const { workflowId } = Context.current().info.workflowExecution;
  const where = { organizationId, workflowId };
  await db.oursPostSend.updateMany({ where: { ...where, state: { in: OPEN } }, data: { updatedAt: new Date() } }).catch(() => {});
  try {
    return await run();
  } catch (err: any) {
    if (err?.type !== 'bad_body' || sendOutcome(err) ||
        !await db.oursPostSend.findFirst({ where: { ...where, state: 'PARTLY' }, select: { id: true } })) throw err;
    throw new PartlyLive(identifier, err.message);
  }
}

// An automatic repost or comment under a live post. It has no record, but its
// requests are not repeated after a lost answer either (send.rules.ts).
export function sendUnrecorded<T>(run: () => Promise<T>): Promise<T> {
  const nothing = async () => {};
  (Context.current() as any)[SEND] = { claim: nothing, release: nothing, dispatch: nothing };
  return run();
}

// updatePost: the platform's final word, also when it came from a status check.
export async function recordSent(db: SendStore, postId: string, releaseId: string, releaseURL: string) {
  const { workflowId } = Context.current().info.workflowExecution;
  const post = await db.post.findUnique({ where: { id: postId }, select: { organizationId: true } });
  if (!post) return;
  await db.oursPostSend.updateMany({
    where: { organizationId: post.organizationId, workflowId, postId }, data: { state: 'SENT', releaseId: releaseId || '', releaseURL: releaseURL || '' },
  });
}

export const SENDING_NOW_MESSAGE =
  'This post is being sent right now, so it can’t be changed or deleted. Check it in the calendar in a few minutes.';

// An owner's change must not overtake the platform: deleting would say
// "deleted" about a post that then appears, and a new time would send it twice.
// `calendarRefused` tells the calendar that nothing at all was saved.
export async function refuseWhileSending(
  db: SendStore, organizationId: string, posts: Prisma.PostWhereInput, calendarRefused = true
) {
  const targets = await db.post.findMany({
    where: { organizationId, parentPostId: null, deletedAt: null, ...posts }, select: { id: true, state: true },
  });
  if (!targets.length) return;
  const rows = await db.oursPostSend.findMany({
    where: {
      organizationId, rootId: { in: targets.map(({ id }) => id) },
      updatedAt: { gt: new Date(Date.now() - IN_PROGRESS_MS) }, state: { in: [...OPEN, 'SENT'] },
    },
    select: { rootId: true, state: true },
  });
  // sent, but the calendar doesn't show it yet
  const queued = (id: string) => targets.some(target => target.id === id && target.state === 'QUEUE');
  if (rows.some(({ rootId, state }) => state !== 'SENT' || queued(rootId))) {
    throw new BadRequestException({ statusCode: 400, message: SENDING_NOW_MESSAGE, calendarRefused, postSending: true });
  }
}

// A change to a scheduled post, with its check (refuseWhileSending) in the same
// step: see `pin`.
export async function asOneStep<T>(
  db: Pick<PrismaClient, '$transaction'>, change: (tx: Prisma.TransactionClient) => Promise<T>
) {
  for (let tries = 1; ; tries++) {
    try {
      return await db.$transaction(change, { isolationLevel: 'RepeatableRead' });
    } catch (err) {
      // another write to the post came first: look again
      if (tries === 3 || !(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2034') throw err;
    }
  }
}

// Asked before a queued post's older runs are ended. False while one of them
// is sending it, or has just sent it and the post isn't marked yet: a send from
// before the owner's last save doesn't count.
// A repeat sends under its own workflow id, so the run that replaces it can't
// take over what it prepared (begin). It is taken from it here first: from then
// on that can't be sent. Only a series that starts in the moment before it is
// ended, with no record yet, could still get through.
export async function canEndRuns(db: SendStore, organizationId: string, rootId: string) {
  await db.oursPostSend.updateMany({
    where: { organizationId, rootId, state: 'PREPARING', workflowId: { not: `post_${rootId}` } }, data: { runId: '' },
  });
  const post = await db.post.findFirst({ where: { organizationId, id: rootId }, select: { updatedAt: true } });
  return !post || !await db.oursPostSend.findFirst({
    where: {
      organizationId, rootId, updatedAt: { gt: new Date(Date.now() - IN_PROGRESS_MS) },
      OR: [{ state: { in: OPEN } }, { postId: rootId, state: { in: ['SENT', 'UNCONFIRMED'] }, updatedAt: { gt: post.updatedAt } }],
    },
    select: { id: true },
  });
}

// Marks whatever this run left open: nobody will hear how it ended.
export const settleOpen = (db: SendStore, organizationId: string, workflowId: string) => db.oursPostSend.updateMany({
  where: { organizationId, workflowId, state: { in: OPEN } }, data: { state: 'UNCONFIRMED' },
});

// How the post's own send ended, for a run that finds it late.
export const lastSend = (db: SendStore, organizationId: string, rootId: string) => db.oursPostSend.findFirst({
  where: { organizationId, rootId, postId: rootId, state: { not: 'PREPARING' } }, orderBy: { updatedAt: 'desc' },
  select: { state: true, releaseId: true, releaseURL: true },
});

// The owner scheduled the post again, knowing how the last send ended.
export async function clearSends(db: SendStore, organizationId: string, rootId: string) {
  await db.oursPostSend.deleteMany({
    where: {
      organizationId, rootId,
      OR: [
        { state: { in: ['SENT', 'UNCONFIRMED'] } },
        { state: { in: OPEN }, updatedAt: { lte: new Date(Date.now() - IN_PROGRESS_MS) } },
      ],
    },
  });
}
