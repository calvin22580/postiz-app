// OURS: business learning. The facts bank: what the owner has said yes to,
// changed or turned down. Posts only ever use facts the owner confirmed, and
// only while they are still true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { BusinessFactRepository } from '@gitroom/nestjs-libraries/ours/learning/business.fact.repository';
import {
  FactCategory,
  FactStatus,
  FoundFact,
  needsOwnYes,
  repeatsFact,
  similarFacts,
  today,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';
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
    const shape = (f: StoredFact) => ({ ...f, needsOwnYes: needsOwnYes(f), over: over(f, day) });
    const only = (status: FactStatus) => facts.filter((f) => f.status === status).map(shape);
    return { suggested: only('suggested'), confirmed: only('confirmed'), turnedDown: only('turned-down') };
  }

  // What a read of the website found. A fact much like one the owner has
  // already answered, or read from the same words, isn't asked again. Asked
  // which of two pages is right, they answered for both.
  async suggest(orgId: string, found: FoundFact[]) {
    const answered = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
    const fresh = found.filter(
      (f) =>
        !answered.some(
          (a) =>
            similarFacts(a, f) ||
            (!!a.otherValue && similarFacts({ category: a.category, value: a.otherValue }, f)) ||
            (a.category === f.category && !!a.quote && normaliseForMatch(a.quote) === normaliseForMatch(f.quote))
        )
    );
    await this._businessFactRepository.suggest(orgId, fresh);
    return fresh.length;
  }

  async confirm(orgId: string, ids: string[]) {
    this.assertOn();
    const facts = await this._businessFactRepository.byIds(orgId, ids);
    if (facts.length !== new Set(ids).size) throw new HttpException('Some of these are no longer here. Please check them again.', 404);
    if (facts.length > 1 && facts.some(needsOwnYes)) {
      throw new HttpException('Prices, offers, dates and credentials each need their own yes.', 400);
    }
    await this._businessFactRepository.confirm(orgId, ids);
  }

  // trueUntil: left out, it stays as it was; null, it doesn't end.
  async change(orgId: string, id: string, text: string, trueUntil?: string | null) {
    this.assertOn();
    const [current] = await this._businessFactRepository.byIds(orgId, [id]);
    if (!current || current.status === 'replaced') throw new HttpException('That is no longer here.', 404);
    const value = this.clean(text);
    const until = trueUntil === undefined ? current.trueUntil : trueUntil;
    if (until === current.trueUntil && normaliseForMatch(value) === normaliseForMatch(current.value)) {
      await this._businessFactRepository.confirm(orgId, [id]);
      return;
    }
    this.assertNotOver(until);
    await this._businessFactRepository.saveOwnerFact(orgId, { category: current.category, value, trueUntil: until }, id);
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
    const { id } = await this._businessFactRepository.saveOwnerFact(orgId, { category, value: this.clean(text), trueUntil });
    return { id };
  }

  // What posts are written from: the profile's facts, without any the owner
  // has since told us are wrong, and the learned ones they said yes to.
  // goodUntil is the last day the post is for, so an offer that ends before
  // it isn't used. Null is for writing that stays up, such as a blog post: it
  // gets nothing that ends. While learning is off, or if this fails, posts
  // are written from the profile alone.
  async forPosts(orgId: string, profileFacts: CaptionFact[], goodUntil: string | null = today()): Promise<CaptionFact[]> {
    if (!businessLearningOn()) return profileFacts;
    try {
      const facts = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
      const wrong = facts.filter((f) => f.status !== 'confirmed');
      return [
        ...profileFacts.filter((p) => p.field === 'businessName' || !wrong.some((f) => repeatsFact(p.value, f.value))),
        ...facts
          .filter((f) => f.status === 'confirmed' && (goodUntil ? !over(f, goodUntil) : !f.trueUntil))
          .map((f, i) => ({ id: `${LEARNED_FIELD}.${i}`, field: LEARNED_FIELD, value: f.value }) as const),
      ];
    } catch (e) {
      this._logger.error(`Could not read learned facts for org=${orgId}: ${(e as Error)?.message}`);
      return profileFacts;
    }
  }

  private clean(text: string) {
    return text.replace(/\s+/g, ' ').trim();
  }

  private assertNotOver(trueUntil: string | null) {
    if (trueUntil && trueUntil < today()) throw new HttpException('That date has already passed.', 400);
  }
}
