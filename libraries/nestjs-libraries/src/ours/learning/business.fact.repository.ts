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
  typedSince: true,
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
    await this._transaction.model.$transaction(async (tx) => {
      const against = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, status: { in: ['confirmed', 'replaced', 'turned-down'] } },
        select: FACT_SELECT,
      });
      // they can have changed or turned down what it is held against while the
      // website was still being read
      const nowSays = (id: string | null, seen: string[] = []): (typeof against)[number] | undefined => {
        const fact = against.find((f) => f.id === id);
        if (fact?.status !== 'replaced' || seen.includes(fact.id)) return fact?.status === 'confirmed' ? fact : undefined;
        return nowSays(fact.replacedById, [...seen, fact.id]);
      };
      const upToDate = (f: FoundFact) => {
        const other = f.otherId ? nowSays(f.otherId) : null;
        return f.otherId ? { ...f, otherId: other?.id ?? null, otherValue: other?.value ?? null, otherUntil: other?.trueUntil ?? null } : f;
      };
      await tx.oursBusinessFact.deleteMany({ where: { organizationId: orgId, OR: [{ status: 'suggested' }, ended] } });
      await tx.oursBusinessFact.createMany({
        // a moment apart, so that they are shown in the order they came in
        data: facts.map((f, i) => ({ organizationId: orgId, status: 'suggested', ...upToDate(f), createdAt: new Date(now + i) })),
        skipDuplicates: true,
      });
    });
  }

  // Only facts still waiting for an answer, or turned down before. One that
  // goes against what they said yes to earlier takes its place, and that of
  // `replaces`.
  confirm(orgId: string, ids: string[], replaces: string[] = []) {
    return this._transaction.model.$transaction(async (tx) => {
      // not one that something else took the place of a moment ago
      const facts = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, id: { in: ids }, status: { in: ['suggested', 'confirmed', 'turned-down'] } },
        select: FACT_SELECT,
      });
      await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id: { in: ids }, status: { in: ['suggested', 'turned-down'] } },
        data: { status: 'confirmed', otherId: null, typedSince: [], decidedAt: new Date() },
      });
      for (const fact of facts) {
        const old = [...(fact.otherId ? [fact.otherId] : []), ...replaces];
        if (old.length) await this.replace(tx, orgId, old, fact);
      }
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
  // keepsOther: what it was held against is right, and stays in use.
  async turnDown(orgId: string, id: string, keepsOther = false) {
    return this._transaction.model.$transaction(async (tx) => {
      // taking back a yes isn't saying that the other one was wrong too
      const [takenBack] = await tx.oursBusinessFact.findMany({ where: { organizationId: orgId, id, status: 'confirmed' }, select: FACT_SELECT });
      if (takenBack) {
        await tx.oursBusinessFact.updateMany({ where: { organizationId: orgId, id }, data: { otherValue: null, otherUntil: null } });
      }
      // nor what they had said yes to before it. Words that they changed were.
      if (takenBack && takenBack.sourceKind !== 'owner') {
        await tx.oursBusinessFact.updateMany({
          where: { organizationId: orgId, replacedById: id, status: 'replaced' },
          data: { status: 'suggested', replacedById: null, otherId: null, otherValue: null, otherUntil: null, decidedAt: null },
        });
      }
      const turnedDown = await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id, status: { in: ['suggested', 'confirmed'] } },
        data: { status: 'turned-down', typedSince: [], decidedAt: new Date(), ...(keepsOther ? { otherValue: null, otherUntil: null } : {}) },
      });
      await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, otherId: id },
        data: { otherId: null, otherValue: null, otherUntil: null },
      });
      return turnedDown;
    });
  }

  // The owner's own words, in use at once. Words that were here before, in
  // any state, get their old id back. `changed` is the fact they changed, and
  // any other that these words go against.
  async saveOwnerFact(orgId: string, fact: OwnerFact, changed: string[] = []) {
    const matchKey = factKey(fact.value);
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
        typedSince: [] as string[],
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

  // A price they typed in their profile takes the place of what they said yes
  // to before. What still waits and was held against that is held against the
  // profile now.
  async makeWay(orgId: string, ids: string[], line: string) {
    await this._transaction.model.$transaction([
      this._facts.model.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id: { in: ids } },
        data: { status: 'replaced', replacedById: null, typedSince: [], decidedAt: new Date() },
      }),
      this._facts.model.oursBusinessFact.updateMany({
        where: { organizationId: orgId, otherId: { in: ids }, status: 'suggested' },
        data: { otherId: null, otherValue: line, otherUntil: null },
      }),
      this._facts.model.oursBusinessFact.updateMany({
        where: { organizationId: orgId, otherId: { in: ids } },
        data: { otherId: null, otherValue: null, otherUntil: null },
      }),
    ]);
  }

  // These answers no longer count against a line of the profile.
  async typedSince(orgId: string, ids: string[], line: string) {
    await this._facts.model.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id: { in: ids } },
      data: { typedSince: { push: factKey(line) } },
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
      data: { status: 'replaced', replacedById: by.id, typedSince: [], decidedAt: new Date() },
    });
    await tx.oursBusinessFact.updateMany({
      where: { organizationId: orgId, otherId: { in: [...old, by.id] }, id: { not: by.id } },
      data: { otherId: by.id, otherValue: by.value, otherUntil: by.trueUntil },
    });
  }
}
