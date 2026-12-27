// OURS: business learning. Stores facts about the business. Every query is
// scoped to the organisation.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  factKey,
  FactStatus,
  FoundFact,
  today,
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
  untilGiven: true,
  otherValue: true,
  otherUrl: true,
  otherUntil: true,
  otherId: true,
  replacedById: true,
  status: true,
} as const;

export interface OwnerFact {
  category: string;
  value: string;
  // the last day it is true (YYYY-MM-DD), or null when it doesn't end
  trueUntil: string | null;
  // that day is the website's or the owner's, not our estimate
  untilGiven: boolean;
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

  closuresSince(orgId: string, since: Date) {
    return this._facts.model.oursBusinessFact.findMany({
      where: {
        organizationId: orgId,
        category: 'closed',
        status: 'confirmed',
        updatedAt: { gte: since },
        OR: [{ trueUntil: null }, { trueUntil: { gte: today() } }],
      },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      select: { ...FACT_SELECT, updatedAt: true },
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
  // same words are never suggested twice, unless they had ended since.
  async suggest(orgId: string, facts: FoundFact[]) {
    const now = Date.now();
    const ended = { status: { in: ['confirmed', 'replaced'] }, trueUntil: { lt: today() }, matchKey: { in: facts.map((f) => f.matchKey) } };
    await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.deleteMany({ where: { organizationId: orgId, OR: [{ status: 'suggested' }, ended] } }),
      this._facts.model.oursBusinessFact.createMany({
        // a moment apart, so that they are shown in the order they came in
        data: facts.map((f, i) => ({ organizationId: orgId, status: 'suggested', ...f, createdAt: new Date(now + i) })),
        skipDuplicates: true,
      }),
    ]);
  }

  // Only facts still waiting for an answer, or turned down before. One that
  // goes against what they said yes to earlier takes its place.
  confirm(orgId: string, ids: string[]) {
    return this._transaction.model.$transaction(async (tx) => {
      const against = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, id: { in: ids }, otherId: { not: null } },
        select: FACT_SELECT,
      });
      await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id: { in: ids }, status: { in: ['suggested', 'turned-down'] } },
        data: { status: 'confirmed', otherId: null, decidedAt: new Date() },
      });
      for (const fact of against) await this.replace(tx, orgId, [fact.otherId!], fact);
    });
  }

  // The same words, put a little better ("mot" to "MOT"): still from the same page.
  async setWords(orgId: string, id: string, value: string) {
    await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.updateMany({ where: { organizationId: orgId, id }, data: { value } }),
      this._facts.model.oursBusinessFact.updateMany({ where: { organizationId: orgId, otherId: id }, data: { otherValue: value } }),
    ]);
  }

  // The words stay as they were found, so where they are from does too.
  async setLastDay(orgId: string, id: string, trueUntil: string | null) {
    await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.updateMany({ where: { organizationId: orgId, id }, data: { trueUntil, untilGiven: true } }),
      this._facts.model.oursBusinessFact.updateMany({ where: { organizationId: orgId, otherId: id }, data: { otherUntil: trueUntil } }),
    ]);
  }

  // Nothing goes against it any more: a new price is then a plain question.
  async turnDown(orgId: string, id: string) {
    const [turnedDown] = await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id, status: { in: ['suggested', 'confirmed'] } },
        data: { status: 'turned-down', decidedAt: new Date() },
      }),
      this._facts.model.oursBusinessFact.updateMany({
        where: { organizationId: orgId, otherId: id },
        data: { otherId: null, otherValue: null, otherUntil: null },
      }),
    ]);
    return turnedDown;
  }

  // The owner's own words, in use at once. Words that were here before, in
  // any state, get their old id back. `replaces` is the fact they changed.
  async saveOwnerFact(orgId: string, fact: OwnerFact, replaces?: string) {
    const matchKey = factKey(fact.value);
    const changed = replaces ? [replaces] : [];
    return this._transaction.model.$transaction(async (tx) => {
      const before = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, OR: [{ id: { in: changed } }, { matchKey }] },
        select: FACT_SELECT,
      });
      const data = {
        category: fact.category,
        sourceKind: fact.sourceUrl ? 'website' : 'owner',
        sourceUrl: fact.sourceUrl,
        trueUntil: fact.trueUntil,
        untilGiven: fact.untilGiven,
        status: 'confirmed',
        decidedAt: new Date(),
      };
      const saved = await tx.oursBusinessFact.upsert({
        where: { organizationId_matchKey: { organizationId: orgId, matchKey } },
        create: { organizationId: orgId, value: fact.value, matchKey, ...data },
        update: { ...data, value: fact.value, quote: null, statedOn: null, otherId: null, replacedById: null },
        select: FACT_SELECT,
      });
      await this.replace(tx, orgId, [...changed, ...before.flatMap((f) => f.otherId || [])], saved);
      return saved;
    });
  }

  // What went against the old one goes against the new one now.
  private async replace(
    tx: Prisma.TransactionClient,
    orgId: string,
    ids: string[],
    by: { id: string; value: string; trueUntil: string | null }
  ) {
    const old = ids.filter((id) => id !== by.id);
    await tx.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id: { in: old } },
      data: { status: 'replaced', replacedById: by.id, decidedAt: new Date() },
    });
    await tx.oursBusinessFact.updateMany({
      where: { organizationId: orgId, otherId: { in: [...old, by.id] }, id: { not: by.id } },
      data: { otherId: by.id, otherValue: by.value, otherUntil: by.trueUntil },
    });
  }
}
