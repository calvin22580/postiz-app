// OURS: business learning. The facts bank: what the owner has said yes to,
// changed or turned down. Posts only ever use facts the owner confirmed, and
// only while they are still true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import { BusinessFactRepository } from '@gitroom/nestjs-libraries/ours/learning/business.fact.repository';
import {
  FactCategory,
  factKey,
  FactStatus,
  FoundFact,
  givesWholePrice,
  namesLastDay,
  needsOwnYes,
  repeatsFact,
  similarFacts,
  today,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { leavesOutVat } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { CaptionFact, LEARNED_FIELD } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { normaliseForMatch } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';

export const businessLearningOn = () => process.env.OURS_BUSINESS_LEARNING === 'true';

type StoredFact = Awaited<ReturnType<BusinessFactRepository['list']>>[number];

const over = (f: Pick<StoredFact, 'trueUntil'>, day: string) => !!f.trueUntil && f.trueUntil < day;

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
    const shape = (f: StoredFact) => ({ ...f, needsOwnYes: needsOwnYes(f), leavesOutVat: leavesOutVat(f), over: over(f, day) });
    const only = (status: FactStatus) => facts.filter((f) => f.status === status).map(shape);
    return { suggested: only('suggested'), confirmed: only('confirmed'), turnedDown: only('turned-down') };
  }

  // What a read of the website found that the owner hasn't answered yet, and
  // what they have said yes to. A fact much like an answered one, or read from
  // the same words, isn't asked again. Asked which of two is right, they
  // answered for both. A price they gave with nothing about VAT is asked about
  // again once the website says that VAT comes on top.
  async unanswered(orgId: string, found: FoundFact[]) {
    const day = today();
    const answered = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
    const unanswered = found.filter(
      (f) =>
        !answered.some(
          (a) =>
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

  async confirm(orgId: string, ids: string[]) {
    this.assertOn();
    const facts = await this._businessFactRepository.byIds(orgId, ids);
    if (facts.length !== new Set(ids).size || facts.some((f) => f.status === 'replaced')) throw new HttpException('Some of these are no longer here. Please check them again.', 404);
    if (facts.length > 1 && facts.some(needsOwnYes)) {
      throw new HttpException('Prices, offers, dates and credentials each need their own yes.', 400);
    }
    facts.forEach((f) => this.assertWholePrice(f.value, f.otherValue || ''));
    await this._businessFactRepository.confirm(orgId, ids);
  }

  // trueUntil: left out, it stays as it was; null, it doesn't end.
  async change(orgId: string, id: string, text: string, trueUntil?: string | null) {
    this.assertOn();
    const [current] = await this._businessFactRepository.byIds(orgId, [id]);
    if (!current || current.status === 'replaced') throw new HttpException('That is no longer here.', 404);
    const value = this.clean(text);
    const until = trueUntil === undefined ? current.trueUntil : trueUntil;
    if (until !== current.trueUntil) this.assertNotOver(until);
    this.assertWholePrice(value, current.value);
    if (normaliseForMatch(value) === normaliseForMatch(current.value)) {
      if (until !== current.trueUntil) await this._businessFactRepository.setLastDay(orgId, id, until);
      await this._businessFactRepository.confirm(orgId, [id]);
      return;
    }
    if (current.otherId && normaliseForMatch(value) === normaliseForMatch(current.otherValue)) {
      // they keep what they said yes to before
      await this._businessFactRepository.turnDown(orgId, id);
      await this.change(orgId, current.otherId, text, trueUntil);
      return;
    }
    // they picked what their other page says
    const picked = !!current.otherUrl && normaliseForMatch(value) === normaliseForMatch(current.otherValue);
    await this._businessFactRepository.saveOwnerFact(
      orgId,
      {
        category: current.category,
        value,
        trueUntil: until,
        untilGiven: picked ? until !== current.otherUntil || namesLastDay(value, until || '') : current.untilGiven || until !== current.trueUntil,
        sourceUrl: picked ? current.otherUrl : null,
      },
      id
    );
  }

  async turnDown(orgId: string, id: string) {
    this.assertOn();
    const { count } = await this._businessFactRepository.turnDown(orgId, id);
    if (!count) throw new HttpException('That is no longer here.', 404);
  }

  // The owner's own words: in use at once.
  async add(orgId: string, category: FactCategory, text: string, trueUntil: string | null = null) {
    this.assertOn();
    this.assertNotOver(trueUntil);
    const value = this.clean(text);
    this.assertWholePrice(value);
    const { id } = await this._businessFactRepository.saveOwnerFact(orgId, { category, value, trueUntil, untilGiven: true, sourceUrl: null });
    return { id };
  }

  // What posts are written from: the profile's facts, without any the owner
  // has since told us are wrong, and the learned ones they said yes to.
  // goodUntil is the last day the post is for, so an offer that ends before
  // it isn't used. That the business is shut is, first of all and with its last
  // day when it gave one: posts for the days before it need to know. Null is
  // for writing that stays up, such as a blog post: it gets nothing that ends.
  // While learning is off, or if this fails, posts are written from the profile
  // alone.
  async forPosts(orgId: string, profileFacts: CaptionFact[], goodUntil: string | null = today()): Promise<CaptionFact[]> {
    if (!businessLearningOn()) return profileFacts;
    try {
      const ended = (f: StoredFact) => (goodUntil ? over(f, f.category === 'closed' ? today() : goodUntil) : !!f.trueUntil);
      const said = (f: StoredFact) =>
        goodUntil && over(f, goodUntil) && f.untilGiven ? `${f.value} (only until ${dayjs(f.trueUntil).format('D MMMM YYYY')})` : f.value;
      const facts = await this._businessFactRepository.list(orgId, ['suggested', 'confirmed', 'turned-down', 'replaced']);
      const confirmed = facts.filter((f) => f.status === 'confirmed');
      // turned down, changed or ended, a price still waiting for its VAT, and
      // what they didn't pick of two
      const answered = facts.filter((f) => f.status !== 'suggested');
      const wrong = [
        ...facts.filter((f) => (f.status === 'suggested' ? leavesOutVat(f) : f.status !== 'confirmed' || ended(f))).map((f) => f.value),
        ...answered.flatMap((f) => (f.otherValue && !confirmed.some((c) => factKey(c.value) === factKey(f.otherValue!)) ? f.otherValue : [])),
      ];
      return [
        ...profileFacts.filter((p) => p.field === 'businessName' || !wrong.some((w) => repeatsFact(p.value, w))),
        ...confirmed
          .filter((f) => !ended(f))
          .sort((a, b) => Number(b.category === 'closed') - Number(a.category === 'closed'))
          .map((f, i) => ({ id: `${LEARNED_FIELD}.${i}`, field: LEARNED_FIELD, value: said(f) }) as const),
      ];
    } catch (e) {
      this._logger.error(`Could not read learned facts for org=${orgId}: ${(e as Error)?.message}`);
      return profileFacts;
    }
  }

  private clean(text: string) {
    return text.replace(/\s+/g, ' ').trim();
  }

  private assertWholePrice(value: string, was = '') {
    if (!givesWholePrice(value, was)) {
      throw new HttpException(
        'Posts have to give the whole price, so please say it with VAT, for example “£144 including VAT”. If you don’t charge VAT, say that: “£120, no VAT to pay”.',
        400
      );
    }
  }

  private assertNotOver(trueUntil: string | null) {
    if (trueUntil && trueUntil < today()) throw new HttpException('That date has already passed.', 400);
  }
}
