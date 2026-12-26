// OURS: campaigns ("Promote something"). Every query is scoped by
// organizationId (our tables have no Prisma relation to upstream models). A
// campaign's posts are ordinary caption drafts whose weekId is the campaign's
// id, so approving, editing and scheduling them is the captions' own code.
import { Injectable } from '@nestjs/common';
import { OursCampaignStatus, OursCaptionStatus, Prisma } from '@prisma/client';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const CAMPAIGN_SELECT = {
  id: true,
  status: true,
  brief: true,
  pieces: true,
  timezone: true,
  writer: true,
  droppedCount: true,
  errorMessage: true,
  startedAt: true,
} satisfies Prisma.OursCampaignSelect;

export type StoredCampaign = Prisma.OursCampaignGetPayload<{ select: typeof CAMPAIGN_SELECT }>;

@Injectable()
export class CampaignRepository {
  constructor(
    private _campaign: PrismaRepository<'oursCampaign'>,
    private _transaction: PrismaTransaction
  ) {}

  // the latest campaigns, newest first
  latest(orgId: string, take: number) {
    return this._campaign.model.oursCampaign.findMany({
      where: { organizationId: orgId },
      orderBy: { startedAt: 'desc' },
      take,
      select: CAMPAIGN_SELECT,
    });
  }

  getCampaign(orgId: string, id: string) {
    return this._campaign.model.oursCampaign.findFirst({
      where: { organizationId: orgId, id },
      select: CAMPAIGN_SELECT,
    });
  }

  // How many were started since a time, by whether they came to anything: a
  // failed one doesn't count for the owner, but it may have cost us a call.
  async startedSince(orgId: string, since: Date) {
    const rows = await this._campaign.model.oursCampaign.groupBy({
      by: ['status'],
      where: { organizationId: orgId, startedAt: { gte: since } },
      _count: { _all: true },
    });
    const all = rows.reduce((sum, r) => sum + r._count._all, 0);
    const failed = rows.find((r) => r.status === OursCampaignStatus.FAILED)?._count._all || 0;
    return { written: all - failed, tried: all };
  }

  // null when another campaign is being written (openKey is unique), for
  // example after a double click
  async start(orgId: string, brief: Prisma.InputJsonValue, timezone: string) {
    try {
      return await this._campaign.model.oursCampaign.create({
        data: { organizationId: orgId, openKey: orgId, brief, timezone },
        select: CAMPAIGN_SELECT,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return null;
      }
      throw e;
    }
  }

  // The campaign and its posts are saved together, and only while it is still
  // being written: one that timed out stays failed.
  finish(
    orgId: string,
    id: string,
    body: {
      writer: string;
      pieces: Prisma.InputJsonValue;
      droppedCount: number;
      drafts: {
        platform: string;
        scheduledFor: Date;
        theme: string;
        text: string;
        facts: Prisma.InputJsonValue;
        graphicLayout: string;
      }[];
    }
  ) {
    const { drafts, ...campaign } = body;
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursCampaign.updateMany({
        where: { organizationId: orgId, id, status: OursCampaignStatus.WRITING },
        data: { ...campaign, status: OursCampaignStatus.READY, openKey: null, errorMessage: null },
      });
      if (count !== 1) {
        return false;
      }
      await tx.oursCaptionDraft.createMany({
        data: drafts.map((d) => ({
          ...d,
          organizationId: orgId,
          weekId: id,
          status: OursCaptionStatus.PENDING_APPROVAL,
        })),
      });
      return true;
    });
  }

  async fail(orgId: string, id: string, errorMessage: string) {
    const { count } = await this._campaign.model.oursCampaign.updateMany({
      where: { organizationId: orgId, id, status: OursCampaignStatus.WRITING },
      data: { status: OursCampaignStatus.FAILED, openKey: null, errorMessage },
    });
    return count === 1;
  }
}
