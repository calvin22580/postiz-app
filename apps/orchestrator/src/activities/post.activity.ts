import { skippedCommentsMessage } from '@gitroom/nestjs-libraries/ours/publishing/skipped.comments'; // OURS (2026-12-16): terminal comment failure
import { skippedCommentId } from '../ours/unlinked.post'; // OURS (2026-12-16): avoid targeting unidentified posts
// OURS (2026-12-17): opt-in durable publishing guard.
import { requireOrdinaryDelivery } from '../ours/facebook.publish';
import { runNotice } from '../ours/delivery.notice';
import { guardedPublish, guardedStatus, recordHeldOutcome } from '../ours/guarded.publish';
import { holdBackForgotten, keepSearching, leaveUnsent, skipBadPost, waitingRepeats } from '../ours/late.post'; // OURS (2026-12-22): draft, stopped repeat, moved or late
import { atNextRepeat, handOver, nextRepeat } from '../ours/repeat.run'; // OURS (2026-12-24): a repeating post keeps its time of day
import { recordRunFailure } from '../ours/failed.comment'; // OURS (2026-12-22): a failed comment leaves its live post alone
import { canEndRuns, readWith, recordSent, sendOnce, sendUnrecorded, whileProcessing } from '@gitroom/nestjs-libraries/ours/publishing/post.send'; // OURS (2026-12-22): never publish twice
import { LiveWithError } from '@gitroom/nestjs-libraries/ours/publishing/send.errors'; // OURS (2026-12-22): a live post is never reported as not sent
import { endRepeats } from '@gitroom/nestjs-libraries/ours/publishing/post.run'; // OURS (2026-12-22): one series per repeating post
import { POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome'; // OURS (2026-12-22): our workflow for new runs
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Inject, Injectable } from '@nestjs/common';
import {
  Activity,
  ActivityMethod,
  TemporalService,
} from 'nestjs-temporal-core';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  NotificationService,
  NotificationType,
} from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { Integration, Post, State } from '@prisma/client';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { AuthTokenDetails } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { timer } from '@gitroom/helpers/utils/timer';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { TypedSearchAttributes } from '@temporalio/common';
import {
  organizationId,
  postId as postIdSearchParam,
} from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import {
  setHeartbeatDetails,
  withHeartbeat,
} from '@gitroom/nestjs-libraries/temporal/temporal.heartbeat';
import {
  BadBody,
  Disconnect,
  PublishedWithError,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';

// Drops fields the workflow and downstream activities never read — biggest wins are `error` (grows per retry) and `childrenPost` (Prisma side-loads it on every recursive row).
function slimPost(post: any) {
  if (!post) return post;
  const {
    error,
    childrenPost,
    tags,
    description,
    title,
    submittedForOrderId,
    submittedForOrganizationId,
    submittedForOrder,
    submittedForOrganization,
    lastMessageId,
    parentPostId,
    approvedSubmitForOrder,
    deletedAt,
    createdAt,
    updatedAt,
    payoutProblems,
    comments,
    errors,
    ...rest
  } = post;
  return rest;
}

// A genuinely missed occurrence (dead workflow) is only recovered by the
// missing-posts sweep, which runs every hour - so anything later than the
// sweep period plus retry margin is a stale anchor, not a missed publish.
const REANCHOR_GRACE_MS = 2 * 60 * 60 * 1000;

// A repeat post keeps its original anchor publishDate forever (updatePost only
// flips the state, the calendar expands occurrences virtually). If the workflow
// gets that raw past date, any (re)start - an accidental edit resetting the
// state to QUEUE, or a missing-posts sweep poke - sleeps 0 and publishes
// instantly, machine-gunning the channel. Roll the returned date forward to the
// next occurrence on the anchor grid instead, so fresh starts wait for the next
// real occurrence. Only for the initial QUEUE run: repeat chain children
// (postNow) run against a PUBLISHED post and must keep publishing immediately.
// Occurrences missed within the grace window still catch up and post.
function reanchorInterval(post: any) {
  if (!post?.intervalInDays || post.state !== State.QUEUE) {
    return post;
  }

  const interval = post.intervalInDays * 24 * 60 * 60 * 1000;
  const late = Date.now() - new Date(post.publishDate).getTime();
  if (late <= REANCHOR_GRACE_MS) {
    return post;
  }

  const next =
    new Date(post.publishDate).getTime() +
    Math.ceil(late / interval) * interval;

  return { ...post, publishDate: new Date(next) };
}

@Injectable()
@Activity()
export class PostActivity {
  @Inject(PrismaService) private readonly publishDb: PrismaService; // OURS (2026-12-17): share the worker's client

  constructor(
    private _postService: PostsService,
    private _notificationService: NotificationService,
    private _integrationManager: IntegrationManager,
    private _integrationService: IntegrationService,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _webhookService: WebhooksService,
    private _temporalService: TemporalService,
    private _subscriptionService: SubscriptionService
  ) {}

  @ActivityMethod()
  async getIntegrationById(orgId: string, id: string) {
    return this._integrationService.getIntegrationById(orgId, id);
  }

  @ActivityMethod()
  async searchForMissingThreeHoursPosts() {
    return keepSearching(async () => { // OURS (2026-12-22): the search itself never ends
    await holdBackForgotten(this.publishDb, this._notificationService); // OURS (2026-12-22): never sent, and nobody was told
    const list = [...await this._postService.searchForMissingThreeHoursPosts(), ...await waitingRepeats(this.publishDb)]; // OURS (2026-12-22): repeats older than the search
    let failed: unknown; // OURS (2026-12-22)
    for (const post of list) {
      try { // OURS (2026-12-22): one bad post never stops the others
      // the list can be long, the post may have been published since it was loaded
      const current = await this._postService.getPostState(post.id);
      if (current?.state !== 'QUEUE') {
        continue;
      }

      if (post.intervalInDays && !await canEndRuns(this.publishDb, post.organizationId, post.id)) continue; // OURS (2026-12-22): its old series is sending it, or just did
      if (post.intervalInDays) await endRepeats(this._temporalService, post.id); // OURS (2026-12-22): saved again, but its old series wasn't ended
      await this._temporalService.client
        .getRawClient()
        .workflow.signalWithStart(POST_WORKFLOW, { // OURS (2026-12-22): was 'postWorkflowV113'
          workflowId: `post_${post.id}`,
          taskQueue: 'main',
          signal: 'poke',
          workflowIdConflictPolicy: 'USE_EXISTING',
          signalArgs: [],
          args: [
            {
              taskQueue: post.integration.providerIdentifier
                .split('-')[0]
                .toLowerCase(),
              postId: post.id,
              organizationId: post.organizationId,
            },
          ],
          typedSearchAttributes: new TypedSearchAttributes([
            {
              key: postIdSearchParam,
              value: post.id,
            },
            {
              key: organizationId,
              value: post.organizationId,
            },
          ]),
        });
      } catch (err) { skipBadPost(post.id, err); failed = err; } // OURS (2026-12-22)
    }
    if (failed) throw failed; // OURS (2026-12-22): tried again in two minutes
    }); // OURS (2026-12-22)
  }

  // true when it is the first post of its channel with a note
  @ActivityMethod()
  async setPostNote(id: string, note: string) {
    return this._postService.setNote(id, note);
  }

  @ActivityMethod()
  async updatePost(id: string, postId: string, releaseURL: string) {
    // OURS (2026-12-17): a confirmed Calendar receipt already committed this update.
    if (await guardedStatus(this.publishDb, this._postService, id, { releaseId: postId, releaseURL })) return;
    // OURS (2026-12-16): only the unsent comment failed, never its live parent.
    if (!releaseURL && postId === skippedCommentId(id)) {
      await this._postService.changeState(
        id,
        'ERROR',
        skippedCommentsMessage
      );
      return;
    }
    await this._postService.updatePost(id, postId, releaseURL);
    await recordSent(this.publishDb, id, postId, releaseURL); // OURS (2026-12-22): also when a status check found it
  }

  @ActivityMethod()
  async getPost(orgId: string, postId: string) {
    if (process.env.STRIPE_SECRET_KEY) {
      const subscription = await this._subscriptionService.getSubscription(
        orgId
      );
      if (!subscription) {
        return false;
      }
    }
    const post = await this._postService.getPostById(postId, orgId);
    if (post.deletedAt) {
      return false;
    }

    return atNextRepeat(this.publishDb, post); // OURS (2026-12-24): was reanchorInterval
  }

  // OURS (2026-12-24): when a repeating post goes out next, for oursPostWorkflowV2
  @ActivityMethod()
  async nextRepeat(orgId: string, postId: string, from: number, sent?: number) {
    return nextRepeat(this.publishDb, orgId, postId, from, sent);
  }

  @ActivityMethod()
  async getPostsList(orgId: string, postId: string) {
    if (process.env.STRIPE_SECRET_KEY) {
      const subscription = await this._subscriptionService.getSubscription(
        orgId
      );
      if (!subscription) {
        return [];
      }
    }

    const getPosts = await this._postService.getPostsRecursively(
      postId,
      true,
      orgId
    );
    if (!getPosts || getPosts.length === 0 || getPosts[0].parentPostId) {
      return [];
    }
    if (await leaveUnsent(this.publishDb, this._notificationService, getPosts[0])) return []; // OURS (2026-12-22): never send a post put back to draft, moved later, long overdue, or whose repeat was turned off, while its run slept

    // only the root drives the pre-publish sleep and the repeat schedule,
    // the rest are comments
    const [root, ...comments] = getPosts.map(slimPost);
    if (await handOver(this.publishDb, this._temporalService, root)) return [{ ...root, state: State.QUEUE }]; // OURS (2026-12-24): a series on an earlier version of our workflow
    return [await atNextRepeat(this.publishDb, root), ...comments]; // OURS (2026-12-24): was reanchorInterval
  }

  @ActivityMethod()
  async isCommentable(integration: Integration) {
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    return !!getIntegration.comment;
  }

  @ActivityMethod()
  async postComment(
    postId: string,
    lastPostId: string | undefined,
    integration: Integration,
    posts: Post[]
  ) {
    // OURS (2026-12-16): no successful result for updatePost on any queue version.
    if (!postId) throw new BadBody(integration.providerIdentifier, '{}', '{}', skippedCommentsMessage);
    integration = await this._integrationService.decryptTokens(integration);

    // kept only for in-flight postWorkflowV108 runs, which set a
    // heartbeatTimeout on this activity - removing the sender would kill
    // them. Under V109+ (no heartbeatTimeout) this is a no-op and can be
    // dropped once all V108 executions have drained
    return withHeartbeat(() =>
      this.handleDisconnect(integration, () => sendOnce(this.publishDb, this._integrationManager.getSocialIntegration(integration.providerIdentifier), integration.organizationId, 'comment', posts[0], async () => { // OURS (2026-12-22): never publish twice
        const getIntegration = this._integrationManager.getSocialIntegration(
          integration.providerIdentifier
        );

        const newPosts = await this._postService.updateTags(
          integration.organizationId,
          posts
        );

        await requireOrdinaryDelivery(this.publishDb, integration); // OURS (2026-12-17): queued comments
        return getIntegration.comment(
          integration.internalId,
          postId,
          lastPostId,
          integration.token,
          await Promise.all(
            (newPosts || []).map(async (p) => ({
              id: p.id,
              message: stripHtmlValidation(
                getIntegration.editor,
                p.content,
                true,
                false,
                !/<\/?[a-z][\s\S]*>/i.test(p.content),
                getIntegration.mentionFormat
              ),
              settings: JSON.parse(p.settings || '{}'),
              media: await this._postService.updateMedia(
                p.id,
                JSON.parse(p.image || '[]'),
                getIntegration?.convertToJPEG || false,
                true, integration.organizationId // OURS (2026-12-21): comment media from this organisation only
              ),
            }))
          ),
          integration
        );
      })) // OURS (2026-12-22)
    );
  }

  @ActivityMethod()
  async postSocial(integration: Integration, posts: Post[]) {
    return this.postSocialInternal(integration, posts, false);
  }

  // Used by postWorkflowV106 and up: providers that implement `postPending`
  // return a `pending` response the workflow resolves via checkPostStatus /
  // finalizePost. Older workflow versions keep calling `postSocial` and get
  // the old blocking behavior.
  @ActivityMethod()
  async postSocialPending(integration: Integration, posts: Post[]) {
    return this.postSocialInternal(integration, posts, true);
  }

  // For the providers with refreshRepeat: a token the platform rejects on the
  // finalize call means nothing was published, so the token is refreshed and
  // the call runs once more here, inside the activity. The workflows - frozen
  // once on main - refresh the token as well, but then go back to
  // checkPostStatus first, where a provider that arms and confirms its create
  // finds its own confirmed attempt and stops with a "may have already
  // published" warning for a post that was never created. When the token
  // cannot be refreshed the error goes to the workflow like before.
  private async refreshAndRepeat<T>(
    integration: Integration,
    func: (integration: Integration) => Promise<T>
  ): Promise<T> {
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    try {
      return await func(integration);
    } catch (err) {
      if (!(err instanceof RefreshToken) || !getIntegration.refreshRepeat) {
        throw err;
      }

      setHeartbeatDetails(`${integration.providerIdentifier}: refresh token`);
      const refresh = await this._refreshIntegrationService
        .refresh(integration, err.message || '')
        .catch(() => false as const);
      if (!refresh || !refresh.accessToken) {
        throw err;
      }

      if (getIntegration.refreshWait) {
        await timer(10000);
      }

      return func({
        ...integration,
        token: refresh.accessToken,
        refreshToken: refresh.refreshToken || integration.refreshToken,
      });
    }
  }

  // A Disconnect error means the platform will keep rejecting this channel no
  // matter how many token refreshes (e.g. TikTok's daily active user cap):
  // mark the channel as needing a re-connect and notify the user, then rethrow
  // as BadBody so every workflow version - frozen once on main - treats it as
  // a terminal error without needing a new workflow.
  private async handleDisconnect<T>(
    integration: Integration,
    func: () => Promise<T>
  ): Promise<T> {
    try {
      return await func();
    } catch (err) {
      if (err instanceof Disconnect) {
        try {
          await this._integrationService.disconnectChannel(
            integration.organizationId,
            integration,
            err.message
          );
        } catch (e) {
          /**empty**/
        }

        throw new BadBody(
          integration.providerIdentifier,
          JSON.stringify({}),
          Buffer.from('{}'),
          err.message
        );
      }

      // The post is live but a follow-up mutation failed: keep its platform
      // id / URL on the post, then fail it as BadBody like any other error.
      if (err instanceof PublishedWithError) {
        try {
          await this._postService.updateResolvedRelease(
            err.postDbId,
            integration.organizationId,
            err.releaseId,
            err.releaseURL
          );
        } catch (e) {
          /**empty**/
        }

        throw new LiveWithError(integration.providerIdentifier, err.message); // OURS (2026-12-22): it is live, was a BadBody
      }

      throw err;
    }
  }

  private async postSocialInternal(
    integration: Integration,
    posts: Post[],
    allowPending: boolean
  ) {
    // The channel still holds the account id of the login step: no page was
    // selected, so the platform would reject the post. Thrown as BadBody so
    // every workflow version - frozen once on main - fails the post with this
    // message without needing a new workflow. A finished channel can hold the
    // page id in both fields, so a provider that knows its page ids is asked.
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    if (
      getIntegration?.pageRequiredToPost &&
      !!integration.rootInternalId &&
      integration.internalId === integration.rootInternalId &&
      !getIntegration.isPageId?.(integration.internalId)
    ) {
      throw new BadBody(
        integration.providerIdentifier,
        JSON.stringify({}),
        Buffer.from('{}'),
        'The connection of this channel was not finished. Please finish connecting it and select the page or account to post to, then try again.'
      );
    }

    integration = await this._integrationService.decryptTokens(integration);

    // kept only for in-flight postWorkflowV108 runs, which set a
    // heartbeatTimeout on this activity - removing the sender would kill
    // them. Under V109+ (no heartbeatTimeout) this is a no-op and can be
    // dropped once all V108 executions have drained
    return withHeartbeat(() =>
      this.handleDisconnect(integration, () =>
        sendOnce(this.publishDb, getIntegration, integration.organizationId, allowPending && getIntegration.postPending ? 'prepare' : 'post', posts[0], () => // OURS (2026-12-22): never publish twice
        this.postSocialBody(integration, posts, allowPending)
        ) // OURS (2026-12-22)
      )
    );
  }

  private async postSocialBody(
    integration: Integration,
    posts: Post[],
    allowPending: boolean
  ) {
    // Stage markers: whatever ran last is what a timed-out activity reports.
    // Providers that go through this.fetch overwrite these with the exact URL;
    // the ones on their own HTTP client (x, youtube, bluesky) are still
    // narrowed down to the step they hung on.
    setHeartbeatDetails('subscription lookup');
    if (process.env.STRIPE_SECRET_KEY) {
      const subscription = await this._subscriptionService.getSubscription(
        integration.organizationId
      );

      if (!subscription) {
        throw new Error('No active subscription found for this organization.');
      }
    }

    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    setHeartbeatDetails('update tags');
    const newPosts = await this._postService.updateTags(
      integration.organizationId,
      posts
    );

    setHeartbeatDetails('resolve media');
    const mappedPosts = await Promise.all(
      (newPosts || []).map(async (p) => ({
        id: p.id,
        message: stripHtmlValidation(
          getIntegration.editor,
          p.content,
          true,
          false,
          !/<\/?[a-z][\s\S]*>/i.test(p.content),
          getIntegration.mentionFormat,
          !!getIntegration.inlineImages?.(JSON.parse(p.settings || '{}'))
        ),
        settings: JSON.parse(p.settings || '{}'),
        media: await this._postService.updateMedia(
          p.id,
          JSON.parse(p.image || '[]'),
          getIntegration?.convertToJPEG || false,
          true, integration.organizationId // OURS (2026-12-17): protect approved media on dispatch
        ),
      }))
    );

    setHeartbeatDetails(`${integration.providerIdentifier}: publish`);
    // OURS (2026-12-17): only unguarded calls fall through to the normal provider.
    const guarded = await guardedPublish(this.publishDb, integration, posts, mappedPosts);
    const postNow = guarded ? guarded :
      allowPending && getIntegration.postPending
        ? await getIntegration.postPending(
            integration.internalId,
            integration.token,
            mappedPosts,
            integration
          )
        : await getIntegration.post(
            integration.internalId,
            integration.token,
            mappedPosts,
            integration
          );

    // The post is already published at this point: the streak is best-effort,
    // failing the activity here would retry it and publish again.
    setHeartbeatDetails(`${integration.providerIdentifier}: published, streak`);
    try {
      await this._temporalService.client
        .getRawClient()
        .workflow.start('streakWorkflowV2', {
          args: [{ organizationId: integration.organizationId }],
          workflowId: `streak_${integration.organizationId}`,
          taskQueue: 'main',
          // Keep a running streak, it checks for newer posts before it ends
          workflowIdConflictPolicy: 'USE_EXISTING',
          typedSearchAttributes: new TypedSearchAttributes([
            {
              key: organizationId,
              value: integration.organizationId,
            },
          ]),
        });
    } catch (err) {
      /**empty**/
    }

    return postNow;
  }

  @ActivityMethod()
  async checkPostStatus(integration: Integration, pendingData: any) {
    integration = await this._integrationService.decryptTokens(integration);
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    return this.handleDisconnect(integration, () =>
      whileProcessing(this.publishDb, getIntegration, integration.organizationId, () => // OURS (2026-12-22): never publish twice
      getIntegration.checkPostStatus(integration.token, pendingData, integration)
      ) // OURS (2026-12-22)
    );
  }

  @ActivityMethod()
  async finalizePost(integration: Integration, pendingData: any) {
    integration = await this._integrationService.decryptTokens(integration);
    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    return withHeartbeat(() =>
      this.handleDisconnect(integration, () =>
        sendOnce(this.publishDb, getIntegration, integration.organizationId, 'finish', undefined, () => // OURS (2026-12-22): never publish twice
        this.refreshAndRepeat(integration, async (current) => {
          await requireOrdinaryDelivery(this.publishDb, current); // OURS (2026-12-17): pending stories and retries
          return getIntegration.finalizePost(current.token, pendingData, current);
        })
        ) // OURS (2026-12-22)
      )
    );
  }

  // OURS (2026-12-27): finalizePost for a repeating post, which is not sent once its owner has moved it
  @ActivityMethod()
  async finalizeRepeat(integration: Integration, pendingData: any, publishDate: Date) {
    readWith(publishDate);
    return this.finalizePost(integration, pendingData);
  }

  @ActivityMethod()
  async inAppNotification(
    orgId: string,
    subject: string,
    message: string,
    sendEmail = false,
    digest = false,
    type: NotificationType = 'success'
  ) {
    ({ subject, message } = await runNotice(this.publishDb, orgId, subject, message, type)); // OURS (2026-12-17, 2026-12-22): neutral timeout notice, and which post it is about
    await this._notificationService.inAppNotification(
      orgId,
      subject,
      message,
      sendEmail,
      digest,
      type
    );
  }

  @ActivityMethod()
  async globalPlugs(integration: Integration) {
    return this._postService.checkPlugs(
      integration.organizationId,
      integration.providerIdentifier,
      integration.id
    );
  }

  @ActivityMethod()
  async changeState(id: string, state: State, err?: any, body?: any) {
    if (state === 'ERROR' && await recordHeldOutcome(this.publishDb, this._postService, id, body, err)) return; // OURS (2026-12-22): protect newer revisions, receipts and posts no longer queued
    if (state === 'ERROR' && await recordRunFailure(this.publishDb, this._postService, id, err, body)) return; // OURS (2026-12-22): only the comment failed
    await this._postService.changeState(id, state, err, body);
  }

  @ActivityMethod()
  async internalPlugs(integration: Integration, settings: any) {
    return this._postService.checkInternalPlug(
      integration,
      integration.organizationId,
      integration.id,
      settings
    );
  }

  @ActivityMethod()
  async sendWebhooks(postId: string, orgId: string, integrationId: string) {
    if (!postId) return; // OURS (2026-12-16): a blank release ID could match another post
    // Webhooks are best-effort and run after the post already published, so a
    // failure here must not fail the workflow.
    try {
      const webhooks = (await this._webhookService.getWebhooks(orgId)).filter(
        (f) => {
          return (
            f.integrations.length === 0 ||
            f.integrations.some((i) => i.integration.id === integrationId)
          );
        }
      );

      if (webhooks.length === 0) {
        return;
      }

      const post = await this._postService.getPostByForWebhookId(
        postId,
        integrationId
      );
      await Promise.all(
        webhooks.map(async (webhook) => {
          try {
            // webhook.url is validated at save time, but DNS can change
            // between then and now - pin resolution like every other
            // user-influenced outbound request.
            await fetch(webhook.url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(post),
              // @ts-ignore — undici option, not in lib.dom fetch types
              dispatcher: getSsrfSafeDispatcher(),
            });
          } catch (e) {
            /**empty**/
          }
        })
      );
    } catch (err) {
      /**empty**/
    }
  }
  @ActivityMethod()
  async processPlug(data: {
    plugId: string;
    postId: string;
    delay: number;
    totalRuns: number;
    currentRun: number;
  }) {
    return sendUnrecorded(() => this._integrationService.processPlugs(data)); // OURS (2026-12-22): never publish twice
  }

  @ActivityMethod()
  async processInternalPlug(data: {
    post: string;
    originalIntegration: string;
    integration: string;
    plugName: string;
    orgId: string;
    delay: number;
    information: any;
  }) {
    await sendUnrecorded(() => this._integrationService.processInternalPlug(data)); // OURS (2026-12-22): never publish twice
  }

  @ActivityMethod()
  async refreshToken(
    integration: Integration
  ): Promise<false | AuthTokenDetails> {
    // The workflows call this from their catch block, an error thrown here
    // would fail the whole run: a token that cannot be read is answered like
    // a refresh that did not work, without flagging the channel
    try {
      integration = await this._integrationService.decryptTokens(integration);
    } catch (err) {
      console.error(
        `Could not read the tokens of integration ${integration?.id}:`,
        (err as Error)?.message
      );
      return false;
    }

    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    try {
      const refresh = await this._refreshIntegrationService.refresh(
        integration
      );
      if (!refresh) {
        return false;
      }

      if (getIntegration.refreshWait) {
        await timer(10000);
      }

      return refresh;
    } catch (err) {
      await this._refreshIntegrationService.setBetweenSteps(
        integration,
        (err as Error)?.message || ''
      );
      return false;
    }
  }

  @ActivityMethod()
  async refreshTokenWithCause(
    integration: Integration,
    cause: string
  ): Promise<false | AuthTokenDetails> {
    // The workflows call this from their catch block, an error thrown here
    // would fail the whole run: a token that cannot be read is answered like
    // a refresh that did not work, without flagging the channel
    try {
      integration = await this._integrationService.decryptTokens(integration);
    } catch (err) {
      console.error(
        `Could not read the tokens of integration ${integration?.id}:`,
        (err as Error)?.message
      );
      return false;
    }

    const getIntegration = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    try {
      const refresh = await this._refreshIntegrationService.refresh(
        integration,
        cause
      );
      if (!refresh) {
        return false;
      }

      if (getIntegration.refreshWait) {
        await timer(10000);
      }

      return refresh;
    } catch (err) {
      await this._refreshIntegrationService.setBetweenSteps(
        integration,
        cause || (err as Error)?.message || ''
      );
      return false;
    }
  }
}
