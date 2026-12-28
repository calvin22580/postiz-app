// OURS: business learning. The facts bank: what the owner has said yes to,
// changed or turned down. Posts only ever use facts the owner confirmed, and
// only while they are still true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import { BusinessFactRepository } from '@gitroom/nestjs-libraries/ours/learning/business.fact.repository';
import {
  atOtherPrice,
  FactCategory,
  factKey,
  FactStatus,
  FoundFact,
  namesLastDay,
  needsOwnYes,
  newlyPriced,
  priced,
  profileLine,
  repeatsFact,
  SettledFact,
  similarFacts,
  today,
  withoutVat,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { BEFORE_VAT, leavesOutVat, pricesBeforeVat, saysWholePrice } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { CaptionFact, LEARNED_FIELD } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { normaliseForMatch } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';

export const businessLearningOn = () => process.env.OURS_BUSINESS_LEARNING === 'true';

type StoredFact = Awaited<ReturnType<BusinessFactRepository['list']>>[number];

const over = (f: Pick<StoredFact, 'trueUntil'>, day: string) => !!f.trueUntil && f.trueUntil < day;
// never the last day when it is only our estimate
const lastDaySaid = (f: StoredFact) =>
  f.trueUntil && f.untilGiven ? `${f.value} (only until ${dayjs(f.trueUntil).format('D MMMM YYYY')})` : f.value;
const withoutNote = (value: string) => value.replace(` ${BEFORE_VAT}`, '');
// Once they have said yes, that is the whole price.
const asksForVat = (f: Pick<StoredFact, 'status' | 'value'>) => f.status !== 'confirmed' && leavesOutVat(f);

@Injectable()
export class BusinessFactService {
  private _logger = new Logger(BusinessFactService.name);

  constructor(private _businessFactRepository: BusinessFactRepository) {}

  private assertOn() {
    if (!businessLearningOn()) {
      throw new HttpException('Not found', 404);
    }
  }

  // Everything the owner can see: waiting for their answer, in use, and
  // turned down (so they can change their mind).
  async overview(orgId: string) {
    const facts = await this._businessFactRepository.list(orgId, ['suggested', 'confirmed', 'turned-down']);
    const day = today();
    const shape = (f: StoredFact) => ({
      ...f,
      needsOwnYes: needsOwnYes(f),
      leavesOutVat: asksForVat(f),
      // what a post could say as it is, if the owner tells us that it is all a
      // customer pays
      wholePrice: asksForVat(f) && !pricesBeforeVat(withoutNote(f.value)).length ? withoutNote(f.value) : null,
      // what they said yes to before is settled
      otherLeavesOutVat: !f.otherId && !!f.otherValue && leavesOutVat({ value: f.otherValue }),
      over: over(f, day),
    });
    const only = (status: FactStatus) => facts.filter((f) => f.status === status).map(shape);
    return { suggested: only('suggested'), confirmed: only('confirmed'), turnedDown: only('turned-down') };
  }

  // What a read of the website found that the owner hasn't answered yet, and
  // what they have said yes to. A fact much like an answered one, or read from
  // the same words, isn't asked again. Asked which of two is right, they
  // answered for both. A price they gave with nothing about VAT is asked about
  // again once the website says that VAT comes on top, and so is what they said
  // yes to once it has ended, in their words or not: the shop can be shut again.
  async unanswered(orgId: string, found: FoundFact[]) {
    const day = today();
    const answered = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
    const ended = (a?: StoredFact): boolean =>
      !a || (a.status !== 'turned-down' && over(a, day) && (a.status === 'confirmed' || ended(answered.find((by) => by.id === a.replacedById))));
    const unanswered = found.filter(
      (f) =>
        !answered.some(
          (a) =>
            !ended(a) &&
            (!leavesOutVat(f) || leavesOutVat(a) || (!!a.otherValue && leavesOutVat({ value: a.otherValue }))) &&
            (similarFacts(a, f) ||
              (!!a.otherValue && similarFacts({ category: a.category, value: a.otherValue }, f)) ||
              (a.category === f.category && !!a.quote && normaliseForMatch(a.quote) === normaliseForMatch(f.quote)))
        )
    );
    return { unanswered, settled: answered.filter((a) => a.status === 'confirmed' && !over(a, day)) };
  }

  async suggest(orgId: string, facts: FoundFact[]) {
    await this._businessFactRepository.suggest(orgId, facts);
  }

  // insteadOf, here and below: what else they said yes to and we no longer use,
  // because this is another price for the same thing.
  async confirm(orgId: string, ids: string[]) {
    this.assertOn();
    const facts = await this._businessFactRepository.byIds(orgId, ids);
    if (facts.length !== new Set(ids).size || facts.some((f) => f.status === 'replaced')) throw new HttpException('Some of these are no longer here. Please check them again.', 404);
    // "all of these are right", from a page that doesn't know yet that one isn't
    if (facts.length > 1 && facts.some((f) => f.status === 'turned-down')) throw new HttpException('You’ve told us since that one of these isn’t right. Please check them again.', 404);
    if (facts.length > 1 && facts.some(needsOwnYes)) {
      throw new HttpException('Prices, offers, dates and credentials each need their own yes.', 400);
    }
    facts.forEach((f) => {
      this.assertWholePrice(f.value, !asksForVat(f));
      this.assertNotOver(f.trueUntil);
    });
    const others = facts.length === 1 ? await this.atOtherPrices(orgId, facts[0]) : [];
    await this._businessFactRepository.confirm(orgId, ids, others.map((f) => f.id));
    return { insteadOf: others.filter((f) => f.id !== facts[0].otherId).map((f) => f.value) };
  }

  // trueUntil: left out, it stays as it was; null, it doesn't end. wholePrice:
  // they told us that this is all a customer pays, which we ask when the website
  // leaves VAT out, or might.
  async change(orgId: string, id: string, text: string, trueUntil?: string | null, wholePrice = false): Promise<{ insteadOf: string[] }> {
    this.assertOn();
    const [current] = await this._businessFactRepository.byIds(orgId, [id]);
    if (!current || current.status === 'replaced') throw new HttpException('That is no longer here.', 404);
    const value = this.clean(text);
    const until = trueUntil === undefined ? current.trueUntil : trueUntil;
    if (until !== current.trueUntil || current.status !== 'confirmed') this.assertNotOver(until);
    const same = factKey(value) === factKey(current.value);
    this.assertWholePrice(value, wholePrice || (!asksForVat(current) && (same || !leavesOutVat({ value }))), asksForVat(current));
    if (same) {
      if (value !== current.value) await this._businessFactRepository.setWords(orgId, id, value);
      if (until !== current.trueUntil) await this._businessFactRepository.setLastDay(orgId, id, until);
      const others = await this.atOtherPrices(orgId, { ...current, trueUntil: until });
      await this._businessFactRepository.confirm(orgId, [id], others.map((f) => f.id));
      return { insteadOf: others.filter((f) => f.id !== current.otherId).map((f) => f.value) };
    }
    if (current.otherId && normaliseForMatch(value) === normaliseForMatch(current.otherValue)) {
      // they keep what they said yes to before
      await this._businessFactRepository.turnDown(orgId, id);
      return this.change(orgId, current.otherId, text, trueUntil, wholePrice);
    }
    // they picked what their other page says
    const picked = !!current.otherUrl && normaliseForMatch(value) === normaliseForMatch(current.otherValue);
    const asFound = value === withoutNote(current.value) ? current.sourceUrl : null;
    const others = await this.atOtherPrices(orgId, { category: current.category, value, trueUntil: until });
    await this._businessFactRepository.saveOwnerFact(
      orgId,
      {
        category: current.category,
        value,
        trueUntil: until,
        untilGiven: picked ? until !== current.otherUntil || namesLastDay(value, until || '') : current.untilGiven || until !== current.trueUntil,
        sourceUrl: picked ? current.otherUrl : asFound,
      },
      [id, ...others.map((f) => f.id)]
    );
    return { insteadOf: others.filter((f) => ![id, current.otherId].includes(f.id)).map((f) => f.value) };
  }

  // profileIsRight: asked whether this or a line of their profile is right,
  // they picked the profile.
  async turnDown(orgId: string, id: string, profileIsRight = false) {
    this.assertOn();
    const { count } = await this._businessFactRepository.turnDown(orgId, id, profileIsRight);
    if (!count) throw new HttpException('That is no longer here.', 404);
  }

  // The owner's own words: in use at once.
  async add(orgId: string, category: FactCategory, text: string, trueUntil: string | null = null) {
    this.assertOn();
    this.assertNotOver(trueUntil);
    const value = this.clean(text);
    this.assertWholePrice(value, !leavesOutVat({ value }));
    const fact = { category, value, trueUntil };
    const others = await this.atOtherPrices(orgId, fact);
    const { id } = await this._businessFactRepository.saveOwnerFact(
      orgId,
      { ...fact, untilGiven: true, sourceUrl: null },
      others.map((f) => f.id)
    );
    return { id, insteadOf: others.filter((f) => f.id !== id).map((f) => f.value) };
  }

  // The last thing they said stands, so a price they gave us before for the
  // same thing makes way.
  private async atOtherPrices(orgId: string, fact: Omit<SettledFact, 'id'>) {
    const confirmed = await this._businessFactRepository.list(orgId, ['confirmed']);
    const now = priced(fact);
    return now ? confirmed.filter((f) => atOtherPrice(priced(f), now)) : [];
  }

  // The same for what they have just typed in their profile. And what they told
  // us before isn't right no longer holds back the words they put right, unless
  // it is still right and only ends later. before: what stood there, whose
  // prices aren't new. The profile is saved already, so this never fails it.
  async typedInProfile(orgId: string, lines: string[], before: string[] = []) {
    const insteadOf = new Set<string>();
    if (!businessLearningOn() || !lines.length) return [];
    try {
      const day = today();
      const answered = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
      const ids = (which: (f: StoredFact) => boolean) => answered.filter(which).map((f) => f.id);
      for (const line of lines) {
        const now = newlyPriced(line, before);
        const old = now ? answered.filter((f) => f.status === 'confirmed' && atOtherPrice(priced(f), now)) : [];
        if (old.length) await this._businessFactRepository.makeWay(orgId, old.map((f) => f.id), line);
        old.forEach((f) => insteadOf.add(f.value));
        const holding = ids(
          (f) => ((f.status !== 'confirmed' || over(f, day)) && repeatsFact(line, f.value)) || (!!f.otherValue && repeatsFact(line, f.otherValue))
        );
        if (holding.length) await this._businessFactRepository.typedSince(orgId, holding, line);
      }
    } catch (e) {
      this._logger.error(`Could not hold what was typed in the profile against the facts of org=${orgId}: ${(e as Error)?.message}`);
    }
    return [...insteadOf];
  }

  // What posts are written from: the profile's facts, without any the owner
  // has since told us are wrong or gave another price for, and the learned ones
  // they said yes to.
  // goodUntil is the last day the post is for, so an offer that ends before
  // it isn't used. That the business is shut is, first of all and with its last
  // day when it gave one: posts for the days before it need to know, from the
  // first one on. Null is for writing that stays up, such as a blog post: it
  // gets nothing that ends.
  // While learning is off, or if this fails, posts are written from the profile
  // alone.
  async forPosts(orgId: string, profileFacts: CaptionFact[], goodUntil: string | null = today(), from = today()): Promise<CaptionFact[]> {
    if (!businessLearningOn()) return profileFacts;
    try {
      const ended = (f: StoredFact) => (goodUntil ? over(f, f.category === 'closed' ? from : goodUntil) : !!f.trueUntil);
      const said = (f: StoredFact) => (goodUntil && over(f, goodUntil) ? lastDaySaid(f) : f.value);
      const facts = await this._businessFactRepository.list(orgId, ['suggested', 'confirmed', 'turned-down', 'replaced']);
      // a price that waits for its VAT, also when they said yes to it before
      // the website mentioned any
      const waiting = facts.filter((f) => f.status === 'suggested' && leavesOutVat(f));
      const confirmed = facts.filter(
        (f) => f.status === 'confirmed' && !waiting.some((w) => w.otherId === f.id || repeatsFact(f.value, withoutVat(w.value)))
      );
      // turned down, changed or ended, and what they didn't pick of two
      const answered = facts.filter((f) => f.status !== 'suggested');
      const wrong = [
        ...waiting.map((f) => ({ words: withoutVat(f.value), typedSince: [] as string[] })),
        ...answered.filter((f) => f.status !== 'confirmed' || ended(f)).map((f) => ({ words: f.value, typedSince: f.typedSince })),
        ...answered.flatMap((f) =>
          f.otherValue && !confirmed.some((c) => factKey(c.value) === factKey(f.otherValue!)) ? { words: f.otherValue, typedSince: f.typedSince } : []
        ),
      ];
      const inUse = confirmed.filter((f) => !ended(f));
      const withPrices = inUse.map(priced);
      // a price they typed in the profile after a learned one took its place
      // then (typedInProfile), so of two that are left the learned one is newer
      const stands = ({ value }: CaptionFact) => {
        const line = priced(profileLine(value));
        return !wrong.some((w) => repeatsFact(value, w.words) && !w.typedSince.includes(factKey(value))) && !withPrices.some((f) => atOtherPrice(f, line));
      };
      return [
        ...profileFacts.filter((p) => p.field === 'businessName' || stands(p)),
        ...inUse
          .sort((a, b) => Number(b.category === 'closed') - Number(a.category === 'closed'))
          .map((f) => ({ id: `${LEARNED_FIELD}.${f.id.slice(0, 8)}`, field: LEARNED_FIELD, value: said(f) }) as const),
      ];
    } catch (e) {
      this._logger.error(`Could not read learned facts for org=${orgId}: ${(e as Error)?.message}`);
      return profileFacts;
    }
  }

  // When they are closed or booked up, said or changed since then: posts
  // written before don't know. A fact only changes when the owner decides
  // something about it, so that is when they said it.
  async closuresSince(orgId: string, since: Date) {
    if (!businessLearningOn()) return [];
    const facts = await this._businessFactRepository.closuresSince(orgId, since);
    return facts.map((f) => ({
      key: `${f.id}:${f.trueUntil || ''}`,
      saidAt: f.updatedAt,
      text: `When we’re closed or booked up: ${lastDaySaid(f)}`,
    }));
  }

  private clean(text: string) {
    return text.replace(/\s+/g, ' ').trim();
  }

  // sure: nothing says that VAT might be left out, or they told us it isn't.
  // asked: they can tick that it isn't
  private assertWholePrice(value: string, sure: boolean, asked = false) {
    if (pricesBeforeVat(value).length) {
      throw new HttpException('Posts have to give the whole price, so please say what it comes to with VAT, for example “£144 including VAT”.', 400);
    }
    if (!sure && !saysWholePrice(value)) {
      throw new HttpException(
        `Posts have to give the whole price, so please ${asked ? 'tick that this is all a customer pays' : 'say “including VAT” or “no VAT to pay”'}.`,
        400
      );
    }
  }

  private assertNotOver(trueUntil: string | null) {
    if (trueUntil && trueUntil < today()) {
      throw new HttpException(`Its last day, ${dayjs(trueUntil).format('D MMMM YYYY')}, has already passed. Please choose a later one, or leave it empty.`, 400);
    }
  }
}
