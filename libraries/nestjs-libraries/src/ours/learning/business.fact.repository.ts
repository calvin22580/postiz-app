// OURS: business learning. Stores facts about the business. Every query is
// scoped to the organisation.
import { Injectable } from '@nestjs/common';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  factKey,
  FactStatus,
  FoundFact,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';

const FACT_SELECT = {
  id: true,
  category: true,
  value: true,
  sourceKind: true,
  sourceUrl: true,
  quote: true,
  statedOn: true,
  trueUntil: true,
  otherValue: true,
  otherUrl: true,
  otherUntil: true,
  status: true,
} as const;

export interface OwnerFact {
  category: string;
  value: string;
  // the last day it is true (YYYY-MM-DD), or null when it doesn't end
  trueUntil: string | null;
}

@Injectable()
export class BusinessFactRepository {
  constructor(
    private _facts: PrismaRepository<'oursBusinessFact'>,
    private _transaction: PrismaTransaction
  ) {}

  list(orgId: string, statuses: FactStatus[]) {
    return this._facts.model.oursBusinessFact.findMany({
      where: { organizationId: orgId, status: { in: statuses } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: FACT_SELECT,
    });
  }

  byIds(orgId: string, ids: string[]) {
    return this._facts.model.oursBusinessFact.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      select: FACT_SELECT,
    });
  }

  // What a read found, in place of the suggestions of an earlier one the
  // owner never answered. Anything they did answer stays as it is, and the
  // same words are never suggested twice.
  async suggest(orgId: string, facts: FoundFact[]) {
    await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.deleteMany({ where: { organizationId: orgId, status: 'suggested' } }),
      this._facts.model.oursBusinessFact.createMany({
        data: facts.map((f) => ({ organizationId: orgId, status: 'suggested', ...f })),
        skipDuplicates: true,
      }),
    ]);
  }

  // Only facts still waiting for an answer, or turned down before.
  confirm(orgId: string, ids: string[]) {
    return this._facts.model.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id: { in: ids }, status: { in: ['suggested', 'turned-down'] } },
      data: { status: 'confirmed', decidedAt: new Date() },
    });
  }

  turnDown(orgId: string, id: string) {
    return this._facts.model.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id, status: { in: ['suggested', 'confirmed'] } },
      data: { status: 'turned-down', decidedAt: new Date() },
    });
  }

  // The owner's own words, in use at once. Words that were here before, in
  // any state, get their old id back. `replaces` is the fact they changed.
  async saveOwnerFact(orgId: string, fact: OwnerFact, replaces?: string) {
    const matchKey = factKey(fact.value);
    return this._transaction.model.$transaction(async (tx) => {
      const data = {
        category: fact.category,
        sourceKind: 'owner',
        trueUntil: fact.trueUntil,
        status: 'confirmed',
        decidedAt: new Date(),
      };
      const saved = await tx.oursBusinessFact.upsert({
        where: { organizationId_matchKey: { organizationId: orgId, matchKey } },
        create: { organizationId: orgId, value: fact.value, matchKey, ...data },
        update: { ...data, sourceUrl: null, quote: null, statedOn: null, otherValue: null, otherUrl: null, otherUntil: null, replacedById: null },
        select: FACT_SELECT,
      });
      if (replaces && replaces !== saved.id) {
        await tx.oursBusinessFact.updateMany({
          where: { organizationId: orgId, id: replaces },
          data: { status: 'replaced', replacedById: saved.id, decidedAt: new Date() },
        });
      }
      return saved;
    });
  }
}
