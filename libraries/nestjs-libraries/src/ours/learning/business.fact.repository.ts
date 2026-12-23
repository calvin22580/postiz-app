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
  otherId: true,
  status: true,
} as const;

export interface OwnerFact {
  category: string;
  value: string;
  // the last day it is true (YYYY-MM-DD), or null when it doesn't end
  trueUntil: string | null;
  // the page it is on, when they picked it from their own website
  sourceUrl: string | null;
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

  // Only facts still waiting for an answer, or turned down before. `replaces`
  // is the one they said yes to earlier, when this one goes against it.
  async confirm(orgId: string, ids: string[], replaces?: string | null) {
    const decidedAt = new Date();
    await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id: { in: ids }, status: { in: ['suggested', 'turned-down'] } },
        data: { status: 'confirmed', otherId: null, decidedAt },
      }),
      ...(replaces
        ? [
            this._facts.model.oursBusinessFact.updateMany({
              where: { organizationId: orgId, id: replaces, status: 'confirmed' },
              data: { status: 'replaced', replacedById: ids[0], decidedAt },
            }),
          ]
        : []),
    ]);
  }

  // The words stay as they were found, so where they are from does too.
  setLastDay(orgId: string, id: string, trueUntil: string | null) {
    return this._facts.model.oursBusinessFact.updateMany({ where: { organizationId: orgId, id }, data: { trueUntil } });
  }

  turnDown(orgId: string, id: string) {
    return this._facts.model.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id, status: { in: ['suggested', 'confirmed'] } },
      data: { status: 'turned-down', decidedAt: new Date() },
    });
  }

  // The owner's own words, in use at once. Words that were here before, in
  // any state, get their old id back. `replaces` are the fact they changed and
  // one it went against.
  async saveOwnerFact(orgId: string, fact: OwnerFact, replaces: string[] = []) {
    const matchKey = factKey(fact.value);
    return this._transaction.model.$transaction(async (tx) => {
      const data = {
        category: fact.category,
        sourceKind: fact.sourceUrl ? 'website' : 'owner',
        sourceUrl: fact.sourceUrl,
        trueUntil: fact.trueUntil,
        status: 'confirmed',
        decidedAt: new Date(),
      };
      const saved = await tx.oursBusinessFact.upsert({
        where: { organizationId_matchKey: { organizationId: orgId, matchKey } },
        create: { organizationId: orgId, value: fact.value, matchKey, ...data },
        update: { ...data, quote: null, statedOn: null, otherId: null, replacedById: null },
        select: FACT_SELECT,
      });
      await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id: { in: replaces.filter((id) => id !== saved.id) } },
        data: { status: 'replaced', replacedById: saved.id, decidedAt: new Date() },
      });
      return saved;
    });
  }
}
