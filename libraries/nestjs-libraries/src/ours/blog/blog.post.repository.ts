// OURS: blog posts B1. Every query is scoped by organizationId (our tables
// have no Prisma relation to upstream models).
import { Injectable } from '@nestjs/common';
import { OursBlogPostStatus, OursPostSendState, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const isOpenPostTaken = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

const POST_SELECT = {
  id: true,
  status: true,
  news: true,
  title: true,
  description: true,
  body: true,
  facts: true,
  writer: true,
  errorMessage: true,
  editedAt: true,
  rewriteCount: true,
  previousTitle: true,
  previousDescription: true,
  previousBody: true,
  previousFacts: true,
  previousEditedAt: true,
  approvedAt: true,
  rejectedAt: true,
  rejectReason: true,
  sitePostId: true,
  startedAt: true,
  updatedAt: true,
} satisfies Prisma.OursBlogPostSelect;

export type StoredBlogPost = Prisma.OursBlogPostGetPayload<{
  select: typeof POST_SELECT;
}>;

const SITE_POST_SELECT = {
  id: true,
  state: true,
  publishDate: true,
  deletedAt: true,
  // set once it has been published, and kept when it is scheduled again
  publishedAt: true,
  releaseId: true,
  releaseURL: true,
  error: true,
  content: true,
  settings: true,
  integration: {
    select: { id: true, name: true, customName: true, providerIdentifier: true, disabled: true, refreshNeeded: true },
  },
} satisfies Prisma.PostSelect;

export type StoredSitePost = Prisma.PostGetPayload<{
  select: typeof SITE_POST_SELECT;
}>;

export interface BlogPostWords {
  title: string;
  description: string;
  body: string;
}

// a version of the post the owner can go back to
export interface BlogPostVersion extends BlogPostWords {
  facts: Prisma.InputJsonValue;
  editedAt: Date | null;
}

const noPrevious: Prisma.OursBlogPostUpdateManyMutationInput = {
  previousTitle: null,
  previousDescription: null,
  previousBody: null,
  previousFacts: Prisma.DbNull,
  previousEditedAt: null,
};

@Injectable()
export class BlogPostRepository {
  constructor(private _post: PrismaRepository<'oursBlogPost' | 'post' | 'oursPostSend'>) {}

  // the latest posts, newest first
  latest(orgId: string, take: number) {
    return this._post.model.oursBlogPost.findMany({
      where: { organizationId: orgId },
      orderBy: { startedAt: 'desc' },
      take,
      select: POST_SELECT,
    });
  }

  getPost(orgId: string, id: string) {
    return this._post.model.oursBlogPost.findFirst({
      where: { organizationId: orgId, id },
      select: POST_SELECT,
    });
  }

  // a post being written or waiting for the owner, if there is one
  open(orgId: string) {
    return this._post.model.oursBlogPost.findFirst({
      where: {
        organizationId: orgId,
        status: { in: [OursBlogPostStatus.WRITING, OursBlogPostStatus.PENDING_APPROVAL] },
      },
      orderBy: { startedAt: 'desc' },
      select: POST_SELECT,
    });
  }

  // titles of recent posts the owner didn't turn down, for the writer
  async recentTitles(orgId: string, take: number) {
    const rows = await this._post.model.oursBlogPost.findMany({
      where: {
        organizationId: orgId,
        status: { in: [OursBlogPostStatus.PENDING_APPROVAL, OursBlogPostStatus.APPROVED] },
      },
      orderBy: { startedAt: 'desc' },
      take,
      select: { title: true },
    });
    return rows.map((r) => r.title).filter(Boolean);
  }

  // null when another post is already open (openKey is unique), for
  // example when two requests start writing at once
  async start(orgId: string, news: string | null) {
    try {
      return await this._post.model.oursBlogPost.create({
        data: { organizationId: orgId, status: OursBlogPostStatus.WRITING, openKey: orgId, news },
        select: POST_SELECT,
      });
    } catch (e) {
      if (isOpenPostTaken(e)) {
        return null;
      }
      throw e;
    }
  }

  // Changes a post only while it has the given status, so a post that timed
  // out stays failed and an approved post never changes underneath the owner.
  private async whileStatus(
    orgId: string,
    id: string,
    status: OursBlogPostStatus,
    data: Prisma.OursBlogPostUpdateManyMutationInput,
    extra: Prisma.OursBlogPostWhereInput = {},
    db: Pick<Prisma.TransactionClient, 'oursBlogPost'> = this._post.model
  ) {
    const { count } = await db.oursBlogPost.updateMany({
      where: { organizationId: orgId, id, status, ...extra },
      data,
    });
    return count === 1;
  }

  finish(
    orgId: string,
    id: string,
    body: BlogPostWords & { facts: Prisma.InputJsonValue; writer: string }
  ) {
    return this.whileStatus(orgId, id, OursBlogPostStatus.WRITING, {
      ...body,
      status: OursBlogPostStatus.PENDING_APPROVAL,
      errorMessage: null,
    });
  }

  fail(orgId: string, id: string, errorMessage: string) {
    return this.whileStatus(orgId, id, OursBlogPostStatus.WRITING, {
      status: OursBlogPostStatus.FAILED,
      openKey: null,
      errorMessage,
    });
  }

  // Only one approval can win, and only for the version the owner saw
  // (updatedAt): an edit or rewrite in between makes it fail rather than
  // approve other wording. site: the calendar post that takes it to the
  // owner's website, in the transaction that saves that post.
  approve(
    orgId: string,
    id: string,
    words: BlogPostWords,
    updatedAt: Date,
    site?: { postId: string; tx: Prisma.TransactionClient }
  ) {
    return this.whileStatus(
      orgId,
      id,
      OursBlogPostStatus.PENDING_APPROVAL,
      {
        status: OursBlogPostStatus.APPROVED,
        openKey: null,
        approvedAt: new Date(),
        ...(site ? { sitePostId: site.postId } : {}),
      },
      { ...words, updatedAt },
      site?.tx
    );
  }

  // An approved post goes to the website later. Only over the calendar post
  // it had when the owner pressed Send (usually none), so two presses can't
  // send it twice.
  setSitePost(
    orgId: string,
    id: string,
    previous: string | null,
    site: { postId: string; tx: Prisma.TransactionClient }
  ) {
    return this.whileStatus(
      orgId,
      id,
      OursBlogPostStatus.APPROVED,
      { sitePostId: site.postId },
      { sitePostId: previous },
      site.tx
    );
  }

  // The calendar posts of approved blog posts, as they are now: the owner can
  // move, change or delete them in the calendar.
  sitePosts(orgId: string, postIds: string[]) {
    return this._post.model.post.findMany({
      where: { organizationId: orgId, id: { in: postIds } },
      select: SITE_POST_SELECT,
    });
  }

  // Those of them whose sending got as far as asking the website to take the
  // post, whatever came of it.
  async sentSitePosts(orgId: string, postIds: string[]) {
    const rows = await this._post.model.oursPostSend.findMany({
      where: { organizationId: orgId, rootId: { in: postIds }, state: { not: OursPostSendState.PREPARING } },
      select: { rootId: true },
    });
    return rows.map((r) => r.rootId);
  }

  // Every change below only applies while the post is still waiting (or, for
  // restore and the reason, rejected), as for captions.
  // the owner chose these words, so there's no earlier version to go back to.
  // Only over the version the editor opened (updatedAt).
  editWords(orgId: string, id: string, words: BlogPostWords, updatedAt: Date) {
    return this.whileStatus(
      orgId,
      id,
      OursBlogPostStatus.PENDING_APPROVAL,
      { ...words, editedAt: new Date(), ...noPrevious },
      { updatedAt }
    );
  }

  // back to the version before the AI rewrites
  keepPrevious(orgId: string, id: string, previous: BlogPostVersion) {
    return this.whileStatus(orgId, id, OursBlogPostStatus.PENDING_APPROVAL, {
      title: previous.title,
      description: previous.description,
      body: previous.body,
      facts: previous.facts,
      editedAt: previous.editedAt,
      ...noPrevious,
    });
  }

  reject(orgId: string, id: string) {
    return this.whileStatus(orgId, id, OursBlogPostStatus.PENDING_APPROVAL, {
      status: OursBlogPostStatus.REJECTED,
      openKey: null,
      rejectedAt: new Date(),
    });
  }

  // false when another post is open by now
  async restore(orgId: string, id: string) {
    try {
      return await this.whileStatus(orgId, id, OursBlogPostStatus.REJECTED, {
        status: OursBlogPostStatus.PENDING_APPROVAL,
        openKey: orgId,
        rejectedAt: null,
        rejectReason: null,
      });
    } catch (e) {
      if (isOpenPostTaken(e)) {
        return false;
      }
      throw e;
    }
  }

  setRejectReason(orgId: string, id: string, reason: string) {
    return this.whileStatus(orgId, id, OursBlogPostStatus.REJECTED, { rejectReason: reason });
  }

  // Takes one of the post's AI rewrites before the (billed) call is made, so
  // double clicks can't go past the limit.
  claimRewrite(orgId: string, id: string, max: number) {
    return this.whileStatus(
      orgId,
      id,
      OursBlogPostStatus.PENDING_APPROVAL,
      { rewriteCount: { increment: 1 } },
      { rewriteCount: { lt: max } }
    );
  }

  giveBackRewrite(orgId: string, id: string) {
    return this._post.model.oursBlogPost.updateMany({
      where: { organizationId: orgId, id, rewriteCount: { gt: 0 } },
      data: { rewriteCount: { decrement: 1 } },
    });
  }

  // previous: the version before the first of the rewrites since the owner
  // last chose the words, so going back after two rewrites returns the original
  // from: the words it was written from, so it never replaces an edit saved
  // while it was being written
  saveRewrite(
    orgId: string,
    id: string,
    from: BlogPostWords,
    body: BlogPostWords & { facts: Prisma.InputJsonValue; previous: BlogPostVersion }
  ) {
    return this.whileStatus(
      orgId,
      id,
      OursBlogPostStatus.PENDING_APPROVAL,
      {
        title: body.title,
        description: body.description,
        body: body.body,
        facts: body.facts,
        editedAt: null,
        previousTitle: body.previous.title,
        previousDescription: body.previous.description,
        previousBody: body.previous.body,
        previousFacts: body.previous.facts,
        previousEditedAt: body.previous.editedAt,
      },
      from
    );
  }
}
