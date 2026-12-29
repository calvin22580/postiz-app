// OURS: business learning. Stores facts about the business. Every query is
// scoped to the organisation.
import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  factKey,
  FactStatus,
  FoundFact,
  onSameDays,
  today,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { asOneStep } from '@gitroom/nestjs-libraries/ours/publishing/post.send';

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
  trueFrom: true,
  otherValue: true,
  otherUrl: true,
  otherUntil: true,
  otherId: true,
  replacedById: true,
  wasInUse: true,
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
  // being shut: the first day of that, when it is still to come
  trueFrom: string | null;
  // the page it is on, when they picked it from their own website
  sourceUrl: string | null;
}

// Two facts of the same words that hold on some of the same days, or one that
// has ended.
type Days = Pick<OwnerFact, 'trueFrom' | 'trueUntil'>;
const hasEnded = (f: Days) => !!f.trueUntil && f.trueUntil < today();
const makesWayFor = (old: Days, now: Days) => hasEnded(old) || onSameDays(old, now);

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

  // Businesses that have said they are closed or booked up, on days not yet
  // over. For our own background check: only which businesses they are.
  withClosures() {
    return this._facts.model.oursBusinessFact.findMany({
      where: { category: 'closed', status: 'confirmed', OR: [{ trueUntil: null }, { trueUntil: { gte: today() } }] },
      distinct: ['organizationId'],
      select: { organizationId: true },
    });
  }

  byIds(orgId: string, ids: string[]) {
    return this._facts.model.oursBusinessFact.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      select: FACT_SELECT,
    });
  }

  // What a read found, in place of the suggestions of an earlier one the
  // owner never answered. Anything they did answer stays as it is, their own
  // words too, and the same words are never suggested twice, unless they had
  // ended since or are about being shut on other days.
  async suggest(orgId: string, facts: FoundFact[]) {
    const now = Date.now();
    const ended = { status: { in: ['confirmed', 'replaced'] }, trueUntil: { lt: today() }, matchKey: { in: facts.map((f) => f.matchKey) } };
    await this._transaction.model.$transaction(async (tx) => {
      const against = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, status: { in: ['confirmed', 'replaced', 'turned-down'] } },
        select: { ...FACT_SELECT, matchKey: true },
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
      const ownKey = (f: FoundFact) =>
        f.category === 'closed' && against.some((a) => a.matchKey === f.matchKey && (hasEnded(a) || !onSameDays(a, f))) ? `${f.matchKey} ${randomUUID()}` : f.matchKey;
      await tx.oursBusinessFact.deleteMany({ where: { organizationId: orgId, OR: [{ status: 'suggested', sourceKind: { not: 'owner' } }, ended] } });
      await tx.oursBusinessFact.createMany({
        // a moment apart, so that they are shown in the order they came in
        data: facts.map((f, i) => ({ organizationId: orgId, status: 'suggested', ...upToDate(f), matchKey: ownKey(f), createdAt: new Date(now + i) })),
        skipDuplicates: true,
      });
    });
  }

  // Only facts still waiting for an answer, or, by itself, one turned down
  // before: "all of these are right" doesn't go over a no of a moment ago. One
  // that goes against what they said yes to earlier takes its place, and that of
  // `replaces`. Both answers to one question at the same moment leave one of
  // the two prices. Two that nobody has seen together yet can both stay.
  confirm(orgId: string, ids: string[], replaces: string[] = []) {
    const waiting = ids.length > 1 ? ['suggested'] : ['suggested', 'turned-down'];
    return asOneStep(this._transaction.model, async (tx) => {
      // not one that something else took the place of a moment ago
      const facts = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, id: { in: ids }, status: { in: ['confirmed', ...waiting] } },
        select: FACT_SELECT,
      });
      await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id: { in: ids }, status: { in: waiting } },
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
  // keepsOther: what it was held against is right, and stays in use. Taking
  // back a yes isn't saying that the other one was wrong too (wasInUse).
  async turnDown(orgId: string, id: string, keepsOther = false) {
    return this._transaction.model.$transaction(async (tx) => {
      const [takenBack] = await tx.oursBusinessFact.findMany({ where: { organizationId: orgId, id, status: 'confirmed' }, select: FACT_SELECT });
      // what they had said yes to before it is a question again
      if (takenBack) {
        await tx.oursBusinessFact.updateMany({
          where: { organizationId: orgId, replacedById: id, status: 'replaced', wasInUse: true },
          data: { status: 'suggested', replacedById: null, otherId: null, otherValue: null, otherUntil: null, decidedAt: null },
        });
      }
      const turnedDown = await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, id, status: { in: ['suggested', 'confirmed'] } },
        data: { status: 'turned-down', wasInUse: !!takenBack, typedSince: [], decidedAt: new Date(), ...(keepsOther ? { otherValue: null, otherUntil: null } : {}) },
      });
      await tx.oursBusinessFact.updateMany({
        where: { organizationId: orgId, otherId: id },
        data: { otherId: null, otherValue: null, otherUntil: null },
      });
      return turnedDown;
    });
  }

  // The owner's own words, in use at once. Words that were here before, in
  // any state, get their old id back, unless they are for other days (being shut).
  // `changed` is the fact they put right: that was wrong, and so was the one it
  // was held against. `replaces` were in use, and go against these words.
  async saveOwnerFact(orgId: string, fact: OwnerFact, changed: string[] = [], replaces: string[] = []) {
    const words = factKey(fact.value);
    return asOneStep(this._transaction.model, async (tx) => {
      const there = await tx.oursBusinessFact.findMany({
        where: { organizationId: orgId, OR: [{ id: { in: changed } }, { matchKey: { startsWith: words } }] },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { ...FACT_SELECT, matchKey: true },
      });
      const before = there.filter((f) => changed.includes(f.id) || makesWayFor(f, fact));
      const inTheseWords = before.filter((f) => f.matchKey.startsWith(words));
      const own = inTheseWords.find((f) => changed.includes(f.id)) || inTheseWords[0];
      const matchKey = own?.matchKey || (there.some((f) => f.matchKey === words) ? `${words} ${randomUUID()}` : words);
      const data = {
        category: fact.category,
        sourceKind: fact.sourceUrl ? 'website' : 'owner',
        sourceUrl: fact.sourceUrl,
        trueUntil: fact.trueUntil,
        untilGiven: fact.untilGiven,
        trueFrom: fact.trueFrom,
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
      const wrong = [...before.map((f) => f.id), ...before.filter((f) => changed.includes(f.id)).flatMap((f) => f.otherId || [])];
      const right = [...replaces, ...before.flatMap((f) => f.otherId || [])].filter((id) => !wrong.includes(id));
      await this.replace(tx, orgId, right, saved);
      await this.replace(tx, orgId, wrong, saved, false);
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

  // What went against the old one goes against the new one now. right: it can
  // come back when they take the new one back.
  private async replace(
    tx: Prisma.TransactionClient,
    orgId: string,
    ids: string[],
    by: { id: string; value: string; trueUntil: string | null },
    right = true
  ) {
    const old = ids.filter((id) => id !== by.id);
    const replaced = { status: 'replaced', replacedById: by.id, typedSince: [] as string[], decidedAt: new Date() };
    await tx.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id: { in: old }, status: { in: ['suggested', 'turned-down'] } },
      data: { ...replaced, wasInUse: false },
    });
    await tx.oursBusinessFact.updateMany({
      where: { organizationId: orgId, id: { in: old }, status: 'confirmed' },
      data: { ...replaced, wasInUse: right },
    });
    await tx.oursBusinessFact.updateMany({
      where: { organizationId: orgId, otherId: { in: [...old, by.id] }, id: { not: by.id } },
      data: { otherId: by.id, otherValue: by.value, otherUntil: by.trueUntil },
    });
  }
}
