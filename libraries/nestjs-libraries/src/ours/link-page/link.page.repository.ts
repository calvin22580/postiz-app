// OURS (2026-12-27): one link page per organisation. Every query is scoped by
// organizationId, except the look-up of a page by its name, which is how a
// visitor finds it.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { POSTS_SHOWN } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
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
} satisfies Prisma.OursLinkPageSelect;

export type StoredLinkPage = Prisma.OursLinkPageGetPayload<{ select: typeof PAGE_SELECT }>;

export type LinkPageContent = Pick<
  StoredLinkPage,
  'name' | 'title' | 'intro' | 'phone' | 'whatsapp' | 'email' | 'postsFrom' | 'online' | 'firstOnlineAt'
> & { links: Prisma.InputJsonValue };

// Channels whose posts a page may show: still connected, and real.
const SHOWN_CHANNEL: Prisma.IntegrationWhereInput = {
  deletedAt: null,
  type: 'social',
  providerIdentifier: { not: SANDBOX_IDENTIFIER },
};

@Injectable()
export class LinkPageRepository {
  constructor(
    private _page: PrismaRepository<'oursLinkPage'>,
    private _integration: PrismaRepository<'integration'>,
    private _post: PrismaRepository<'post'>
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

  // null when another business has the name
  async save(orgId: string, data: LinkPageContent) {
    try {
      return await this._page.model.oursLinkPage.upsert({
        where: { organizationId: orgId },
        create: { ...data, organizationId: orgId },
        update: data,
        select: PAGE_SELECT,
      });
    } catch (e) {
      if ((e as Prisma.PrismaClientKnownRequestError)?.code === 'P2002') return null;
      throw e;
    }
  }

  channels(orgId: string) {
    return this._integration.model.integration.findMany({
      where: { ...SHOWN_CHANNEL, organizationId: orgId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, customName: true, providerIdentifier: true },
    });
  }

  // The latest posts that really went out on one channel, newest first. More
  // than are shown, because some have no picture or repeat an earlier one.
  latestPosts(orgId: string, integrationId: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        integration: SHOWN_CHANNEL,
        deletedAt: null,
        parentPostId: null,
        state: 'PUBLISHED',
        releaseURL: { startsWith: 'https://' },
        image: { not: null },
      },
      orderBy: { publishDate: 'desc' },
      take: POSTS_SHOWN * 4,
      select: { id: true, content: true, image: true, releaseURL: true },
    });
  }
}
