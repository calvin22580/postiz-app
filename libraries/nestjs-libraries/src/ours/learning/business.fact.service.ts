// OURS: business learning. The facts bank: what the owner has said yes to,
// changed or turned down. Posts only ever use facts the owner confirmed, and
// only while they are still true.
import { createHash } from 'crypto';
import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { BusinessFactRepository, OwnerFact } from '@gitroom/nestjs-libraries/ours/learning/business.fact.repository';
import {
  FactCategory,
  FactStatus,
  FoundFact,
  needsOwnYes,
  similarFacts,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import {
  CaptionFact,
  captionTimezone,
  LEARNED_FIELD,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { normaliseForMatch } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';
import { PROFILE_FIELDS, ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';

dayjs.extend(utc);
dayjs.extend(timezone);

export const businessLearningOn = () => process.env.OURS_BUSINESS_LEARNING === 'true';

type StoredFact = Awaited<ReturnType<BusinessFactRepository['list']>>[number];

const today = () => dayjs().tz(captionTimezone()).format('YYYY-MM-DD');
const over = (f: Pick<StoredFact, 'trueUntil'>, day: string) => !!f.trueUntil && f.trueUntil < day;

// A profile value as a fact with an id of its own: it changes when the words
// do, so an id always means the same words there too.
export const profileFactId = (field: string, value: string) =>
  `profile:${field}:${createHash('sha256').update(normaliseForMatch(value)).digest('hex').slice(0, 16)}`;

@Injectable()
export class BusinessFactService {
  constructor(private _businessFactRepository: BusinessFactRepository) {}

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
  // already answered, or read from the same words, isn't asked again.
  async suggest(orgId: string, found: FoundFact[]) {
    const answered = await this._businessFactRepository.list(orgId, ['confirmed', 'turned-down', 'replaced']);
    const fresh = found.filter(
      (f) =>
        !answered.some(
          (a) =>
            similarFacts(a, f) ||
            (a.category === f.category && !!a.quote && normaliseForMatch(a.quote) === normaliseForMatch(f.quote))
        )
    );
    await this._businessFactRepository.suggest(orgId, fresh);
    return fresh.length;
  }

  async confirm(orgId: string, ids: string[]) {
    const facts = await this._businessFactRepository.byIds(orgId, ids);
    if (facts.length !== new Set(ids).size) throw new HttpException('Some of these are no longer here. Please check them again.', 404);
    if (facts.length > 1 && facts.some(needsOwnYes)) {
      throw new HttpException('Prices, offers, dates and credentials each need their own yes.', 400);
    }
    await this._businessFactRepository.confirm(orgId, ids);
  }

  async change(orgId: string, id: string, text: string) {
    const [current] = await this._businessFactRepository.byIds(orgId, [id]);
    if (!current || current.status === 'replaced') throw new HttpException('That is no longer here.', 404);
    const value = this.clean(text);
    if (normaliseForMatch(value) === normaliseForMatch(current.value)) {
      await this._businessFactRepository.confirm(orgId, [id]);
      return;
    }
    await this._businessFactRepository.saveOwnerFact(
      orgId,
      { category: current.category, value, sourceKind: 'owner', trueUntil: current.trueUntil },
      id
    );
  }

  async turnDown(orgId: string, id: string) {
    const { count } = await this._businessFactRepository.turnDown(orgId, id);
    if (!count) throw new HttpException('That is no longer here.', 404);
  }

  // The owner's own words (or an answer they gave us elsewhere): in use at once.
  add(orgId: string, fact: Omit<OwnerFact, 'category'> & { category: FactCategory }) {
    return this._businessFactRepository.saveOwnerFact(orgId, { ...fact, value: this.clean(fact.value) });
  }

  // Confirmed facts for the caption and blog writers, still true on that day.
  // Nothing while learning is off.
  async forWriters(orgId: string, day = today()): Promise<CaptionFact[]> {
    if (!businessLearningOn()) return [];
    const facts = await this._businessFactRepository.list(orgId, ['confirmed']);
    return facts
      .filter((f) => !over(f, day))
      .map((f, i) => ({ id: `${LEARNED_FIELD}.${i}`, field: LEARNED_FIELD, value: f.value }));
  }

  // The same facts with ids that last, together with the profile's own, for
  // work that is planned now and written later.
  async bank(orgId: string, profile: ProfileFields | null, day = today()) {
    const facts = businessLearningOn() ? await this._businessFactRepository.list(orgId, ['confirmed']) : [];
    return [
      ...PROFILE_FIELDS.flatMap((f) =>
        (profile?.[f.key]?.claims || []).map((c) => ({
          id: profileFactId(f.key, c.value),
          category: f.key as string,
          value: c.value,
          trueUntil: null as string | null,
        }))
      ),
      ...facts.filter((f) => !over(f, day)).map(({ id, category, value, trueUntil }) => ({ id, category, value, trueUntil })),
    ];
  }

  // Whether facts used earlier still stand. One that isn't in the answer, or
  // is no longer confirmed, must not be used.
  async states(orgId: string, ids: string[], profile: ProfileFields | null) {
    const inProfile = new Set(
      PROFILE_FIELDS.flatMap((f) => (profile?.[f.key]?.claims || []).map((c) => profileFactId(f.key, c.value)))
    );
    const learned = await this._businessFactRepository.byIds(orgId, ids.filter((id) => !id.startsWith('profile:')));
    return [
      ...ids
        .filter((id) => id.startsWith('profile:'))
        .map((id) => ({ id, status: (inProfile.has(id) ? 'confirmed' : 'replaced') as FactStatus, trueUntil: null as string | null })),
      ...learned.map((f) => ({ id: f.id, status: f.status as FactStatus, trueUntil: f.trueUntil })),
    ];
  }

  private clean(text: string) {
    return text.replace(/\s+/g, ' ').trim();
  }
}
