// OURS (2026-12-27): one link page per organisation. Every query is scoped by
// organizationId, except the look-up of a page by its name, which is how a
// visitor finds it.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { POSTS_SHOWN, PUBLIC_CHANNELS } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';

const PAGE_SELECT = {
  organizationId: true,
  name: true,
  title: true,
  intro: true,
  phone: true,
  whatsapp: true,
  email: true,
  links: true,
  postsFrom: true,
  online: true,
  firstOnlineAt: true,
  blockedAt: true,
  updatedAt: true,
} satisfies Prisma.OursLinkPageSelect;

export type StoredLinkPage = Prisma.OursLinkPageGetPayload<{ select: typeof PAGE_SELECT }>;

export type LinkPageContent = Pick<
  StoredLinkPage,
  'name' | 'title' | 'intro' | 'phone' | 'whatsapp' | 'email' | 'postsFrom' | 'online' | 'firstOnlineAt'
> & { links: Prisma.InputJsonValue };

// Still connected, and real.
const CONNECTED: Prisma.IntegrationWhereInput = {
  deletedAt: null,
  type: 'social',
  providerIdentifier: { not: SANDBOX_IDENTIFIER },
};

@Injectable()
export class LinkPageRepository {
  constructor(
    private _page: PrismaRepository<'oursLinkPage'>,
    private _integration: PrismaRepository<'integration'>,
    private _post: PrismaRepository<'post'>,
    private _organization: PrismaRepository<'organization'>
  ) {}

  getPage(orgId: string) {
    return this._page.model.oursLinkPage.findUnique({
      where: { organizationId: orgId },
      select: PAGE_SELECT,
    });
  }

  byName(name: string) {
    return this._page.model.oursLinkPage.findUnique({
      where: { name },
      select: PAGE_SELECT,
    });
  }

  // Closing an account marks the business as deleted, and the page is erased
  // just after.
  async isOpen(orgId: string) {
    return !!(await this._organization.model.organization.findFirst({
      where: { id: orgId, deletedAt: null },
      select: { id: true },
    }));
  }

  // Saves over the version the owner was changing, and nothing newer. False when
  // it has changed since, or another business has the name.
  async save(orgId: string, version: Date | null, data: LinkPageContent) {
    try {
      if (!version) {
        await this._page.model.oursLinkPage.create({ data: { ...data, organizationId: orgId }, select: { id: true } });
        return true;
      }
      const { count } = await this._page.model.oursLinkPage.updateMany({
        where: { organizationId: orgId, updatedAt: version },
        data,
      });
      return count === 1;
    } catch (e) {
      if ((e as Prisma.PrismaClientKnownRequestError)?.code === 'P2002') return false;
      throw e;
    }
  }

  takeDown(orgId: string) {
    return this._page.model.oursLinkPage.updateMany({
      where: { organizationId: orgId },
      data: { online: false },
    });
  }

  channels(orgId: string) {
    return this._integration.model.integration.findMany({
      where: { ...CONNECTED, organizationId: orgId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, customName: true, providerIdentifier: true, profile: true },
    });
  }

  // The latest posts that really went out on one channel, newest first. More
  // than are shown, because the service leaves some out.
  latestPosts(orgId: string, integrationId: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        integration: { ...CONNECTED, providerIdentifier: { in: PUBLIC_CHANNELS } },
        deletedAt: null,
        parentPostId: null,
        state: 'PUBLISHED',
        releaseURL: { startsWith: 'https://' },
        image: { not: null },
      },
      orderBy: { publishDate: 'desc' },
      take: POSTS_SHOWN * 4,
      select: { content: true, image: true, releaseURL: true, settings: true, publishedAt: true, updatedAt: true },
    });
  }
}
