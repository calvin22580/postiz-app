// OURS: the posts, channels and stored numbers of "How your posts did". Every
// query is scoped by organizationId.
import { Injectable } from '@nestjs/common';
import { Prisma, State } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { NOTHING_KNOWN, Numbers } from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';

const RESULT_SELECT = {
  postId: true,
  releaseId: true,
  views: true,
  likes: true,
  comments: true,
  shares: true,
  clicks: true,
  checkedAt: true,
  measuredAt: true,
} satisfies Prisma.OursPostResultSelect;

export type StoredResult = Prisma.OursPostResultGetPayload<{ select: typeof RESULT_SELECT }>;

@Injectable()
export class PostResultsRepository {
  constructor(
    private _result: PrismaRepository<'oursPostResult'>,
    private _post: PrismaRepository<'post'>,
    private _integration: PrismaRepository<'integration'>
  ) {}

  // Never a token: only what the page shows, and whether we can ask.
  channels(orgId: string) {
    return this._integration.model.integration.findMany({
      where: { organizationId: orgId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        customName: true,
        picture: true,
        providerIdentifier: true,
        disabled: true,
        refreshNeeded: true,
      },
    });
  }

  // Posts that went out since a date, on channels that are still connected. A
  // repeating post is one row, with the last time it went out (publishedAt).
  posts(orgId: string, since: Date, until: Date) {
    const range = { gte: since, lte: until };
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        state: State.PUBLISHED,
        deletedAt: null,
        parentPostId: null,
        integration: { deletedAt: null },
        OR: [{ publishedAt: range }, { publishedAt: null, publishDate: range }],
      },
      select: {
        id: true,
        group: true,
        integrationId: true,
        publishDate: true,
        publishedAt: true,
        intervalInDays: true,
        releaseId: true,
        releaseURL: true,
      },
    });
  }

  contents(orgId: string, postIds: string[]) {
    return this._post.model.post.findMany({
      where: { organizationId: orgId, id: { in: postIds } },
      select: { id: true, content: true, image: true },
    });
  }

  results(orgId: string, postIds: string[]) {
    return this._result.model.oursPostResult.findMany({
      where: { organizationId: orgId, postId: { in: postIds } },
      select: RESULT_SELECT,
    });
  }

  // Still connected, signed in and switched on.
  async channelWorks(orgId: string, id: string) {
    const channel = await this._integration.model.integration.findFirst({
      where: { organizationId: orgId, id, deletedAt: null, disabled: false, refreshNeeded: false },
      select: { id: true },
    });
    return !!channel;
  }

  // numbers: null when the platform reported nothing this time. A number it
  // leaves out keeps its last value, unless the post went out again since.
  async save(orgId: string, postId: string, releaseId: string, numbers: Numbers | null) {
    const now = new Date();
    const known = {
      checkedAt: now,
      ...(numbers ? { measuredAt: now, ...Object.fromEntries(Object.entries(numbers).filter(([, value]) => value !== null)) } : {}),
    };
    const post = { organizationId: orgId, postId };
    const same = await this._result.model.oursPostResult.updateMany({ where: { ...post, releaseId }, data: known });
    if (same.count) {
      return;
    }
    const again = await this._result.model.oursPostResult.updateMany({
      where: post,
      data: { ...NOTHING_KNOWN, measuredAt: null, releaseId, ...known },
    });
    if (again.count) {
      return;
    }
    // skipDuplicates: another request created it a moment ago
    await this._result.model.oursPostResult.createMany({ data: [{ ...post, releaseId, ...known }], skipDuplicates: true });
  }
}
