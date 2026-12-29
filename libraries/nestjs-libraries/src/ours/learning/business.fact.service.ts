// OURS: business learning. The facts bank: what the owner has said yes to,
// changed or turned down. Posts only ever use facts the owner confirmed, and
// only while they are still true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import { BusinessFactRepository } from '@gitroom/nestjs-libraries/ours/learning/business.fact.repository';
import {
  atOtherPrice,
  editedAway,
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
  repeatsPrice,
  SettledFact,
  sameFact,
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
// What they didn't pick of two. Taking back their yes doesn't make what their
// profile says wrong, or what they had told us before.
const notPicked = (f: StoredFact) => (f.status === 'turned-down' && f.wasInUse && !f.otherUrl ? null : f.otherValue);
const inWords = (day: string) => dayjs(day).format('D MMMM YYYY');
// its last day open counts as naming the first one shut
const names = (words: string | null, first: string) => namesLastDay(words || '', dayjs(first).subtract(1, 'day').format('YYYY-MM-DD'));
const guessed = (f: StoredFact) => !!f.trueFrom && !!f.quote && !names(f.value, f.trueFrom) && !names(f.quote, f.trueFrom);
// A fact for posts from one day to another, with its own days when it starts
// or ends among them. Never a last day that is only our estimate.
const withDays = (f: StoredFact, from: string, goodUntil: string | null) => {
  const last = f.trueUntil && f.untilGiven ? inWords(f.trueUntil) : '';
  // it can be closed on the 25th and the 1st, and open in between
  const days = f.trueFrom && names(f.value, f.trueFrom) ? 'on the days it gives, ' : '';
  // days they chose always go with their words, which can say "next week"
  if (!goodUntil || !f.trueFrom || (f.trueFrom <= from && f.quote)) {
    return last && goodUntil && over(f, goodUntil) ? `${f.value} (only ${days}until ${last})` : f.value;
  }
  const first = inWords(f.trueFrom);
  if (guessed(f)) {
    return `${f.value} (not before ${first}, which is our own guess, so never name that day${last ? `; only until ${last}` : ''})`;
  }
  return `${f.value} (only ${first === last ? `on ${first}` : `${days}from ${first}${last ? ` until ${last}` : ''}`})`;
};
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
      // the other one's last day, when it isn't our own estimate
      otherUntilGiven: !!f.otherValue && !!f.otherUntil && namesLastDay(f.otherValue, f.otherUntil),
      over: over(f, day),
    });
    const only = (status: FactStatus) => facts.filter((f) => f.status === status).map(shape);
    return { suggested: only('suggested'), confirmed: only('confirmed'), turnedDown: only('turned-down') };
  }

  // What a read of the website found that the owner hasn't answered yet, and
  // what they have said yes to. A fact much like an answered one, or read from
  // the same words, isn't asked again. Asked which of two is right, they
  // answered for both. One sentence can give two prices, so another one in it is
  // new. A price they gave with nothing about VAT is asked about
  // again once the website says that VAT comes on top, and so is what they said
  // yes to once it has ended, in their words or not: the shop can be shut again.
  // Being shut on other days than they said no to is new too, unless the page
  // still says what it said then.
  async unanswered(orgId: string, found: FoundFact[]) {
    const day = today();
    const answered = (await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced'])).map((f) => ({ ...f, otherValue: notPicked(f) }));
    const ended = (a?: StoredFact): boolean =>
      !a || (a.status !== 'turned-down' && over(a, day) && (a.status === 'confirmed' || ended(answered.find((by) => by.id === a.replacedById))));
    const unanswered = found.filter(
      (f) =>
        !answered.some(
          (a) =>
            !ended(a) &&
            (!leavesOutVat(f) || leavesOutVat(a) || (!!a.otherValue && leavesOutVat({ value: a.otherValue }))) &&
            ((sameFact(a, f) && !(f.category === 'closed' && a.status === 'turned-down' && over(a, day))) ||
              (!!a.otherValue && similarFacts({ category: a.category, value: a.otherValue }, f)) ||
              (a.category === f.category && !!a.quote && normaliseForMatch(a.quote) === normaliseForMatch(f.quote) && repeatsPrice(a.value, f.value)))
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
      this.assertNotOver(f.trueUntil, f.category);
      // "yes" doesn't say whether it ends
      if (f.status !== 'confirmed' && f.category !== 'closed') this.itsDays({ category: f.category, trueUntil: f.trueUntil ?? undefined }, false);
    });
    const others = facts.length === 1 ? await this.atOtherPrices(orgId, facts[0]) : [];
    await this._businessFactRepository.confirm(orgId, ids, others.map((f) => f.id));
    return { insteadOf: others.filter((f) => f.id !== facts[0].otherId).map((f) => f.value) };
  }

  // trueUntil: left out, it stays as it was; null, it doesn't end. wholePrice:
  // they told us that this is all a customer pays, which we ask when the website
  // leaves VAT out, or might. trueFrom and everyWeek are for being shut, as in add.
  async change(
    orgId: string,
    id: string,
    text: string,
    trueUntil?: string | null,
    wholePrice = false,
    trueFrom?: string | null,
    everyWeek = false
  ): Promise<{ insteadOf: string[] }> {
    this.assertOn();
    const [current] = await this._businessFactRepository.byIds(orgId, [id]);
    if (!current || current.status === 'replaced') throw new HttpException('That is no longer here.', 404);
    const value = this.clean(text);
    const same = factKey(value) === factKey(current.value);
    const other = !!current.otherValue && normaliseForMatch(value) === normaliseForMatch(current.otherValue);
    // they keep what they said yes to before
    const keepsOld = !!current.otherId && other;
    const asItWas = (keepsOld || same) && trueFrom === undefined && !everyWeek;
    // they picked what their other page says, with the last day that page gives
    const picked = !!current.otherUrl && other;
    // an offer without a last day only had none for good once they said yes
    const lastDay = picked ? current.otherUntil ?? undefined : current.trueUntil || current.status === 'confirmed' ? current.trueUntil : undefined;
    const { from, until } = this.itsDays(
      {
        category: current.category,
        trueFrom: !asItWas ? trueFrom : keepsOld ? null : current.trueFrom,
        trueUntil: trueUntil !== undefined ? trueUntil : keepsOld ? current.otherUntil : lastDay,
      },
      everyWeek,
      asItWas
    );
    if (until !== current.trueUntil || current.status !== 'confirmed') this.assertNotOver(until, current.category);
    this.assertWholePrice(value, wholePrice || (!asksForVat(current) && (same || !leavesOutVat({ value }))), asksForVat(current));
    // the days of being shut are theirs now, whatever the page says
    const ownDays = current.category === 'closed' && !asItWas;
    if (same && !ownDays) {
      if (value !== current.value) await this._businessFactRepository.setWords(orgId, id, value);
      if (until !== current.trueUntil) await this._businessFactRepository.setLastDay(orgId, id, until);
      const others = await this.atOtherPrices(orgId, { ...current, trueUntil: until });
      await this._businessFactRepository.confirm(orgId, [id], others.map((f) => f.id));
      return { insteadOf: others.filter((f) => f.id !== current.otherId).map((f) => f.value) };
    }
    if (keepsOld) {
      await this._businessFactRepository.turnDown(orgId, id);
      return this.change(orgId, current.otherId!, text, trueUntil, wholePrice, trueFrom, everyWeek);
    }
    // a day that is only our estimate stays one until they change it
    const estimate = until === current.otherUntil || (until === current.trueUntil && !current.untilGiven);
    const asFound = value === withoutNote(current.value) ? current.sourceUrl : null;
    const others = await this.atOtherPrices(orgId, { category: current.category, value, trueUntil: until });
    await this._businessFactRepository.saveOwnerFact(
      orgId,
      {
        category: current.category,
        value,
        trueUntil: until,
        trueFrom: from,
        untilGiven: ownDays || (picked ? !estimate || namesLastDay(value, until || '') : current.untilGiven || until !== current.trueUntil),
        sourceUrl: picked ? current.otherUrl : asFound,
      },
      [id],
      others.map((f) => f.id)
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

  // The owner's own words: in use at once. trueUntil: null, it doesn't end; left
  // out, they haven't said. trueFrom and everyWeek are for being shut: its first
  // day, or that it is the same every week.
  async add(orgId: string, category: FactCategory, text: string, trueUntil?: string | null, trueFrom?: string | null, everyWeek = false) {
    this.assertOn();
    this.assertNotOver(trueUntil || null, category);
    const value = this.clean(text);
    this.assertWholePrice(value, !leavesOutVat({ value }));
    const { from, until } = this.itsDays({ category, trueUntil, trueFrom }, everyWeek);
    const fact = { category, value, trueUntil: until };
    const others = await this.atOtherPrices(orgId, fact);
    const { id } = await this._businessFactRepository.saveOwnerFact(
      orgId,
      { ...fact, untilGiven: true, trueFrom: from, sourceUrl: null },
      [],
      others.map((f) => f.id)
    );
    return { id, insteadOf: others.filter((f) => f.id !== id).map((f) => f.value) };
  }

  // When posts may say it. We never work that out from the owner's own words:
  // "closed Thursday and Friday this week" would stay in posts for ever, and so
  // would "sale ends Sunday". They choose the first and the last day of being
  // shut, or say that it is every week, and the last day of an offer or an event,
  // or say that it doesn't end.
  // settled: days of being shut that stay as they were.
  private itsDays(fact: { category: string; trueFrom?: string | null; trueUntil?: string | null }, everyWeek: boolean, settled = false) {
    const { category, trueFrom = null, trueUntil = null } = fact;
    if (category !== 'closed') {
      if (fact.trueUntil === undefined && ['offer', 'event'].includes(category)) {
        throw new HttpException('Please choose its last day, so posts know when to stop saying it. You can change it later. Or tick that it doesn’t end.', 400);
      }
      return { from: null, until: trueUntil };
    }
    if (everyWeek) return { from: null, until: null };
    if ((!trueFrom || !trueUntil) && !settled) {
      throw new HttpException('Please choose the first and the last day, so posts say it at the right time. You can change them later. Or tick that it’s every week.', 400);
    }
    if (trueFrom && trueUntil && trueUntil < trueFrom) {
      throw new HttpException('The last day can’t be before the first one. Please check them.', 400);
    }
    return { from: trueFrom, until: trueUntil };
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
  // it is still right and only ends later. after: what the profile says there
  // now. before: what stood there, whose prices aren't new. The profile is
  // saved already, so this never fails it.
  async typedInProfile(orgId: string, after: string[], before: string[] = []) {
    const insteadOf = new Set<string>();
    const lines = after.filter((line) => !before.includes(line));
    if (!businessLearningOn() || !lines.length) return [];
    try {
      const day = today();
      const answered = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
      const ids = (which: (f: StoredFact) => boolean) => answered.filter(which).map((f) => f.id);
      for (const line of lines) {
        const now = newlyPriced(line, before);
        // also when they had picked the learned one over what stood there
        const old = answered.filter(
          (f) =>
            f.status === 'confirmed' &&
            (atOtherPrice(priced(f), now) ||
              (!!f.otherValue && !repeatsPrice(line, f.value) && atOtherPrice(priced({ ...f, value: f.otherValue, trueUntil: f.otherUntil }), now)) ||
              editedAway(f.value, line, before, after))
        );
        if (old.length) await this._businessFactRepository.makeWay(orgId, old.map((f) => f.id), line);
        old.forEach((f) => insteadOf.add(f.value));
        const holding = ids(
          (f) => ((f.status !== 'confirmed' || old.includes(f) || over(f, day)) && repeatsFact(line, f.value)) || (!!f.otherValue && repeatsFact(line, f.otherValue))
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
  // it isn't used. That the business is shut is, first of all, when any day from
  // `from` to then is one of those. It comes with its days: posts for the other
  // ones need to know. Null is for writing that stays up, such as a blog post: it
  // gets nothing that ends.
  // While learning is off, posts are written from the profile alone. If this
  // fails nothing is written: the profile can still say what they told us is wrong.
  async forPosts(orgId: string, profileFacts: CaptionFact[], goodUntil: string | null = today(), from = today()): Promise<CaptionFact[]> {
    if (!businessLearningOn()) return profileFacts;
    try {
      // over by then, or not yet
      const ended = (f: StoredFact) =>
        goodUntil ? over(f, f.category === 'closed' ? from : goodUntil) || (!!f.trueFrom && f.trueFrom > goodUntil) : !!f.trueUntil || !!f.trueFrom;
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
          notPicked(f) && !confirmed.some((c) => factKey(c.value) === factKey(notPicked(f)!)) ? { words: notPicked(f)!, typedSince: f.typedSince } : []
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
          .map((f) => ({ id: `${LEARNED_FIELD}.${f.id.slice(0, 8)}`, field: LEARNED_FIELD, value: withDays(f, from, goodUntil) }) as const),
      ];
    } catch (e) {
      this._logger.error(`Could not read learned facts for org=${orgId}: ${(e as Error)?.message}`);
      throw new HttpException('We couldn’t check what you’ve told us about your business. Please try again.', 503);
    }
  }

  // When they are closed or booked up, said or changed since then: posts
  // written before don't know. A fact only changes when the owner decides
  // something about it, so that is when they said it. The owner reads these
  // words, so a first day we only worked out isn't in them.
  async closuresSince(orgId: string, since: Date) {
    if (!businessLearningOn()) return [];
    const facts = await this._businessFactRepository.closuresSince(orgId, since);
    return facts.map((f) => ({
      key: `${f.id}:${f.trueUntil || ''}`,
      saidAt: f.updatedAt,
      text: `When we’re closed or booked up: ${withDays(guessed(f) ? { ...f, trueFrom: null } : f, today(), '9999-12-31')}`,
    }));
  }

  async withClosures(): Promise<{ organizationId: string }[]> {
    return businessLearningOn() ? this._businessFactRepository.withClosures() : [];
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

  private assertNotOver(trueUntil: string | null, category = '') {
    if (trueUntil && trueUntil < today()) {
      throw new HttpException(`Its last day, ${inWords(trueUntil)}, has already passed. Please choose a later one${category === 'closed' ? '' : ', or leave it empty'}.`, 400);
    }
  }
}
