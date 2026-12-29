// OURS: business learning. Reads the whole of a new owner's website, with
// their say-so, and learns two things from it before we write for them: facts
// about the business (business.fact.service.ts), which wait for the owner's
// yes, and how they sound, which goes in brand memory. Off unless
// OURS_BUSINESS_LEARNING is "true". The read runs in the background and the
// screen polls for progress, as for the business profile. It also fills in
// the profile when there isn't one yet, so a new owner gives us their
// website once.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursReadingStatus, Prisma } from '@prisma/client';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { factsFromProfile } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { firecrawlSource } from '@gitroom/nestjs-libraries/ours/crawler/firecrawl.page.source';
import { assertPublicSite, normaliseWebsiteUrl, UnsafeUrlError } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { CrawlError, SitePage, WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { BusinessFactService, businessLearningOn } from '@gitroom/nestjs-libraries/ours/learning/business.fact.service';
import { MAX_SAMPLE_LENGTH } from '@gitroom/nestjs-libraries/ours/learning/dtos/business.learning.dto';
import { eachOnce, enough, FoundFact, groundFacts, lookedOver, MAX_FACT_LENGTH, profileLine, SettledFact } from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { BusinessReadingRepository, StoredReading } from '@gitroom/nestjs-libraries/ours/learning/business.reading.repository';
import { groundLessons, MAX_SAMPLES, voiceSamples } from '@gitroom/nestjs-libraries/ours/learning/business.voice';
import { AnthropicBusinessLearner, learningFactsModel } from '@gitroom/nestjs-libraries/ours/learning/learners/anthropic.business.learner';
import { BusinessLearner, LearnerError } from '@gitroom/nestjs-libraries/ours/learning/learners/business.learner';
import { DemoBusinessLearner } from '@gitroom/nestjs-libraries/ours/learning/learners/demo.business.learner';
import { BrandMemoryService, brandMemoryOn } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BusinessProfileService, PROFILE_FEATURE } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { profileModel } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';

export const LEARNING_FACTS_FEATURE = 'learning-facts';
export const LEARNING_VOICE_FEATURE = 'learning-voice';
export const LEARNING_PAGES_FEATURE = 'learning-pages';
const STALE_AFTER_MS = 10 * 60 * 1000;
const TOO_LONG = 'Reading your website took too long. Please try again.';
// the profile is about the business as a whole, so its main pages are enough
const PROFILE_PAGES = 11;
// Whether an owner whose plan has no website reads gets one, once.
const firstReadOn = () => process.env.OURS_LEARNING_FIRST_READ === 'true';
// It costs us about a dollar. Tries that fail part-way stop here, so they
// can't go on for ever.
const FIRST_READ_MAX_USD = 2;
const NO_TOKENS = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
// What listing the facts of one website may cost. No more pages are given to
// the AI after that, and the owner gets the facts found so far.
const FACTS_MAX_USD = 1.5;
// What a website can say something new about. The rest of the profile has its
// own place to be put right.
const CAN_CHANGE = ['whatTheyDo', 'services', 'serviceArea', 'highlights'];

export const createBusinessLearner = (): BusinessLearner =>
  process.env.ANTHROPIC_API_KEY ? new AnthropicBusinessLearner() : new DemoBusinessLearner();

const isRunning = (r: Pick<StoredReading, 'status'>) =>
  r.status === OursReadingStatus.READING || r.status === OursReadingStatus.LEARNING;

type Allowance = Awaited<ReturnType<PlanService['allowance']>>;

// The read took too long, or its row is gone: it stops and saves nothing.
class ReadingReplacedError extends Error {}

@Injectable()
export class BusinessLearningService {
  private _logger = new Logger(BusinessLearningService.name);

  constructor(
    private _businessReadingRepository: BusinessReadingRepository,
    private _businessFactService: BusinessFactService,
    private _businessProfileService: BusinessProfileService,
    private _brandMemoryService: BrandMemoryService,
    private _websiteCrawler: WebsiteCrawler,
    private _aiUsageService: AiUsageService,
    private _planService: PlanService
  ) {}

  private assertOn() {
    if (!businessLearningOn()) {
      throw new HttpException('Not found', 404);
    }
  }

  async overview(orgId: string) {
    if (!businessLearningOn()) {
      return { on: false as const };
    }
    // one that is given up on here gives its allowance back first
    const reading = await this.settle(orgId);
    const [facts, samples, { profile }, allowance] = await Promise.all([
      this._businessFactService.overview(orgId),
      this._businessReadingRepository.samples(orgId),
      this._businessProfileService.getProfile(orgId),
      this._planService.allowance(orgId, 'profileBuilds'),
    ]);
    const first = await this.firstRead(orgId, allowance, reading);
    const inProfile = profile ? factsFromProfile(profile.fields) : [];
    const inPosts = await this._businessFactService.forPosts(orgId, inProfile);
    return {
      on: true as const,
      reading: reading && {
        websiteUrl: reading.websiteUrl,
        status: reading.status,
        progress: reading.progress,
        errorMessage: reading.errorMessage,
        pages: (reading.pages || []) as unknown as Pick<SitePage, 'url' | 'title' | 'kind' | 'publishedOn'>[],
        demo: reading.learner === 'demo',
        finishedAt: reading.finishedAt,
      },
      facts,
      // what their profile says and posts leave out, over an answer given here
      leftOut: inProfile.filter((f) => !inPosts.includes(f)).map((f) => f.value),
      samples,
      maxSamples: MAX_SAMPLES,
      maxFactLength: MAX_FACT_LENGTH,
      maxSampleLength: MAX_SAMPLE_LENGTH,
      // the address to offer first
      websiteUrl: reading?.websiteUrl || profile?.websiteUrl || '',
      // whether how they sound is learned too
      voice: brandMemoryOn(),
      allowance: first || allowance,
    };
  }

  // The one read of an owner whose plan has none, as an allowance; null when
  // the plan's own counts. Used once a read has finished, however long ago.
  private async firstRead(orgId: string, allowance: Allowance, reading: StoredReading | null) {
    if (allowance.limit || !firstReadOn()) return null;
    // the profile is read from the same pages
    const features = [LEARNING_FACTS_FEATURE, LEARNING_VOICE_FEATURE, LEARNING_PAGES_FEATURE, PROFILE_FEATURE];
    const used = !!reading?.finishedAt || (await this._aiUsageService.spentUsd(orgId, features, new Date(0))) >= FIRST_READ_MAX_USD;
    return { used: Number(used), limit: 1, resetsOn: null as string | null };
  }

  // A read that hasn't moved for too long (for example after a restart)
  // counts as failed, so the owner can try again. Every page moves it.
  private async settle(orgId: string) {
    const reading = await this._businessReadingRepository.get(orgId);
    if (!reading || !isRunning(reading) || Date.now() - reading.updatedAt.getTime() <= STALE_AFTER_MS) {
      return reading;
    }
    const { count } = await this._businessReadingRepository.fail(orgId, reading.startedAt, TOO_LONG, reading.updatedAt);
    if (count) {
      const released = await this._planService.releaseStale?.(orgId, 'profileBuilds', reading.startedAt.toISOString());
      if (!released && reading.allowance) {
        await this._planService.giveBack(orgId, { metric: 'profileBuilds', period: reading.allowance });
      }
    }
    return this._businessReadingRepository.get(orgId);
  }

  async start(orgId: string, userId: string, rawUrl: string) {
    this.assertOn();
    let url: URL;
    try {
      url = normaliseWebsiteUrl(rawUrl);
      // some sites name a page after the "#": /#/joes-cafe
      url.hash = rawUrl.match(/#!?\/.*/)?.[0].trim() || '';
      await assertPublicSite(url);
    } catch (e) {
      if (e instanceof UnsafeUrlError) {
        throw new HttpException(e.message, 400);
      }
      throw e;
    }
    const current = await this.settle(orgId);
    if (current && isRunning(current)) {
      return this.overview(orgId);
    }
    // one website read from the plan's monthly allowance, or their first one,
    // which the plan doesn't count
    const first = await this.firstRead(orgId, await this._planService.allowance(orgId, 'profileBuilds'), current);
    if (first?.used) {
      throw new HttpException('You’ve used the website read that comes with your plan. You can still tell us about your business yourself.', 403);
    }
    if (first) {
      // without a price the limit for tries that fail would never be reached
      if (process.env.ANTHROPIC_API_KEY && [learningFactsModel(), profileModel()].some((model) => costUsd(model, NO_TOKENS) === null)) {
        this._logger.error('Business learning is set to a model without a price (ai.pricing.ts)');
        throw new HttpException('We can’t read websites just now. You can still tell us about your business yourself.', 503);
      }
      await this._planService.assertActive(orgId);
    }
    const ticket = first ? null : await this._planService.claim(orgId, 'profileBuilds');
    let started: StoredReading | null = null;
    try {
      started = await this._businessReadingRepository.start(orgId, url.toString(), userId, ticket?.period ?? null);
    } finally {
      if (!started) await this._planService.giveBack(orgId, ticket);
    }
    if (started) {
      if (ticket?.period === null) this._planService.trackAttempt(orgId, ticket, started.startedAt.toISOString());
      // background: the request returns now, the screen polls for progress
      this.run(orgId, url, started.startedAt, ticket).catch((e) =>
        this._logger.error(`Learning crashed for org=${orgId}: ${e?.message}`)
      );
    }
    return this.overview(orgId);
  }

  async run(orgId: string, url: URL, startedAt: Date, ticket?: UsageTicket | null, learner: BusinessLearner = createBusinessLearner()) {
    const progress = async (status: OursReadingStatus, p: Prisma.InputJsonValue) => {
      const { count } = await this._businessReadingRepository.progress(orgId, startedAt, status, p);
      if (!count) throw new ReadingReplacedError();
    };
    try {
      const pages = await this.readSite(orgId, url, (p) => progress(OursReadingStatus.READING, { ...p }));
      const learning = () => progress(OursReadingStatus.LEARNING, { stage: 'learning', done: pages.length, total: pages.length });
      await learning();

      // The facts are what the owner came for. The profile can be filled in
      // on its own screen, and posts can be written without a voice, so
      // those two failing doesn't undo the rest.
      const [facts, voice] = await Promise.all([
        this.learnFacts(orgId, pages, learner, learning),
        this.learnVoice(orgId, pages, learner).catch((e) => {
          this._logger.error(`Could not learn the voice for org=${orgId}: ${(e as Error)?.message}`);
          return null;
        }),
        this._businessProfileService
          .buildFromPages(orgId, url, pages.filter((p) => p.kind === 'page').slice(0, PROFILE_PAGES))
          .catch((e) => this._logger.error(`Could not fill in the profile for org=${orgId}: ${(e as Error)?.message}`)),
      ]);

      const { facts: found, dropped } = groundFacts([...(voice?.facts || []), ...facts], pages);
      const { unanswered, settled } = await this._businessFactService.unanswered(orgId, found);
      // it moved, so a slow second look doesn't count as stuck
      await learning();
      const toCheck = await this.lookOver(orgId, unanswered, [...settled, ...(await this.inProfile(orgId))], learner);

      // still ours to save?
      await progress(OursReadingStatus.LEARNING, { stage: 'saving', done: pages.length, total: pages.length });
      await this._businessFactService.suggest(orgId, toCheck);
      const lessons = voice ? await this._brandMemoryService.startWith(orgId, voice.lessons) : 0;
      const { count } = await this._businessReadingRepository.finish(orgId, startedAt, {
        pages: pages.map((p) => ({
          url: p.url,
          title: p.title,
          kind: p.kind,
          ...(p.publishedOn ? { publishedOn: p.publishedOn } : {}),
        })),
        learner: learner.name,
      });
      if (!count) throw new ReadingReplacedError();
      if (ticket?.period === null) await this._planService.confirm(orgId, ticket);
      this._logger.log(
        `Learned about org=${orgId} from ${pages.length} pages: ${toCheck.length} facts to check (${dropped.length} dropped, ${found.length - unanswered.length} already answered, ${unanswered.length - toCheck.length} left out on a second look), ${lessons} starting lessons`
      );
    } catch (e) {
      if (e instanceof ReadingReplacedError) {
        // whoever ended it gave the allowance back (settle)
        this._logger.log(`Learning for org=${orgId} was replaced before it finished`);
        await this.forgetErased(orgId, startedAt);
        return;
      }
      const known = e instanceof CrawlError || e instanceof UnsafeUrlError || e instanceof LearnerError;
      if (!known) this._logger.error(`Learning failed for org=${orgId}: ${(e as Error)?.stack}`);
      const { count } = await this._businessReadingRepository.fail(
        orgId,
        startedAt,
        known ? (e as Error).message : 'Something went wrong while reading your website. Please try again.'
      );
      // a read that taught us nothing doesn't count towards the plan
      if (count) await this._planService.giveBack(orgId, ticket);
      else await this.forgetErased(orgId, startedAt);
    }
  }

  // A read that is gone altogether: the account was erased, and with it goes
  // what we may have saved since.
  private async forgetErased(orgId: string, startedAt: Date) {
    if (await this._businessReadingRepository.get(orgId)) return;
    await this._businessFactService.suggest(orgId, []);
    await this._brandMemoryService.startWith(orgId, []);
    await this._businessProfileService.forgetBuild(orgId, startedAt);
  }

  private async readSite(orgId: string, url: URL, onProgress: Parameters<WebsiteCrawler['crawlSite']>[1]['onProgress']) {
    const firecrawl = firecrawlSource();
    try {
      const { pages } = await this._websiteCrawler.crawlSite(url, { ...firecrawl, onProgress });
      return pages;
    } finally {
      const cost = firecrawl?.source.costUsd();
      if (cost) {
        await this._aiUsageService.logDataCall(orgId, LEARNING_PAGES_FEATURE, {
          provider: 'firecrawl',
          endpoint: 'scrape',
          costUsd: cost,
        });
      }
    }
  }

  // Many calls, for minutes on a big website. Each is logged as it ends, so
  // that a restart half-way doesn't hide what was spent, and shows that the
  // read still moves. Once it was given up on, or has cost enough, no more are
  // made.
  private async learnFacts(orgId: string, pages: SitePage[], learner: BusinessLearner, moved: () => Promise<void>) {
    let spent = 0;
    const { facts } = await learner.readFacts(pages, async (usages) => {
      await this.logCalls(orgId, LEARNING_FACTS_FEATURE, usages);
      await moved();
      spent += usages.reduce((sum, u) => sum + (costUsd(u.model, u) || 0), 0);
      return spent < FACTS_MAX_USD;
    });
    if (spent >= FACTS_MAX_USD) this._logger.warn(`Listing the facts for org=${orgId} stopped at ${spent.toFixed(2)} USD`);
    return facts;
  }

  // What their profile says with a number in it: a new price on the website may
  // go against that too.
  private async inProfile(orgId: string) {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile) return [];
    return factsFromProfile(profile.fields)
      .filter((f) => CAN_CHANGE.includes(f.field) && /\d/.test(f.value))
      .map((f) => profileLine(f.value));
  }

  // The owner checks every fact anyway, so this failing doesn't end the read.
  private async lookOver(orgId: string, facts: FoundFact[], settled: SettledFact[], learner: BusinessLearner) {
    try {
      const { found } = await this.counted(orgId, LEARNING_FACTS_FEATURE, () => learner.lookOver(facts, settled));
      return enough(lookedOver(facts, found, settled));
    } catch (e) {
      this._logger.error(`Could not look over the facts for org=${orgId}: ${(e as Error)?.message}`);
      return enough(lookedOver(eachOnce(facts), {}, settled));
    }
  }

  // Nothing while brand memory is off: there is nowhere to keep it, and
  // nothing would use it.
  private async learnVoice(orgId: string, pages: SitePage[], learner: BusinessLearner) {
    if (!brandMemoryOn()) return null;
    const [pasted, settled] = await Promise.all([
      this._businessReadingRepository.samples(orgId),
      this._brandMemoryService.settled(orgId),
    ]);
    const samples = voiceSamples(pages, pasted.map((s) => s.text));
    const output = await this.counted(orgId, LEARNING_VOICE_FEATURE, () => learner.readVoice({ samples, settled }));
    const { lessons, dropped } = groundLessons(output.lessons, samples);
    if (dropped.length) this._logger.log(`Starting lessons dropped for org=${orgId}: ${dropped.join('; ')}`);
    return { lessons, facts: output.facts };
  }

  // Every call is paid for, also when what came back couldn't be used.
  private async counted<T extends { usages: LearnerError['usages'] }>(orgId: string, feature: string, call: () => Promise<T>) {
    try {
      const output = await call();
      await this.logCalls(orgId, feature, output.usages);
      return output;
    } catch (e) {
      if (e instanceof LearnerError) await this.logCalls(orgId, feature, e.usages);
      throw e;
    }
  }

  private async logCalls(orgId: string, feature: string, usages: LearnerError['usages']) {
    for (const usage of usages) await this._aiUsageService.logCall(orgId, feature, usage);
  }

  // ---- posts the owner pasted in ----

  async addSample(orgId: string, text: string) {
    this.assertOn();
    const samples = await this._businessReadingRepository.samples(orgId);
    if (samples.length >= MAX_SAMPLES) {
      throw new HttpException(`You’ve added ${MAX_SAMPLES} posts, which is plenty. Take one away to add another.`, 400);
    }
    return this._businessReadingRepository.addSample(orgId, text.trim());
  }

  async deleteSample(orgId: string, id: string) {
    this.assertOn();
    await this._businessReadingRepository.deleteSample(orgId, id);
  }
}
