// OURS (2026-12-27): whose posts wait for the owner's yes, the posts waiting,
// and the notes on them. Every read and write by someone signed in is scoped to
// the organisation; only the sweep that sends emails looks across them. The
// names of who wrote a post or note are read by the ids kept with it, so they
// still show once somebody has left.
import { Injectable } from '@nestjs/common';
import { OursSignOffStatus, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { signOffMember, type SignOffDb } from './sign.off';

const OPEN = [OursSignOffStatus.WAITING, OursSignOffStatus.CHANGES];
const person = { id: true, email: true, name: true } satisfies Prisma.UserSelect;

// more than an owner would check in one go; the soonest come first
const SHOWN = 200;

@Injectable()
export class SignOffRepository {
  constructor(
    private _signOff: PrismaRepository<keyof SignOffDb | 'user'>,
    private _transaction: PrismaTransaction
  ) {}

  member(organizationId: string, userId: string) {
    return signOffMember(this._signOff.model, organizationId, userId);
  }

  // The people of the business the owner can choose, themselves left out.
  async people(organizationId: string) {
    const [places, waits] = await Promise.all([
      this._signOff.model.userOrganization.findMany({
        where: { organizationId, disabled: false, role: { not: 'SUPERADMIN' }, user: { deletedAt: null } },
        orderBy: { createdAt: 'asc' },
        select: { role: true, user: { select: person } },
      }),
      this._signOff.model.oursSignOffMember.findMany({ where: { organizationId }, select: { userId: true } }),
    ]);
    const chosen = new Set(waits.map((row) => row.userId));
    return places.map(({ role, user }) => ({ ...user, role, waits: chosen.has(user.id) }));
  }

  // False when they aren't in the business, or are its owner.
  async choose(organizationId: string, userId: string, waits: boolean) {
    const place = await this._signOff.model.userOrganization.findFirst({
      where: { organizationId, userId, role: { not: 'SUPERADMIN' } }, select: { id: true },
    });
    if (!place) return false;
    if (!waits) await this._signOff.model.oursSignOffMember.deleteMany({ where: { organizationId, userId } });
    else {
      await this._signOff.model.oursSignOffMember.upsert({
        where: { organizationId_userId: { organizationId, userId } }, create: { organizationId, userId }, update: {}, select: { id: true },
      });
    }
    return true;
  }

  // The posts still waiting, soonest first, each with its replies. A post
  // that was deleted, or is no longer a draft, isn't waiting for anyone.
  async open(organizationId: string, only: { askedBy?: string; postId?: string } = {}) {
    const requests = await this._signOff.model.oursSignOffRequest.findMany({
      where: { organizationId, status: { in: OPEN }, ...only },
      select: { postId: true, askedBy: true, status: true, asap: true, askedAt: true },
    });
    if (!requests.length) return [];
    const roots = await this._signOff.model.post.findMany({
      where: {
        organizationId, id: { in: requests.map((r) => r.postId) }, state: 'DRAFT', deletedAt: null, parentPostId: null,
        integration: { deletedAt: null },
      },
      orderBy: [{ publishDate: 'asc' }, { id: 'asc' }],
      take: SHOWN,
      select: {
        id: true, group: true, batchId: true, publishDate: true, intervalInDays: true, settings: true, automationId: true,
        integration: { select: { id: true, name: true, customName: true, picture: true, providerIdentifier: true, disabled: true, refreshNeeded: true } },
      },
    });
    const parts = await this._signOff.model.post.findMany({
      where: { organizationId, group: { in: roots.map((root) => root.group) }, deletedAt: null },
      select: { id: true, group: true, parentPostId: true, content: true, image: true, delay: true, updatedAt: true },
    });
    const byPost = new Map(requests.map((request) => [request.postId, request]));
    return roots.map((root) => ({
      ...root, request: byPost.get(root.id)!, parts: parts.filter((part) => part.group === root.group),
    }));
  }

  // The whole team sees in the calendar which posts are waiting.
  marks(organizationId: string) {
    return this._signOff.model.oursSignOffRequest.findMany({
      where: { organizationId, status: { in: OPEN } }, select: { postId: true, status: true, askedBy: true },
    });
  }

  request(organizationId: string, postId: string) {
    return this._signOff.model.oursSignOffRequest.findFirst({
      where: { organizationId, postId }, select: { askedBy: true },
    });
  }

  users(ids: string[]) {
    return this._signOff.model.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: person });
  }

  notes(organizationId: string, postIds: string[]) {
    return this._signOff.model.oursSignOffNote.findMany({
      where: { organizationId, postId: { in: postIds } }, orderBy: { createdAt: 'asc' },
      select: { id: true, postId: true, userId: true, text: true, createdAt: true },
    });
  }

  // The note and the answer go together, and only while the post is waiting.
  note(organizationId: string, postId: string, userId: string, text: string, sendBack: boolean) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursSignOffRequest.updateMany({
        where: { organizationId, postId, status: { in: OPEN } },
        data: sendBack ? { status: 'CHANGES', decidedBy: userId, decidedAt: new Date() } : { postId },
      });
      if (count !== 1) return false;
      await tx.oursSignOffNote.create({ data: { organizationId, postId, userId, text }, select: { id: true } });
      return true;
    });
  }

  async takeBack(organizationId: string, postId: string, askedBy: string) {
    const { count } = await this._signOff.model.oursSignOffRequest.deleteMany({
      where: { organizationId, postId, askedBy, status: { in: OPEN } },
    });
    return count === 1;
  }

  // The owner of a business that is still here, and its name for the email.
  async owner(organizationId: string) {
    const place = await this._signOff.model.userOrganization.findFirst({
      where: { organizationId, role: 'SUPERADMIN', disabled: false, organization: { deletedAt: null }, user: { deletedAt: null } },
      orderBy: { createdAt: 'asc' },
      select: { user: { select: person }, organization: { select: { name: true } } },
    });
    return place && { ...place.user, business: place.organization.name };
  }

  // For the sweep: what nobody has been emailed about yet.
  untoldRequests(after: Date, before: Date) {
    return this._signOff.model.oursSignOffRequest.findMany({
      where: { status: 'WAITING', toldAt: null, askedAt: { gt: after, lt: before } },
      select: { id: true, organizationId: true, postId: true, askedBy: true, askedAt: true },
    });
  }

  untoldNotes(after: Date, before: Date) {
    return this._signOff.model.oursSignOffNote.findMany({
      where: { toldAt: null, createdAt: { gt: after, lt: before } }, orderBy: { createdAt: 'asc' },
      select: { id: true, organizationId: true, postId: true, userId: true, text: true, createdAt: true },
    });
  }

  unremindedRequests(postIds: string[]) {
    return this._signOff.model.oursSignOffRequest.findMany({
      where: { postId: { in: postIds }, status: 'WAITING', remindedAt: null, toldAt: { not: null }, asap: false },
      select: { id: true, organizationId: true, postId: true, askedBy: true, askedAt: true },
    });
  }

  // Which of these are still drafts, each with what the posts saved together
  // for several channels share: they are one post to whoever wrote it.
  stillDrafts(postIds: string[], organizationId?: string) {
    return this.drafts({ id: { in: postIds }, ...(organizationId ? { organizationId } : {}) });
  }

  // For the sweep: the drafts planned for this time.
  dueDrafts(from: Date, to: Date) {
    return this.drafts({ publishDate: { gt: from, lt: to }, parentPostId: null });
  }

  private async drafts(where: Prisma.PostWhereInput) {
    const rows = await this._signOff.model.post.findMany({
      where: { ...where, state: 'DRAFT', deletedAt: null }, select: { id: true, batchId: true, group: true },
    });
    return new Map(rows.map((row) => [row.id, row.batchId || row.group]));
  }

  // Claimed before the email goes, so two servers never send it twice, and put
  // back when it didn't go.
  async claim(what: 'toldAt' | 'remindedAt', ids: string[], at: Date) {
    const { count } = await this._signOff.model.oursSignOffRequest.updateMany({
      where: { id: { in: ids }, status: 'WAITING', [what]: null }, data: { [what]: at },
    });
    return count > 0;
  }

  release(ids: string[], at: Date) {
    return this._signOff.model.oursSignOffRequest.updateMany({ where: { id: { in: ids }, toldAt: at }, data: { toldAt: null } });
  }

  async claimNotes(ids: string[], at: Date) {
    const { count } = await this._signOff.model.oursSignOffNote.updateMany({ where: { id: { in: ids }, toldAt: null }, data: { toldAt: at } });
    return count > 0;
  }

  releaseNotes(ids: string[], at: Date) {
    return this._signOff.model.oursSignOffNote.updateMany({ where: { id: { in: ids }, toldAt: at }, data: { toldAt: null } });
  }
}
