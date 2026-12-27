import { pageHoldMessage, assertChangeable, assertEditable, cancelIntent, prepareCalendarWrite } from '@gitroom/nestjs-libraries/ours/publishing/calendar.intent'; // OURS (2026-12-17): guard ordinary Calendar intents
import { asOneStep, canEndRuns, clearSends } from '@gitroom/nestjs-libraries/ours/publishing/post.send'; // OURS (2026-12-22): never publish twice
import { missedMessage, notSentMessage } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome'; // OURS (2026-12-22): never publish twice
import { standardSchedule } from '@gitroom/nestjs-libraries/ours/plans/standard.write'; // OURS (2026-12-17): verify new schedules at commit
import { recordSkippedComments } from '@gitroom/nestjs-libraries/ours/publishing/skipped.comments'; // OURS (2026-12-16): keep confirmed parents published
import { TEAM_COMMENTS } from '@gitroom/nestjs-libraries/ours/preview/visitor.comment'; // OURS (2026-12-27): who reads a visitor's comment
import { publicPreview, savePreviewComment } from '@gitroom/nestjs-libraries/ours/connector/preview.repository'; // OURS (2026-12-15): public thread policy
import { listWithRepeating } from '@gitroom/nestjs-libraries/ours/publishing/repeating.posts'; // OURS (2026-12-22): repeating posts and the date window in the list view
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import type { Prisma } from '@prisma/client'; // OURS (2026-12-12): optional calendar transaction
import { Injectable } from '@nestjs/common';
import { Post as PostBody } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import {
  APPROVED_SUBMIT_FOR_ORDER,
  CreationMethod,
  Integration,
  Post,
  State,
} from '@prisma/client';
import { GetPostsDto } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.dto';
import { GetPostsListDto } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.list.dto';
import { SearchPostsDto } from '@gitroom/nestjs-libraries/dtos/posts/search.posts.dto';
import striptags from 'striptags';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import weekOfYear from 'dayjs/plugin/weekOfYear';
import isSameOrAfter from 'dayjs/plugin/isSameOrAfter';
import utc from 'dayjs/plugin/utc';
import { v4 as uuidv4 } from 'uuid';
import { capitalize } from 'lodash';
import { CreateTagDto } from '@gitroom/nestjs-libraries/dtos/posts/create.tag.dto';
import {
  EncryptionService,
  integrationEncryptedFields,
} from '@gitroom/nestjs-libraries/services/encryption.service';

dayjs.extend(isoWeek);
dayjs.extend(weekOfYear);
dayjs.extend(isSameOrAfter);
dayjs.extend(utc);

@Injectable()
export class PostsRepository {
  constructor(
    private _post: PrismaRepository<'post' | 'oursPlanSubscription' | 'oursPreviewBlock' | '$transaction' | keyof import('@gitroom/nestjs-libraries/ours/publishing/facebook.authority').PageStore>, // OURS (2026-12-17): resolve stored destinations
    private _popularPosts: PrismaRepository<'popularPosts'>,
    private _comments: PrismaRepository<'comments' | '$transaction' | 'oursPreviewBlock'>, // OURS (2026-12-15): recheck preview on write
    private _tags: PrismaRepository<'tags'>,
    private _tagsPosts: PrismaRepository<'tagsPosts'>,
    private _errors: PrismaRepository<'errors'>,
    private _encryptionService: EncryptionService
  ) {}

  // A post that was loaded with its whole channel carries the tokens of the
  // channel the way they are stored, so they are decrypted like in the
  // integration repository
  private async decryptIntegration<T extends { integration?: Integration | null }>(
    post: T | null
  ) {
    return post?.integration
      ? {
          ...post,
          integration: await this._encryptionService.decryptFields(
            post.integration,
            integrationEncryptedFields
          ),
        }
      : post;
  }

  searchForMissingThreeHoursPosts() {
    return this._post.model.post.findMany({
      where: {
        integration: {
          refreshNeeded: false,
          inBetweenSteps: false,
          disabled: false,
          deletedAt: null,
        },
        publishDate: {
          gte: dayjs.utc().subtract(2, 'day').toDate(),
          lt: dayjs.utc().add(65, 'minute').toDate(), // OURS (2026-12-22): was now; also a post due before the next search whose run never started
        },
        state: 'QUEUE',
        deletedAt: null,
        parentPostId: null,
      },
      select: {
        id: true,
        organizationId: true,
        integration: {
          select: {
            providerIdentifier: true,
          },
        },
        publishDate: true,
        intervalInDays: true, // OURS (2026-12-22): to end the runs of its later dates
      },
    });
  }

  // OURS (2026-12-22): the owner chose to send it again (ours/publishing/post.send.ts)
  clearSends(orgId: string, id: string) {
    return clearSends(this._post.model, orgId, id);
  }
  canEndRuns(orgId: string, id: string) { return canEndRuns(this._post.model, orgId, id); } // OURS (2026-12-22): never cut off a send

  getPostState(id: string) {
    return this._post.model.post.findUnique({
      where: {
        id,
        deletedAt: null,
      },
      select: {
        // OURS (2026-12-17): scope frozen ID-only activity callbacks internally.
        organizationId: true,
        integration: { select: { providerIdentifier: true } },
        state: true,
        intervalInDays: true, // OURS (2026-12-22): a stopped repeat is read without the channel's credentials
        publishDate: true, // OURS (2026-12-22): a post moved later
      },
    });
  }

  getOldPosts(orgId: string, date: string) {
    return this._post.model.post.findMany({
      where: {
        integration: {
          refreshNeeded: false,
          inBetweenSteps: false,
          disabled: false,
        },
        organizationId: orgId,
        publishDate: {
          lte: dayjs(date).toDate(),
        },
        deletedAt: null,
        parentPostId: null,
      },
      orderBy: {
        publishDate: 'desc',
      },
      select: {
        id: true,
        content: true,
        publishDate: true,
        releaseURL: true,
        state: true,
        integration: {
          select: {
            id: true,
            name: true,
            providerIdentifier: true,
            picture: true,
            type: true,
          },
        },
      },
    });
  }

  async updateImages(id: string, images: string, orgId?: string) {
    if (orgId) await assertEditable(this._post.model, orgId, id); // OURS (2026-12-17): never rewrite an approved photo
    return this._post.model.post.update({
      where: {
        id, organizationId: orgId, // OURS (2026-12-17): match the requesting organisation
      },
      data: {
        image: images,
      },
    });
  }

  getPostUrls(orgId: string, ids: string[]) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        id: {
          in: ids,
        },
      },
      select: {
        id: true,
        releaseURL: true,
      },
    });
  }

  // Post.error persists the raw serialized workflow failure; only curated
  // provider messages are surfaced to the calendar and the public API —
  // bad_body failures whose message came from a provider handleErrors
  // mapping or a hand-written provider throw (unmapped API responses carry
  // the 'Unknown Error' placeholder instead). Internal debug strings (e.g.
  // 'No Post') and unmapped failures come out as null, except the two
  // unconfirmed-post strings, which get the notification's text, and the
  // reconnect / disabled channel stops, which get a fixed text.
  private curatedError(
    error?: string | null,
    integration?: { providerIdentifier: string; name: string }
  ): string | null {
    if (!error) {
      return null;
    }
    // OURS (2026-12-17): allow only our fixed hold guidance through this filter.
    if (error === pageHoldMessage) return pageHoldMessage;
    if (error === missedMessage || error === notSentMessage) return error; // OURS (2026-12-22): written for the owner
    // the post may be live, but the platform never gave a final status
    if (
      error === 'Could not confirm the post status' ||
      error === 'Could not publish after several attempts'
    ) {
      return `Your post was sent to ${capitalize(
        integration?.providerIdentifier
      )}, but we couldn't confirm it was published. Please check your ${
        integration?.name
      } account before posting again to avoid duplicates.`;
    }
    const reconnect = `We couldn't post to ${capitalize(
      integration?.providerIdentifier
    )} because your ${
      integration?.name
    } channel needs to be reconnected.`;
    if (error === 'Refresh channel needed') {
      return reconnect;
    }
    if (error === 'Channel disabled') {
      return `We couldn't post to ${capitalize(
        integration?.providerIdentifier
      )} because your ${integration?.name} channel is disabled.`;
    }
    try {
      const parsed = JSON.parse(error);
      const [type, message] = parsed?.cause?.failure?.message
        ? [parsed?.cause?.type, parsed?.cause?.failure?.message]
        : [
            parsed?.failure?.cause?.applicationFailureInfo?.type,
            parsed?.failure?.cause?.message,
          ];
      if (type === 'refresh_token') {
        return reconnect;
      }
      return (type === 'bad_body' || type === 'platform_busy') && message && message !== 'Unknown Error' // OURS (2026-12-22): platform_busy
        ? message
        : null;
    } catch (err) {
      return null;
    }
  }

  async getPosts(orgId: string, query: GetPostsDto) {
    // Use the provided start and end dates directly
    const startDate = dayjs.utc(query.startDate).toDate();
    const endDate = dayjs.utc(query.endDate).toDate();

    const whereBase = {
      AND: [
        {
          OR: [
            {
              organizationId: orgId,
            },
          ],
        },
      ],
      integration: {
        deletedAt: null as any,
        organizationId: orgId,
        ...(query.customer ? { customerId: query.customer } : {}),
      },
      deletedAt: null as Date | null,
      parentPostId: null as string | null,
    };

    const select = {
      id: true,
      content: true,
      publishDate: true,
      releaseURL: true,
      releaseId: true,
      state: true,
      error: true,
      note: true,
      intervalInDays: true,
      group: true,
      creationMethod: true,
      settings: true,
      tags: {
        where: {
          tag: {
            deletedAt: null as Date | null,
          },
        },
        select: {
          tag: true,
        },
      },
      integration: {
        select: {
          id: true,
          providerIdentifier: true,
          name: true,
          picture: true,
        },
      },
    };

    // The posts of the range and the repeating posts are loaded separately: as
    // one query ("in the range OR repeating") PostgreSQL can't use the
    // [organizationId, publishDate] index and reads every post of the
    // organization from disk, whatever the range is.
    const [inRange, repeating] = await Promise.all([
      this._post.model.post.findMany({
        where: {
          ...whereBase,
          publishDate: {
            gte: startDate,
            lte: endDate,
          },
          intervalInDays: null,
        },
        select,
      }),
      this._post.model.post.findMany({
        where: {
          ...whereBase,
          intervalInDays: {
            not: null,
          },
        },
        select,
      }),
    ]);

    const list = [...inRange, ...repeating];

    // This runs on the request thread, so keep it linear: push into one array
    // (spreading the accumulator on every post was quadratic and blocked the
    // event loop for seconds on large orgs), and expand repeating posts only
    // inside [startDate, endDate] instead of from their first publish date.
    const rangeStart = dayjs.utc(startDate);
    const rangeEnd = dayjs.utc(endDate);
    const result: any[] = [];

    for (const row of list) {
      const post = {
        ...row,
        // the stored error stays on the row after a retry succeeds
        error:
          row.state === 'ERROR'
            ? this.curatedError(row.error, row.integration)
            : null,
      };
      if (!post.intervalInDays || post.intervalInDays < 1) {
        result.push(post);
        continue;
      }

      const firstDate = dayjs.utc(post.publishDate);
      let occurrence = firstDate;
      if (rangeStart.isAfter(firstDate)) {
        const skip = Math.ceil(
          rangeStart.diff(firstDate, 'day', true) / post.intervalInDays
        );
        occurrence = firstDate.add(skip * post.intervalInDays, 'day');
      }

      while (!occurrence.isAfter(rangeEnd)) {
        result.push({
          ...post,
          publishDate: occurrence.toDate(),
          actualDate: post.publishDate,
        });
        occurrence = occurrence.add(post.intervalInDays, 'day');
      }
    }

    return result;
  }

  async getPostsList(orgId: string, query: GetPostsListDto) {
    const page = query.page || 0;
    const limit = query.limit || 20;
    const skip = page * limit;

    const stateFilter = query.state || 'all';
    const stateAndDate =
      stateFilter === 'scheduled'
        ? {
            state: State.QUEUE,
          }
        : stateFilter === 'draft'
        ? { state: State.DRAFT }
        : stateFilter === 'published'
        ? { state: State.PUBLISHED }
        : {
            state: {
              in: [State.QUEUE, State.DRAFT, State.PUBLISHED, State.ERROR],
            },
          };

    const orderDirection: 'asc' | 'desc' =
      stateFilter === 'published' ? 'desc' : 'asc';

    const where = {
      AND: [
        {
          OR: [
            {
              organizationId: orgId,
            },
          ],
        },
      ],
      ...stateAndDate,
      // Published posts were already posted (publishDate in the past), so fetch
      // all of them; everything else stays upcoming. Ordering handles the rest.
      // OURS (2026-12-22): the date window (ours/publishing/list.window.ts) is added in listWithRepeating, with the same now as repeating posts
      deletedAt: null as Date | null,
      parentPostId: null as string | null,
      intervalInDays: null as number | null,

      integration: {
        deletedAt: null as any,
        organizationId: orgId,
        ...(query.customer
          ? {
              customerId: query.customer,
            }
          : {}),
        ...(query.integrations
          ? {
              id: { in: query.integrations },
            }
          : {}),
      },
    };

    const [posts, total] = await listWithRepeating({ where, skip, limit, stateFilter, orderDirection, now: dayjs.utc().toDate() }, (page) => // OURS (2026-12-22): repeating posts once, at their next date
      this._post.model.post.findMany({
        orderBy: {
          publishDate: orderDirection,
        },
        ...page, // OURS (2026-12-22): this page's where, skip, take and order (upstream's, then id for posts of the same date)
        select: {
          id: true,
          content: true,
          publishDate: true,
          releaseURL: true,
          releaseId: true,
          state: true,
          error: true, // OURS (2026-12-21): failed posts in the list show their reason, as in Month
          intervalInDays: true,
          group: true,
          creationMethod: true,
          tags: {
            where: {
              tag: {
                deletedAt: null,
              },
            },
            select: {
              tag: true,
            },
          },
          integration: {
            select: {
              id: true,
              providerIdentifier: true,
              name: true,
              picture: true,
            },
          },
        },
      }),
      (countWhere) => this._post.model.post.count({ where: countWhere }) // OURS (2026-12-22)
    ); // OURS (2026-12-22)

    return {
      posts: posts.map((row) => ({ ...row, error: row.state === State.ERROR ? this.curatedError(row.error, row.integration) : null })), // OURS (2026-12-21): only a failed post's curated reason, as in Month
      total,
      page,
      limit,
      hasMore: skip + posts.length < total,
    };
  }

  async searchPosts(orgId: string, query: SearchPostsDto) {
    const limit = 20;
    const batch = 100;
    const rounds = 10;
    const keywords = query.keywords.toLowerCase();
    // \ % and _ are pattern characters in the database's contains
    const like = (value: string) => value.replace(/[\\%_]/g, '\\$&');
    const contains = {
      contains: like(query.keywords),
      mode: 'insensitive' as const,
    };
    // the editor stores & < > as HTML entities
    const escaped = query.keywords
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    // drops matches that only hit the HTML markup of the content
    const isMatch = (p: { content?: string | null }) =>
      striptags(p.content || '')
        .replace(/&gt;/gi, '>')
        .replace(/&lt;/gi, '<')
        .replace(/&amp;/gi, '&')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .toLowerCase()
        .includes(keywords);

    const filters = {
      organizationId: orgId,
      deletedAt: null as Date | null,
      ...(query.startDate || query.endDate
        ? {
            publishDate: {
              ...(query.startDate
                ? { gte: dayjs.utc(query.startDate).toDate() }
                : {}),
              ...(query.endDate
                ? { lte: dayjs.utc(query.endDate).toDate() }
                : {}),
            },
          }
        : {}),
      integration: {
        deletedAt: null as any,
        organizationId: orgId,
        ...(query.customer ? { customerId: query.customer } : {}),
        ...(query.integrations ? { id: { in: query.integrations } } : {}),
      },
    };

    // roots and their thread replies share group, integration and, normally,
    // publishDate, so ordering by them keeps the rows of one post together
    const rows = (skip: number) =>
      this._post.model.post.findMany({
        where: {
          ...filters,
          OR: [
            { content: contains },
            ...(escaped !== query.keywords
              ? [{ content: { ...contains, contains: like(escaped) } }]
              : []),
          ],
        },
        orderBy: [
          { publishDate: 'desc' },
          { group: 'asc' },
          { integrationId: 'asc' },
          { id: 'asc' },
        ],
        skip,
        take: batch,
        select: {
          group: true,
          integrationId: true,
          content: true,
        },
      });

    const keys: { group: string; integrationId: string }[] = [];
    const seen = new Set<string>();
    let lastKey = '';
    let cursor = query.cursor || 0;
    let hasMore = true;
    let done = false;
    for (let round = 0; round < rounds && !done; round++) {
      const batchRows = await rows(cursor);
      for (const row of batchRows) {
        const key = `${row.group}:${row.integrationId}`;
        if (keys.length === limit && key !== lastKey) {
          done = true;
          break;
        }
        cursor++;
        if (!seen.has(key) && isMatch(row)) {
          seen.add(key);
          lastKey = key;
          keys.push({ group: row.group, integrationId: row.integrationId! });
        }
      }
      if (!done && batchRows.length < batch) {
        hasMore = false;
        done = true;
      }
    }

    const roots = keys.length
      ? await this._post.model.post.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            parentPostId: null,
            OR: keys,
          },
          select: {
            id: true,
            content: true,
            publishDate: true,
            releaseURL: true,
            releaseId: true,
            state: true,
            intervalInDays: true,
            group: true,
            integrationId: true,
            creationMethod: true,
            tags: {
              where: {
                tag: {
                  deletedAt: null,
                },
              },
              select: {
                tag: true,
              },
            },
            integration: {
              select: {
                id: true,
                providerIdentifier: true,
                name: true,
                picture: true,
              },
            },
          },
        })
      : [];

    const posts = keys
      .map((k) =>
        roots.find(
          (p) => p.group === k.group && p.integrationId === k.integrationId
        )
      )
      .filter((p) => p);

    return { posts, hasMore, cursor };
  }

  async deletePost(orgId: string, group: string) {
    const cancelled = await cancelIntent(this._post.model, orgId, group); // OURS (2026-12-17): cancel only before claim
    if (cancelled) return cancelled;
    await this._post.model.post.updateMany({
      where: {
        organizationId: orgId,
        group,
      },
      data: {
        deletedAt: new Date(),
      },
    });

    return this._post.model.post.findFirst({
      where: {
        organizationId: orgId,
        group,
        parentPostId: null,
      },
      select: {
        id: true,
      },
    });
  }

  async getPostsByGroup(orgId: string, group: string) {
    const posts = await this._post.model.post.findMany({
      where: {
        group,
        ...(orgId ? { organizationId: orgId } : {}),
        deletedAt: null,
      },
      include: {
        integration: true,
        tags: {
          where: {
            tag: {
              deletedAt: null,
            },
          },
          select: {
            tag: true,
          },
        },
      },
    });

    return Promise.all(posts.map((p) => this.decryptIntegration(p)));
  }

  // the posts of the other channels in the batch, without the given group
  getPostsByBatch(orgId: string, batchId: string, exceptGroup: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        batchId,
        group: {
          not: exceptGroup,
        },
        deletedAt: null,
        integration: {
          deletedAt: null,
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  async getPost(
    id: string,
    includeIntegration = false,
    orgId?: string,
    isFirst?: boolean
  ) {
    const post = await this._post.model.post.findUnique({
      where: {
        id,
        ...(orgId ? { organizationId: orgId } : {}),
        deletedAt: null,
      },
      include: {
        ...(includeIntegration
          ? {
              integration: true,
              tags: {
                where: {
                  tag: {
                    deletedAt: null,
                  },
                },
                select: {
                  tag: true,
                },
              },
            }
          : {}),
        childrenPost: true,
      },
    });

    return this.decryptIntegration(post);
  }

  updatePost(id: string, postId: string, releaseURL: string) {
    return this._post.model.post.update({
      where: {
        id,
      },
      data: {
        state: 'PUBLISHED',
        releaseURL,
        releaseId: postId,
        publishedAt: new Date(),
      },
    });
  }

  async channelHasOtherNote(id: string) {
    const post = await this._post.model.post.findUnique({
      where: {
        id,
      },
      select: {
        integrationId: true,
      },
    });

    if (!post?.integrationId) {
      return false;
    }

    return !!(await this._post.model.post.findFirst({
      where: {
        integrationId: post.integrationId,
        id: {
          not: id,
        },
        note: {
          not: null,
        },
        deletedAt: null,
      },
      select: {
        id: true,
      },
    }));
  }

  setNote(id: string, note: string) {
    return this._post.model.post.update({
      where: {
        id,
      },
      data: {
        note,
      },
      select: {
        id: true,
      },
    });
  }

  updateReleaseId(
    id: string,
    orgId: string,
    releaseId: string,
    releaseURL?: string
  ) {
    return this._post.model.post.update({
      where: {
        id,
        organizationId: orgId,
        releaseId: 'missing',
      },
      data: {
        releaseId: String(releaseId),
        ...(releaseURL ? { releaseURL } : {}),
      },
    });
  }

  updateResolvedRelease(
    id: string,
    orgId: string,
    releaseId: string,
    releaseURL: string
  ) {
    return this._post.model.post.update({
      where: {
        id,
        organizationId: orgId,
      },
      data: {
        releaseId,
        releaseURL,
      },
    });
  }

  async changeState(id: string, state: State, err?: any, body?: any, orgId?: string) {
    if (orgId) await assertEditable(this._post.model, orgId, id); // OURS (2026-12-17): no status bypass
    // OURS (2026-12-16): workflows target the root even for failed comment writes.
    if (state === 'ERROR') {
      const published = await recordSkippedComments(this._post.model, id, err, body);
      if (published) return published;
    }
    // OURS (2026-12-17): public draft promotion also schedules a post.
    const write = async (tx?: Prisma.TransactionClient) => {
      if (orgId) await assertChangeable(tx ?? this._post.model, orgId, id); // OURS (2026-12-22): not while it is being sent
      return (tx ?? this._post.model).post.update({
      where: { id, organizationId: orgId },
      data: {
        state,
        ...(err
          ? { error: typeof err === 'string' ? err : JSON.stringify(err) }
          : {}),
      },
      include: {
        integration: {
          select: {
            providerIdentifier: true,
          },
        },
      },
    });
    }; // OURS (2026-12-22)

    const update = orgId && state === 'QUEUE'
      ? await standardSchedule(this._post.model, undefined, orgId, { id }, write)
      : orgId ? await asOneStep(this._post.model, write) // OURS (2026-12-22): with its check
      : await write();

    if (state === 'ERROR' && err && body) {
      try {
        await this._errors.model.errors.create({
          data: {
            message: typeof err === 'string' ? err : JSON.stringify(err),
            organizationId: update.organizationId,
            platform: update.integration.providerIdentifier,
            postId: update.id,
            body: typeof body === 'string' ? body : JSON.stringify(body),
          },
        });
      } catch (err) {}
    }

    return update;
  }

  getErrorsByPostIds(postIds: string[]) {
    return this._errors.model.errors.findMany({
      where: {
        postId: { in: postIds },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async changeDate(
    orgId: string,
    id: string,
    date: string,
    isDraft: boolean,
    action: 'schedule' | 'update' = 'schedule',
    tx?: Prisma.TransactionClient // OURS (2026-12-12): check and retry together
  ) {
    const write = async (client?: Prisma.TransactionClient) => { // OURS (2026-12-17): retry in the calendar transaction
      await assertChangeable(client ?? this._post.model, orgId, id); // OURS (2026-12-17, 2026-12-22): retry only via an approved edit, and not while it is being sent
      return (client ?? this._post.model).post.update({
      where: {
        organizationId: orgId,
        id,
      },
      data: {
        publishDate: dayjs(date).toDate(),
        // schedule: set state to QUEUE (or DRAFT if it was a draft)
        // update: don't change the state
        ...(action === 'schedule'
          ? {
              state: isDraft ? 'DRAFT' : 'QUEUE',
              releaseId: null,
              releaseURL: null,
              note: null,
            }
          : {}),
      },
    });
    }; // OURS (2026-12-22)
    return action === 'schedule' && !isDraft
      ? standardSchedule(this._post.model, tx, orgId, { id }, write)
      : tx ? write(tx) : asOneStep(this._post.model, write); // OURS (2026-12-22): with its check
  }

  countPostsFromDay(orgId: string, date: Date) {
    return this._post.model.post.count({
      where: {
        organizationId: orgId,
        publishDate: {
          gte: date,
        },
        OR: [
          {
            deletedAt: null,
            state: {
              in: ['QUEUE'],
            },
          },
          {
            state: 'PUBLISHED',
          },
        ],
      },
    });
  }

  countPostsOfOtherOrganizations(orgId: string, ids: string[]) {
    return this._post.model.post.count({
      where: {
        organizationId: {
          not: orgId,
        },
        id: {
          in: ids,
        },
      },
    });
  }

  async createOrUpdatePost(
    state: 'draft' | 'schedule' | 'now' | 'update',
    orgId: string,
    date: string,
    body: PostBody,
    tags: { value: string; label: string }[],
    creationMethod: CreationMethod,
    inter?: number,
    // Keep the existing group instead of rotating it, so open clients
    // (calendar) holding the group stay valid. Used by out-of-band updates
    // (agent / MCP / public API); the dashboard keeps the rotate-and-sweep.
    keepGroup = false,
    // Shared by the posts saved together for several channels, so opening one
    // of them in the editor brings the others.
    batchId?: string,
    tx?: Prisma.TransactionClient // OURS (2026-12-12): commit or roll back this channel as a unit
  ) {
    // OURS (2026-12-17): share the calendar transaction or protect a direct write.
    const save = async (tx?: Prisma.TransactionClient) => {
    // OURS (2026-12-17): include replacement IDs and group sweeps in the fence.
    const bind = await prepareCalendarWrite(this._post.model, tx, orgId, body, creationMethod, keepGroup, state);
    const postModel = (tx ?? this._post.model).post; // OURS (2026-12-12): all post reads and writes below use this transaction
    const posts: Post[] = [];
    const uuid = uuidv4();
    const group = keepGroup && body.group ? body.group : uuid;

    // an edited post stays in the batch it was created in, even when it is
    // saved on its own or with a group that was rotated since
    const ids = body.value.map((value) => value.id).filter(Boolean);
    const existingBatchId =
      body.group || ids.length
        ? (
            await postModel.findFirst({
              where: {
                organizationId: orgId,
                deletedAt: null,
                batchId: {
                  not: null,
                },
                OR: [
                  ...(body.group ? [{ group: body.group }] : []),
                  ...(ids.length ? [{ id: { in: ids } }] : []),
                ],
              },
              select: {
                batchId: true,
              },
            })
          )?.batchId
        : undefined;

    for (const value of body.value) {
      // only the first post of the thread is commented on, it carries the
      // automation. Left as it is when the caller doesn't send one.
      const automation =
        !posts.length && body.automationId !== undefined
          ? { automationId: body.automationId || null }
          : {};
      const updateData = (type: 'create' | 'update') => ({
        publishDate: dayjs(date).toDate(),
        integration: {
          connect: {
            id: body.integration.id,
            organizationId: orgId,
          },
        },
        ...(posts?.[posts.length - 1]?.id
          ? {
              parentPost: {
                connect: {
                  id: posts[posts.length - 1]?.id,
                },
              },
            }
          : type === 'update'
          ? {
              parentPost: {
                disconnect: true,
              },
            }
          : {}),
        content: value.content,
        delay: value.delay || 0,
        group,
        batchId: existingBatchId || batchId,
        intervalInDays: inter ? +inter : null,
        approvedSubmitForOrder: APPROVED_SUBMIT_FOR_ORDER.NO,
        ...(type === 'create' ? { creationMethod } : {}),
        ...(state === 'update'
          ? {}
          : {
              state:
                state === 'draft' ? ('DRAFT' as const) : ('QUEUE' as const),
            }),
        image: JSON.stringify(value.image),
        settings: JSON.stringify(body.settings),
        ...automation,
        organization: {
          connect: {
            id: orgId,
          },
        },
      });

      posts.push(
        await postModel.upsert({
          where: {
            id: value.id || uuidv4(),
          },
          create: { ...updateData('create') },
          update: {
            ...updateData('update'),
            lastMessage: {
              disconnect: true,
            },
            submittedForOrder: {
              disconnect: true,
            },
          },
        })
      );

      if (posts.length === 1) {
        await (tx ?? this._tagsPosts.model).tagsPosts.deleteMany({ // OURS (2026-12-12): include tag changes
          where: {
            post: {
              id: posts[0].id,
            },
          },
        });

        if (tags.length) {
          const tagsList = await (tx ?? this._tags.model).tags.findMany({ // OURS (2026-12-12): include tag changes
            where: {
              orgId: orgId,
              deletedAt: null,
              name: {
                in: tags.map((tag) => tag.label).filter((f) => f),
              },
            },
          });

          if (tagsList.length) {
            await postModel.update({
              where: {
                id: posts[posts.length - 1].id,
              },
              data: {
                tags: {
                  createMany: {
                    data: tagsList.map((tag) => ({
                      tagId: tag.id,
                    })),
                  },
                },
              },
            });
          }
        }
      }
    }

    // OURS (2026-12-12): a request can reuse another channel's group
    // for batching. If its root still exists after the save, leave its
    // thread alone. A moved root must still lose any omitted replies.
    const remainingRoot = body.group
      ? await postModel.findFirst({
          where: {
            organizationId: orgId,
            group: body.group,
            deletedAt: null,
            parentPostId: null,
          },
          select: { id: true, integrationId: true },
        })
      : undefined;
    const otherChannel = creationMethod === 'WEB' && remainingRoot && remainingRoot.integrationId !== body.integration.id;
    const previousPost = otherChannel ? undefined : remainingRoot?.id;

    if (body.group && !keepGroup && !otherChannel) {
      await postModel.updateMany({
        where: {
          organizationId: orgId,
          group: body.group,
          deletedAt: null,
        },
        data: {
          parentPostId: null,
          deletedAt: new Date(),
        },
      });
    }

    // keepGroup: the updated rows still carry the old group, so sweep only the
    // rows dropped from it (removed comments) by id instead of by group.
    if (body.group && keepGroup) {
      await postModel.updateMany({
        where: {
          organizationId: orgId,
          group: body.group,
          deletedAt: null,
          id: {
            notIn: posts.map((p) => p.id),
          },
        },
        data: {
          parentPostId: null,
          deletedAt: new Date(),
        },
      });
    }

    await bind?.(posts[0]); // OURS (2026-12-17): commit approval before dispatch
    return { previousPost, posts };
    };
    return state === 'draft' ? (tx ? save(tx) : asOneStep(this._post.model, save)) // OURS (2026-12-22): with its check
      : standardSchedule(this._post.model, tx, orgId, { state, body, inter }, save);
  }

  async submit(id: string, order: string, buyerOrganizationId: string) {
    return this._post.model.post.update({
      where: {
        id,
      },
      data: {
        submittedForOrderId: order,
        approvedSubmitForOrder: 'WAITING_CONFIRMATION',
        submittedForOrganizationId: buyerOrganizationId,
      },
      select: {
        id: true,
        description: true,
        submittedForOrder: {
          select: {
            messageGroupId: true,
          },
        },
      },
    });
  }

  updateMessage(id: string, messageId: string) {
    return this._post.model.post.update({
      where: {
        id,
      },
      data: {
        lastMessageId: messageId,
      },
    });
  }

  async getPostById(id: string, org?: string) {
    const post = await this._post.model.post.findUnique({
      where: {
        id,
        ...(org ? { organizationId: org } : {}),
      },
      include: {
        integration: true,
        submittedForOrder: {
          include: {
            posts: {
              where: {
                state: 'PUBLISHED',
              },
            },
            ordersItems: true,
            seller: {
              select: {
                id: true,
                account: true,
              },
            },
          },
        },
      },
    });

    return this.decryptIntegration(post);
  }

  private get postTimelineSelect() {
    return {
      id: true,
      state: true,
      publishDate: true,
      createdAt: true,
      updatedAt: true,
      deletedAt: true,
      releaseId: true,
      releaseURL: true,
      error: true,
      creationMethod: true,
      group: true,
      parentPostId: true,
    } as const;
  }

  getPostTimeline(id: string, org: string) {
    return this._post.model.post.findFirst({
      where: {
        id,
        organizationId: org,
      },
      select: {
        ...this.postTimelineSelect,
        integration: {
          select: {
            id: true,
            name: true,
            providerIdentifier: true,
            disabled: true,
            refreshNeeded: true,
            deletedAt: true,
          },
        },
        childrenPost: {
          select: this.postTimelineSelect,
          orderBy: { publishDate: 'asc' as const },
        },
        errors: {
          select: {
            id: true,
            platform: true,
            message: true,
            body: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' as const },
        },
      },
    });
  }

  findAllExistingCategories() {
    return this._popularPosts.model.popularPosts.findMany({
      select: {
        category: true,
      },
      distinct: ['category'],
    });
  }

  findAllExistingTopicsOfCategory(category: string) {
    return this._popularPosts.model.popularPosts.findMany({
      where: {
        category,
      },
      select: {
        topic: true,
      },
      distinct: ['topic'],
    });
  }

  findPopularPosts(category: string, topic?: string) {
    return this._popularPosts.model.popularPosts.findMany({
      where: {
        category,
        ...(topic ? { topic } : {}),
      },
      select: {
        content: true,
        hook: true,
      },
    });
  }

  createPopularPosts(post: {
    category: string;
    topic: string;
    content: string;
    hook: string;
  }) {
    return this._popularPosts.model.popularPosts.create({
      data: {
        category: 'category',
        topic: 'topic',
        content: 'content',
        hook: 'hook',
      },
    });
  }

  async getPostsCountsByDates(
    orgId: string,
    times: number[],
    date: dayjs.Dayjs
  ) {
    const dates = await this._post.model.post.findMany({
      where: {
        deletedAt: null,
        organizationId: orgId,
        publishDate: {
          in: times.map((time) => {
            return date.clone().add(time, 'minutes').toDate();
          }),
        },
      },
    });

    return times.filter(
      (time) =>
        date.clone().add(time, 'minutes').isAfter(dayjs.utc()) &&
        !dates.find((dateFind) => {
          return (
            dayjs
              .utc(dateFind.publishDate)
              .diff(date.clone().startOf('day'), 'minutes') == time
          );
        })
    );
  }

  // OURS (2026-12-15): one preview policy for public links and comments.
  getPublicPreview(id: string, orgId?: string) { // OURS (2026-12-16): scope member comments at lookup
    return publicPreview(this._post.model, id, orgId);
  }

  // OURS (2026-12-15): read comments in the same snapshot as visibility.
  getPreviewComments(id: string, orgId?: string) { // OURS (2026-12-27): everything for the post's own team, the team's comments for anyone else
    return this._comments.model.$transaction(async tx => {
      const posts = await publicPreview(tx, id, orgId);
      if (!posts.length) return [];
      return this.getCommentsForPosts(tx, posts[0].organizationId, posts.map(p => p.id), orgId ? {} : TEAM_COMMENTS);
    }, { isolationLevel: 'RepeatableRead' });
  }

  private getCommentsForPosts(tx: Prisma.TransactionClient, organizationId: string, postIds: string[], shown: Prisma.CommentsWhereInput) {
    return tx.comments.findMany({
      where: {
        ...shown,
        organizationId, // OURS (2026-12-15): match the preview team
        postId: {
          in: postIds,
        },
        deletedAt: null,
      },
      include: {
        user: {
          select: {
            name: true,
            lastName: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  getCommentById(id: string, organizationId: string, postIds?: string[]) { // OURS (2026-12-15): scope parent comments
    return this._comments.model.comments.findFirst({
      where: {
        id,
        organizationId, // OURS (2026-12-15): restrict replies to visible posts
        ...(postIds ? { postId: { in: postIds } } : {}),
        deletedAt: null,
      },
      include: {
        post: {
          select: {
            id: true,
            organizationId: true,
          },
        },
      },
    });
  }

  setCommentResolved(id: string, resolvedAt: Date | null) {
    return this._comments.model.comments.update({
      where: {
        id,
      },
      data: {
        resolvedAt,
      },
    });
  }

  getAnchoredCommentsForPost(postId: string) {
    return this._comments.model.comments.findMany({
      where: {
        postId,
        deletedAt: null,
        anchorStart: {
          not: null,
        },
      },
    });
  }

  detachAnchorsForPost(postId: string, ids: string[]) {
    return this._comments.model.comments.updateMany({
      where: {
        postId,
        id: {
          in: ids,
        },
      },
      data: {
        anchorStart: null,
        anchorEnd: null,
      },
    });
  }

  async getTags(orgId: string) {
    return this._tags.model.tags.findMany({
      where: {
        orgId,
        deletedAt: null,
      },
    });
  }

  createTag(orgId: string, body: CreateTagDto) {
    return this._tags.model.tags.create({
      data: {
        orgId,
        name: body.name,
        color: body.color,
      },
    });
  }

  editTag(id: string, orgId: string, body: CreateTagDto) {
    return this._tags.model.tags.update({
      where: {
        id,
        orgId,
      },
      data: {
        name: body.name,
        color: body.color,
      },
    });
  }

  async deleteTag(id: string, orgId: string) {
    const tag = await this._tags.model.tags.update({
      where: {
        id,
        orgId,
      },
      data: {
        deletedAt: new Date(),
      },
    });

    await this._tagsPosts.model.tagsPosts.deleteMany({
      where: {
        tagId: tag.id,
      },
    });

    return tag;
  }

  createComment(
    previewId: string, // OURS (2026-12-15): recheck the original preview after validation
    orgId: string,
    userId: string | null,
    postId: string,
    content: string,
    extra: {
      displayName?: string;
      parentId?: string;
      anchorStart?: number;
      anchorEnd?: number;
      anchorQuote?: string;
    } = {}
  ) {
    return savePreviewComment(this._comments.model, previewId, { // OURS (2026-12-15): refuse a changed preview
      data: {
        organizationId: orgId,
        userId,
        postId,
        content,
        displayName: extra.displayName ?? null,
        parentId: extra.parentId ?? null,
        anchorStart: extra.anchorStart ?? null,
        anchorEnd: extra.anchorEnd ?? null,
        anchorQuote: extra.anchorQuote ?? null,
      },
    });
  }

  async getPostByForWebhookId(postId: string, integrationId: string) {
    const select = {
      id: true,
      content: true,
      publishDate: true,
      releaseURL: true,
      state: true,
      note: true,
      integration: {
        select: {
          id: true,
          name: true,
          providerIdentifier: true,
          picture: true,
          type: true,
        },
      },
    };

    const posts = await this._post.model.post.findMany({
      where: {
        id: postId,
        deletedAt: null,
        parentPostId: null,
      },
      select,
    });

    if (posts.length) {
      return posts;
    }

    // The running workflows pass the platform's post id, which updatePost
    // already stored on the row as releaseId before the webhook is sent.
    return this._post.model.post.findMany({
      where: {
        releaseId: postId,
        integrationId,
        deletedAt: null,
        parentPostId: null,
      },
      orderBy: {
        updatedAt: 'desc' as const,
      },
      take: 1,
      select,
    });
  }

  // The channel's latest published posts that are linked to their post on
  // the platform, newest first
  async getPublishedPostsByIntegration(
    orgId: string,
    integrationId: string,
    since: Date,
    take: number
  ) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        state: 'PUBLISHED',
        publishDate: {
          gte: since,
        },
        deletedAt: null,
        parentPostId: null,
        releaseId: {
          not: null,
        },
        NOT: {
          releaseId: 'missing',
        },
      },
      orderBy: {
        publishDate: 'desc',
      },
      take,
      select: {
        id: true,
        content: true,
        image: true,
        publishDate: true,
        releaseURL: true,
      },
    });
  }

  async getPostsSince(orgId: string, since: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        publishDate: {
          gte: new Date(since),
        },
        deletedAt: null,
        parentPostId: null,
      },
      select: {
        id: true,
        content: true,
        publishDate: true,
        releaseURL: true,
        state: true,
        integration: {
          select: {
            id: true,
            name: true,
            providerIdentifier: true,
            picture: true,
            type: true,
          },
        },
      },
    });
  }
}
