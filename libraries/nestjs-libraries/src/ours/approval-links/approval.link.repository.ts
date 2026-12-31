// OURS (2026-12-24): links for approving a week's posts. Every query is
// scoped to one organisation, except the lookup of a link by its token's
// hash, which is how a visitor without an account says which one.
import { Injectable } from '@nestjs/common';
import { OursApprovalAnswer, Prisma, Role } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { MAX_LINKS, MAX_WRONG_CODES } from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.config';
import { enabledMember } from '@gitroom/nestjs-libraries/ours/connector/connector.membership';

// Never the hashes: these rows are shown to the owner.
const SHOWN = {
  id: true,
  userId: true,
  name: true,
  wrongCodes: true,
  expiresAt: true,
  stoppedAt: true,
  openedAt: true,
} satisfies Prisma.OursApprovalLinkSelect;

const working = () => ({
  stoppedAt: null as null,
  expiresAt: { gt: new Date() },
  wrongCodes: { lt: MAX_WRONG_CODES },
});

// A post on a link: where it goes, and the version the owner shared.
export type SharedAs = {
  draftId: string;
  integrationId: string;
  choice: string | null;
  choiceName: string | null;
  sharedVersion: string;
  sharedPhoto: string | null;
};

// Who answered, and the version and photo they saw.
type AnsweredAs = { answeredBy: string; version: string; photo: string | null };

@Injectable()
export class ApprovalLinkRepository {
  constructor(
    private _links: PrismaRepository<'oursApprovalLink'>,
    private _posts: PrismaRepository<'oursApprovalLinkPost'>,
    private _members: PrismaRepository<'userOrganization'>,
    private _transaction: PrismaTransaction
  ) {}

  // 'closed' when the business was closed meanwhile. Holds its row until the
  // write is in, so it can't be deleted, and so erased, in between, and two
  // links made at once can't both be the last one allowed.
  create(
    orgId: string,
    link: Omit<Prisma.OursApprovalLinkCreateManyInput, 'organizationId'> & { id: string },
    posts: SharedAs[]
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.organization.updateMany({ where: { id: orgId, deletedAt: null }, data: { deletedAt: null } });
      if (!count) return 'closed' as const;
      // this week's only: an older week's links show nothing any more
      const on = await tx.oursApprovalLink.count({ where: { organizationId: orgId, weekId: link.weekId, ...working() } });
      if (on >= MAX_LINKS) return 'full' as const;
      await tx.oursApprovalLink.create({ data: { ...link, organizationId: orgId }, select: { id: true } });
      await tx.oursApprovalLinkPost.createMany({
        data: posts.map((post) => ({ ...post, organizationId: orgId, linkId: link.id })),
      });
      return 'made' as const;
    });
  }

  // A week's links, newest first.
  ofWeek(orgId: string, weekId: string) {
    return this._links.model.oursApprovalLink.findMany({
      where: { organizationId: orgId, weekId },
      orderBy: { createdAt: 'desc' },
      select: SHOWN,
    });
  }

  postsOf(orgId: string, linkIds: string[]) {
    return this._posts.model.oursApprovalLinkPost.findMany({
      where: { organizationId: orgId, linkId: { in: linkIds } },
    });
  }

  // The new version only: a post never moves to another channel this way.
  async shareAgain(orgId: string, linkId: string, posts: Pick<SharedAs, 'draftId' | 'sharedVersion' | 'sharedPhoto'>[]) {
    await this._transaction.model.$transaction(
      posts.map(({ draftId, sharedVersion, sharedPhoto }) =>
        this._posts.model.oursApprovalLinkPost.updateMany({
          where: { organizationId: orgId, linkId, draftId },
          data: { sharedVersion, sharedPhoto },
        })
      )
    );
  }

  async stop(orgId: string, id: string) {
    await this._links.model.oursApprovalLink.updateMany({
      where: { organizationId: orgId, id, stoppedAt: null },
      data: { stoppedAt: new Date() },
    });
  }

  // A link that still works, whatever code came with it.
  byToken(tokenHash: string) {
    return this._links.model.oursApprovalLink.findFirst({ where: { tokenHash, ...working() } });
  }

  async wrongCode(orgId: string, id: string) {
    await this._links.model.oursApprovalLink.updateMany({
      where: { organizationId: orgId, id },
      data: { wrongCodes: { increment: 1 } },
    });
  }

  async opened(orgId: string, id: string) {
    await this._links.model.oursApprovalLink.updateMany({
      where: { organizationId: orgId, id, openedAt: null },
      data: { openedAt: new Date() },
    });
  }

  // Whoever made the link, while they still run this business: the same
  // organisation row a signed-in request carries, with their own role first.
  async maker(orgId: string, userId: string) {
    const member = await this._members.model.userOrganization.findFirst({
      where: {
        ...enabledMember(userId, orgId),
        role: { in: [Role.ADMIN, Role.SUPERADMIN] },
      },
      select: { role: true, organization: { select: { id: true, name: true, createdAt: true } } },
    });
    return member && { ...member.organization, users: [{ role: member.role }] };
  }

  // What was asked for before the yes stays with it, for the owner.
  async approved(orgId: string, linkId: string, draftId: string, data: AnsweredAs) {
    await this._posts.model.oursApprovalLinkPost.updateMany({
      where: { organizationId: orgId, linkId, draftId },
      data: { ...data, answer: OursApprovalAnswer.APPROVED, answeredAt: new Date() },
    });
  }

  // False when someone has answered since the answer this was added to.
  async askForChange(orgId: string, linkId: string, draftId: string, since: Date | null, data: AnsweredAs & { note: string }) {
    const { count } = await this._posts.model.oursApprovalLinkPost.updateMany({
      where: { organizationId: orgId, linkId, draftId, answeredAt: since },
      data: { ...data, answer: OursApprovalAnswer.CHANGE, answeredAt: new Date() },
    });
    return count > 0;
  }
}
