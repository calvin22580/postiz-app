// OURS: builds a business profile from a website. The build runs in the
// background: crawl → extract (AI or demo) → keep only sourced claims → save.
// The screen polls the profile to show progress. An owner without a website,
// or whose website we couldn't read, can start one from their own details.
// Writes from the profile screen carry the context it was showing, and are
// refused when the business or its profile changed since.
import { createHash } from 'crypto';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursProfileStatus, Prisma } from '@prisma/client';
import {
  BusinessProfileRepository,
  StoredBusinessProfile,
} from '@gitroom/nestjs-libraries/ours/profile/business.profile.repository';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessFactService } from '@gitroom/nestjs-libraries/ours/learning/business.fact.service';
import { PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import {
  CrawledPage,
  CrawlError,
  WebsiteCrawler,
} from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import {
  assertPublicSite,
  normaliseWebsiteUrl,
  UnsafeUrlError,
} from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import {
  emptyFields,
  PROFILE_FIELDS,
  ProfileClaim,
  ProfileField,
  ProfileFieldKey,
  ProfileFields,
} from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  groundExtraction,
  normaliseForMatch,
} from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';
import {
  ExtractionError,
  ProfileExtractor,
} from '@gitroom/nestjs-libraries/ours/profile/extractors/profile.extractor';
import {
  AnthropicProfileExtractor,
  ExtractionWithUsageError,
} from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { DemoProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/demo.profile.extractor';

export const PROFILE_FEATURE = 'business_profile';
const STALE_AFTER_MS = 10 * 60 * 1000;

export const createProfileExtractor = (): ProfileExtractor =>
  process.env.ANTHROPIC_API_KEY
    ? new AnthropicProfileExtractor()
    : new DemoProfileExtractor();

const isBuilding = (status: OursProfileStatus) =>
  status === OursProfileStatus.CRAWLING ||
  status === OursProfileStatus.EXTRACTING;

// the most values the owner can give a field that holds a list
const MAX_OWNER_VALUES = 50;

const CHANGED_A_MOMENT_AGO =
  'Your profile changed a moment ago, so nothing was saved. Please check it and try again.';

const storedPages = (raw: unknown): { url: string; title: string }[] =>
  Array.isArray(raw) ? (raw as { url: string; title: string }[]) : [];

const firstPageUrl = (raw: unknown): string | null => {
  const url = storedPages(raw).find(
    (p) => typeof p?.url === 'string' && p.url.trim().length > 0
  )?.url;
  return url || null;
};

// Any earlier saved details on a profile: even partial facts, an owner edit
// or crawled pages count, so a failed re-read never drops or mixes them.
const hasPriorDetails = (fields: ProfileFields, pages: unknown): boolean =>
  storedPages(pages).length > 0 ||
  Object.values(fields).some(
    (field) => field.claims.length > 0 || !!field.ownerEdited
  );

// Which business a screen is showing and which version of its profile (or
// that it has none yet), as one opaque value. Not a secret: it is only ever
// compared with the same value worked out again from the current row, so a
// write can't land on another business (switched in another tab) or on a
// newer version than the owner was looking at.
const contextOf = (orgId: string, profile: StoredBusinessProfile | null) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        orgId,
        profile && [
          profile.id,
          profile.status,
          profile.updatedAt.toISOString(),
          profile.buildStartedAt?.toISOString() ?? null,
          profile.websiteUrl,
          profile.errorMessage,
          profile.fields,
          profile.pages,
        ],
      ])
    )
    .digest('hex');

// The owner moved on from a website read (it took too long, they started
// another or entered their details themselves): it stops and saves nothing.
class BuildReplacedError extends Error {}

@Injectable()
export class BusinessProfileService {
  private _logger = new Logger(BusinessProfileService.name);

  constructor(
    private _businessProfileRepository: BusinessProfileRepository,
    private _aiUsageService: AiUsageService,
    private _websiteCrawler: WebsiteCrawler,
    private _planService: PlanService,
    private _businessFactService?: BusinessFactService
  ) {}

  async getProfile(orgId: string) {
    const profile = await this.settle(
      orgId,
      await this._businessProfileRepository.getProfile(orgId)
    );
    return { profile: profile ? this.present(profile) : null };
  }

  // The profile screen: the profile, which business it belongs to, and the
  // context its writes send back.
  async getProfileForScreen(orgId: string) {
    const profile = await this.settle(
      orgId,
      await this._businessProfileRepository.getProfile(orgId)
    );
    return {
      profile: profile ? this.present(profile) : null,
      context: contextOf(orgId, profile),
      organizationId: orgId,
    };
  }

  // A read stuck for too long (for example after a restart) counts as
  // failed, so the owner can try again.
  private async settle(orgId: string, profile: StoredBusinessProfile | null) {
    if (
      profile &&
      isBuilding(profile.status) &&
      profile.buildStartedAt &&
      Date.now() - profile.buildStartedAt.getTime() > STALE_AFTER_MS
    ) {
      const failed = await this._businessProfileRepository.failBuild(
        orgId,
        'Reading your website took too long. Please try again.',
        profile.buildStartedAt
      );
      if (failed?.count) await this._planService.releaseStale?.(orgId, 'profileBuilds', profile.buildStartedAt.toISOString());
      return this._businessProfileRepository.getProfile(orgId);
    }
    return profile;
  }

  // Before anything else a write does (a trial starting, an allowance used, a
  // read marked as failed): refused when the business or its profile isn't
  // the one the screen was showing. Screens from before this check send no
  // context, and are still served as before.
  private assertContext(
    orgId: string,
    profile: StoredBusinessProfile | null,
    context?: string
  ) {
    if (context !== undefined && context !== contextOf(orgId, profile)) {
      throw new HttpException(
        'Your business profile changed in another tab or window, or you switched to another business, so nothing was saved.',
        409
      );
    }
  }

  async startBuild(orgId: string, rawUrl: string, context?: string) {
    // Capture the exact stored version before any DNS I/O or plan claim.
    const initial = await this._businessProfileRepository.getProfile(orgId);
    this.assertContext(orgId, initial, context);

    let url: URL;
    try {
      url = normaliseWebsiteUrl(rawUrl);
      await assertPublicSite(url);
    } catch (e) {
      if (e instanceof UnsafeUrlError) {
        throw new HttpException(e.message, 400);
      }
      throw e;
    }

    // Re-check after DNS I/O so a slow request never settles a newer read,
    // claims an allowance, or overwrites a concurrent change.
    let current = await this._businessProfileRepository.getProfile(orgId);
    this.assertContext(orgId, current, context);
    if (
      context === undefined &&
      contextOf(orgId, current) !== contextOf(orgId, initial)
    ) {
      throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
    }

    if (current && isBuilding(current.status)) {
      const staleStartedAt = current.buildStartedAt;
      if (
        !staleStartedAt ||
        Date.now() - staleStartedAt.getTime() <= STALE_AFTER_MS
      ) {
        return this.answer(orgId, current);
      }
      const { count } = await this._businessProfileRepository.failBuild(
        orgId,
        'Reading your website took too long. Please try again.',
        staleStartedAt
      );
      if (!count) {
        throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
      }
      await this._planService.releaseStale?.(orgId, 'profileBuilds', staleStartedAt.toISOString());
      const failed = await this._businessProfileRepository.getProfile(orgId);
      if (
        !failed ||
        failed.status !== OursProfileStatus.FAILED ||
        failed.buildStartedAt?.getTime() !== staleStartedAt.getTime()
      ) {
        throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
      }
      current = failed;
    }

    // Milestone 7: one website read from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'profileBuilds');
    let started: StoredBusinessProfile | null;
    try {
      started = await this._businessProfileRepository.startBuild(
        orgId,
        url.toString(),
        current
          ? {
              status: current.status,
              updatedAt: current.updatedAt,
              buildStartedAt: current.buildStartedAt,
            }
          : null
      );
    } catch (e) {
      await this._planService.giveBack(orgId, ticket);
      throw e;
    }
    if (!started) {
      await this._planService.giveBack(orgId, ticket);
      throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
    }
    if (ticket.period === null) this._planService.trackAttempt(orgId, ticket, started.buildStartedAt.toISOString());
    // background: the request returns now, the screen polls for progress.
    // Owner edits are taken from the row as this read started.
    this.runBuild(
      orgId,
      url,
      this.asFields(started.fields),
      undefined,
      ticket,
      started.buildStartedAt
    ).catch((e) =>
      this._logger.error(`Profile build crashed for org=${orgId}: ${e?.message}`)
    );
    return this.answer(orgId, started);
  }

  // Business learning: a first profile from pages a deeper read of the same
  // website already has. It is part of that read, so it takes nothing more
  // from the allowance. A profile that is there already stays as it is.
  async buildFromPages(orgId: string, url: URL, pages: CrawledPage[]) {
    const current = await this._businessProfileRepository.getProfile(orgId);
    if (
      current &&
      (current.status !== OursProfileStatus.FAILED || hasPriorDetails(this.asFields(current.fields), current.pages))
    ) {
      return;
    }
    const started = await this._businessProfileRepository.startBuild(orgId, url.toString(), current);
    if (!started) return;
    await this.runBuild(orgId, url, null, undefined, undefined, started.buildStartedAt, pages);
  }

  // The account was erased while that was on its way.
  async forgetBuild(orgId: string, since: Date) {
    await this._businessProfileRepository.removeBuild(orgId, since);
  }

  async runBuild(
    orgId: string,
    url: URL,
    previous: ProfileFields | null,
    extractor?: ProfileExtractor,
    ticket?: UsageTicket,
    // when this read started: only this read may write its progress and result
    startedAt?: Date | null,
    // pages already read (business learning), instead of reading them now
    pages?: CrawledPage[]
  ) {
    const progress = async (
      status: OursProfileStatus,
      p: Prisma.InputJsonValue
    ) => {
      const { count } = await this._businessProfileRepository.updateProgress(
        orgId,
        status,
        p,
        startedAt
      );
      if (!count) {
        throw new BuildReplacedError();
      }
    };
    try {
      extractor ??= createProfileExtractor();
      const crawl = pages
        ? { pages }
        : await this._websiteCrawler.crawl(url, {
            onProgress: (p) => progress(OursProfileStatus.CRAWLING, { ...p }),
          });

      // checked before any AI is used
      await progress(OursProfileStatus.EXTRACTING, {
        stage: 'writing',
        done: crawl.pages.length,
        total: crawl.pages.length,
      });

      let output;
      try {
        output = await extractor.extract(crawl.pages);
      } catch (e) {
        if (e instanceof ExtractionWithUsageError) {
          await this.logUsages(orgId, e.usages);
        }
        throw e;
      }
      await this.logUsages(orgId, output.usages);

      const grounded = groundExtraction(output.raw, crawl.pages);
      this._logger.log(
        `Profile for org=${orgId}: kept ${grounded.kept} claims, dropped ${grounded.dropped} without a valid source`
      );

      // owner edits survive a rebuild
      const fields = grounded.fields;
      for (const def of PROFILE_FIELDS) {
        if (previous?.[def.key]?.ownerEdited) {
          fields[def.key] = previous[def.key];
        }
      }

      const { count } = await this._businessProfileRepository.finishBuild(
        orgId,
        {
          fields: fields as unknown as Prisma.InputJsonValue,
          pages: crawl.pages.map((p) => ({ url: p.url, title: p.title })),
          extractor: extractor.name,
        },
        startedAt
      );
      if (!count) {
        throw new BuildReplacedError();
      }
      if (ticket?.period === null) await this._planService.confirm(orgId, ticket);
    } catch (e) {
      // a profile that wasn't built doesn't count towards the plan
      await this._planService.giveBack(orgId, ticket);
      if (e instanceof BuildReplacedError) {
        this._logger.log(
          `Profile build for org=${orgId} was replaced before it finished; nothing saved`
        );
        return;
      }
      const known =
        e instanceof CrawlError ||
        e instanceof UnsafeUrlError ||
        e instanceof ExtractionError;
      if (!known) {
        this._logger.error(`Profile build failed for org=${orgId}: ${(e as Error)?.stack}`);
      }
      await this._businessProfileRepository.failBuild(
        orgId,
        known
          ? (e as Error).message
          : 'Something went wrong while reading your website. Please try again.',
        startedAt
      );
    }
  }

  // For a business without a website, or whose first website read failed with
  // nothing saved yet: a clean profile from the owner's name and one thing
  // they do or sell, in their own words. Nothing is fetched or written by AI
  // and no allowance is used. When earlier details are already saved, manual
  // replacement is refused so prior facts are never mixed or lost: the owner
  // recovers them unchanged with keepSaved and edits on the profile instead.
  async startFromOwner(
    orgId: string,
    businessName: string,
    service: string,
    context: string
  ) {
    const name = businessName.trim();
    const offer = service.trim();
    if (!name || !offer) {
      throw new HttpException(
        'Add your business name and one thing you do or sell.',
        400
      );
    }
    // the screen read the profile first, so a read that took too long already
    // counts as failed
    const current = await this._businessProfileRepository.getProfile(orgId);
    this.assertContext(orgId, current, context);
    if (current && isBuilding(current.status)) {
      throw new HttpException(
        'We’re still reading your website. Please wait for it to finish.',
        409
      );
    }
    if (current && current.status !== OursProfileStatus.FAILED) {
      throw new HttpException(
        'You already have a business profile. Change its details on the profile itself.',
        409
      );
    }
    if (
      current &&
      hasPriorDetails(this.asFields(current.fields), current.pages)
    ) {
      throw new HttpException(
        'You already have saved details on your business profile. Choose “Keep my saved details” to go back to them, then edit anything you want to change there.',
        409
      );
    }

    const fields = emptyFields();
    fields.businessName = this.ownerField('businessName', [], [name]);
    fields.services = this.ownerField('services', [], [offer]);

    // the plan or trial must still be running, as for a website read
    await this._planService.assertActive(orgId);

    const json = fields as unknown as Prisma.InputJsonValue;
    const saved = current
      ? await this._businessProfileRepository.readyFromOwner(
          orgId,
          current.updatedAt,
          json
        )
      : await this._businessProfileRepository.createFromOwner(orgId, json);
    if (!saved) {
      throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
    }
    await this._businessFactService?.typedInProfile(orgId, [offer]);
    return this.answer(orgId, saved);
  }

  // After reading the website again failed when any earlier details exist
  // (even partial): back to the profile as it was, unchanged, restoring the
  // earlier source website (or '' for a manual profile) so the failed address
  // is never shown as a source or next target. Nothing is fetched, no
  // allowance is used and no trial is started.
  async keepSaved(orgId: string, context: string) {
    const current = await this._businessProfileRepository.getProfile(orgId);
    this.assertContext(orgId, current, context);
    if (!current || current.status !== OursProfileStatus.FAILED) {
      throw new HttpException('There is no earlier profile to go back to.', 409);
    }
    if (!hasPriorDetails(this.asFields(current.fields), current.pages)) {
      throw new HttpException(
        'There are no saved details to go back to yet. Enter your details below instead.',
        400
      );
    }
    const restoredWebsiteUrl = firstPageUrl(current.pages) ?? '';
    const saved = await this._businessProfileRepository.restoreSaved(
      orgId,
      current.updatedAt,
      restoredWebsiteUrl
    );
    if (!saved) {
      throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
    }
    return this.answer(orgId, saved);
  }

  async updateField(
    orgId: string,
    key: ProfileFieldKey,
    values: string[],
    context?: string
  ) {
    const current = await this._businessProfileRepository.getProfile(orgId);
    this.assertContext(orgId, current, context);
    if (!current || current.status !== OursProfileStatus.READY) {
      throw new HttpException('There is no finished profile to edit yet.', 400);
    }
    const fields = this.asFields(current.fields);
    const before = fields[key].claims;
    fields[key] = this.ownerField(key, before, values);

    // only onto the version just read: anything saved in between stays
    const saved = await this._businessProfileRepository.saveFields(
      orgId,
      current.updatedAt,
      fields as unknown as Prisma.InputJsonValue
    );
    if (!saved) {
      throw new HttpException(CHANGED_A_MOMENT_AGO, 409);
    }
    const insteadOf = await this._businessFactService?.typedInProfile(
      orgId,
      fields[key].claims.map((c) => c.value),
      before.map((c) => c.value)
    );
    return { ...this.answer(orgId, saved), insteadOf: insteadOf || [] };
  }

  // The owner's values for a field: a value that was already there keeps its
  // website source, a new one is marked as theirs.
  private ownerField(
    key: ProfileFieldKey,
    existing: ProfileClaim[],
    values: string[]
  ): ProfileField {
    const def = PROFILE_FIELDS.find((f) => f.key === key)!;
    const cleaned = Array.from(
      new Map(
        values
          .map((v) => v.trim())
          .filter(Boolean)
          .map((v) => [normaliseForMatch(v), v] as const)
      ).values()
    ).slice(0, def.multiple ? MAX_OWNER_VALUES : 1);

    const claims: ProfileClaim[] = cleaned.map(
      (value) =>
        existing.find(
          (c) => normaliseForMatch(c.value) === normaliseForMatch(value)
        ) || { value, origin: 'owner', sources: [] }
    );
    return { claims, ownerEdited: true };
  }

  private async logUsages(
    orgId: string,
    usages: Parameters<AiUsageService['logCall']>[2][]
  ) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, PROFILE_FEATURE, usage);
    }
  }

  private asFields(raw: unknown): ProfileFields {
    const fields = emptyFields();
    const stored = (raw || {}) as Partial<ProfileFields>;
    for (const def of PROFILE_FIELDS) {
      if (stored[def.key]?.claims) {
        fields[def.key] = stored[def.key]!;
      }
    }
    return fields;
  }

  // A write's answer: the saved profile, which business it belongs to, and
  // the context to send next time.
  private answer(orgId: string, profile: StoredBusinessProfile) {
    return {
      profile: this.present(profile),
      context: contextOf(orgId, profile),
      organizationId: orgId,
    };
  }

  private present(profile: StoredBusinessProfile) {
    return {
      websiteUrl: profile.websiteUrl,
      status: profile.status,
      progress: profile.progress,
      errorMessage: profile.errorMessage,
      fields: this.asFields(profile.fields),
      pages: storedPages(profile.pages),
      demo: profile.extractor === 'demo',
      updatedAt: profile.updatedAt,
    };
  }
}
