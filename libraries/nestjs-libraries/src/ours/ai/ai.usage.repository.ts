// OURS: stores one row per AI generation call, scoped to the organisation.
import { Injectable } from '@nestjs/common';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { TokenUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';

@Injectable()
export class AiUsageRepository {
  constructor(
    private _aiUsage: PrismaRepository<'oursAiUsage'>,
    private _transaction: PrismaTransaction
  ) {}

  // OURS (2026-12-14): the primary key is a permanent, one-shot dispatch
  // claim across workers, even after a stale week, timeout or ambiguous commit.
  reserveCaptionCall(orgId: string, request: {
    week: { id: string; startedAt: Date; weekStart: string };
    feature: 'captions' | 'caption-check';
    model: string;
    expectedRows?: number;
    maxPriorMicros: number;
  }) {
    return this._transaction.model.$transaction(async (tx) => {
      const { week, feature, model, expectedRows, maxPriorMicros } = request;
      const active = await tx.oursCaptionWeek.findFirst({
        where: {
          organizationId: orgId, id: week.id, startedAt: week.startedAt,
          weekStart: week.weekStart, status: 'WRITING',
        },
        select: { id: true },
      });
      if (!active) throw new Error('Caption week is no longer active.');

      // Count ALL recorded costs, including data calls. SQL SUM alone ignores
      // unknown charges, and a negative entry must not grant extra budget.
      const query = {
        where: { organizationId: orgId },
        _count: { _all: true, costUsd: true },
        _sum: { costUsd: true },
        _min: { costUsd: true },
      } as const;
      const { _count, _sum, _min } = await tx.oursAiUsage.aggregate<typeof query>(query);
      const rows = _count._all;
      if (!Number.isSafeInteger(maxPriorMicros) || maxPriorMicros < 0 ||
          !Number.isSafeInteger(rows) || rows < 0 || rows !== _count.costUsd ||
          (expectedRows !== undefined && rows !== expectedRows) ||
          (rows > 0 && (!_min.costUsd?.gte(0) || !_sum.costUsd?.times(1e6).lte(maxPriorMicros)))) {
        throw new Error('Caption spend is unknown or over budget.');
      }

      const { id } = await tx.oursAiUsage.create({
        data: {
          id: `caption-budget:${orgId}:${feature}`, organizationId: orgId,
          feature, provider: 'anthropic', model, inputTokens: 0, outputTokens: 0, costUsd: null,
        },
        select: { id: true },
      });
      return { id, rows };
    }, { isolationLevel: 'Serializable' });
  }

  async settleCaptionCall(orgId: string, id: string, model: string, usage: TokenUsage, cost: number) {
    const { count } = await this._aiUsage.model.oursAiUsage.updateMany({
      where: { organizationId: orgId, id, model, costUsd: null },
      data: { ...usage, costUsd: cost },
    });
    if (count !== 1) throw new Error('Could not record caption usage.');
  }

  async spentUsd(orgId: string, features: string[], from: Date) {
    const { _sum } = await this._aiUsage.model.oursAiUsage.aggregate({
      where: { organizationId: orgId, feature: { in: features }, createdAt: { gte: from } },
      _sum: { costUsd: true },
    });
    return Number(_sum.costUsd || 0);
  }

  // The calls in that time whose price we don't know.
  unpriced(orgId: string, features: string[], from: Date) {
    return this._aiUsage.model.oursAiUsage.findMany({
      where: { organizationId: orgId, feature: { in: features }, createdAt: { gte: from }, costUsd: null },
      select: { inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true, imageOutputTokens: true },
    });
  }

  async logUsage(
    orgId: string,
    body: TokenUsage & {
      feature: string;
      provider: string;
      model: string;
      costUsd: number | null;
    }
  ) {
    const { id } = await this._aiUsage.model.oursAiUsage.create({
      data: {
        organizationId: orgId,
        feature: body.feature,
        provider: body.provider,
        model: body.model,
        inputTokens: body.inputTokens,
        outputTokens: body.outputTokens,
        // image models only; the cost already prices them apart
        imageOutputTokens: body.imageOutputTokens || 0,
        cacheReadTokens: body.cacheReadTokens,
        cacheWriteTokens: body.cacheWriteTokens,
        costUsd: body.costUsd,
      },
      select: { id: true },
    });
    return { id };
  }
}
