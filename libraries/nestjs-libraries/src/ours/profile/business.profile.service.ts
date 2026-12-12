// OURS: builds a business profile from a website. The build runs in the
// background: crawl → extract (AI or demo) → keep only sourced claims → save.
// The screen polls the profile to show progress. An owner without a website,
// or whose website we couldn't read, can start one from their own details.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursProfileStatus, Prisma } from '@prisma/client';
import {
  BusinessProfileRepository,
  StoredBusinessProfile,
} from '@gitroom/nestjs-libraries/ours/profile/business.profile.repository';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import {
  CrawlError,
  WebsiteCrawler,
} from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import {
  assertPublicUrl,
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
    private _planService: PlanService
  ) {}

  async getProfile(orgId: string) {
    const profile = await this._businessProfileRepository.getProfile(orgId);
    if (!profile) {
      return { profile: null };
    }
    if (
      isBuilding(profile.status) &&
      profile.buildStartedAt &&
      Date.now() - profile.buildStartedAt.getTime() > STALE_AFTER_MS
    ) {
      await this._businessProfileRepository.failBuild(
        orgId,
        'Reading your website took too long. Please try again.',
        profile.buildStartedAt
      );
      const failed = await this._businessProfileRepository.getProfile(orgId);
      return { profile: failed ? this.present(failed) : null };
    }
    return { profile: this.present(profile) };
  }

  async startBuild(orgId: string, rawUrl: string) {
    let url: URL;
    try {
      url = normaliseWebsiteUrl(rawUrl);
      await assertPublicUrl(url);
    } catch (e) {
      if (e instanceof UnsafeUrlError) {
        throw new HttpException(e.message, 400);
      }
      throw e;
    }

    const current = (await this.getProfile(orgId)).profile;
    if (current && isBuilding(current.status as OursProfileStatus)) {
      return { profile: current };
    }

    // Milestone 7: one website read from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'profileBuilds');
    let started;
    try {
      started = await this._businessProfileRepository.startBuild(orgId, url.toString());
    } catch (e) {
      await this._planService.giveBack(orgId, ticket);
      throw e;
    }
    // background: the request returns now, the screen polls for progress.
    // Owner edits are taken from the row as this read started, so details
    // saved a moment before it (in another tab) are kept too.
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
    return { profile: this.present(started) };
  }

  async runBuild(
    orgId: string,
    url: URL,
    previous: ProfileFields | null,
    extractor: ProfileExtractor = createProfileExtractor(),
    ticket?: UsageTicket,
    // when this read started: only this read may write its progress and result
    startedAt?: Date | null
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
      const crawl = await this._websiteCrawler.crawl(url, {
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

  // For a business without a website, or whose website we couldn't read: a
  // profile from the owner's name and one thing they do or sell, in their own
  // words. Nothing is fetched or written by AI, no allowance is used, and
  // details kept from an earlier read stay.
  async startFromOwner(orgId: string, businessName: string, service: string) {
    const name = businessName.trim();
    const offer = service.trim();
    if (!name || !offer) {
      throw new HttpException(
        'Add your business name and one thing you do or sell.',
        400
      );
    }
    // getProfile first, so a read that took too long counts as failed
    const current = (await this.getProfile(orgId)).profile;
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
    // the plan or trial must still be running, as for a website read
    await this._planService.assertActive(orgId);

    const fields = this.asFields(current?.fields);
    fields.businessName = this.ownerField(
      'businessName',
      fields.businessName.claims,
      [name]
    );
    fields.services = this.ownerField('services', fields.services.claims, [
      offer,
      ...fields.services.claims.map((c) => c.value),
    ]);
    const json = fields as unknown as Prisma.InputJsonValue;
    const saved = current
      ? await this._businessProfileRepository.readyFromOwner(
          orgId,
          current.updatedAt,
          json
        )
      : await this._businessProfileRepository.createFromOwner(orgId, json);
    if (!saved) {
      throw new HttpException(
        'Your profile changed a moment ago. Please check it and try again.',
        409
      );
    }
    return { profile: this.present(saved) };
  }

  async updateField(orgId: string, key: ProfileFieldKey, values: string[]) {
    const current = await this._businessProfileRepository.getProfile(orgId);
    if (!current || current.status !== OursProfileStatus.READY) {
      throw new HttpException('There is no finished profile to edit yet.', 400);
    }
    const fields = this.asFields(current.fields);
    fields[key] = this.ownerField(key, fields[key].claims, values);

    const saved = await this._businessProfileRepository.saveFields(
      orgId,
      fields as unknown as Prisma.InputJsonValue
    );
    return { profile: this.present(saved) };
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
    ).slice(0, def.multiple ? 50 : 1);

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

  private present(profile: StoredBusinessProfile) {
    return {
      websiteUrl: profile.websiteUrl,
      status: profile.status,
      progress: profile.progress,
      errorMessage: profile.errorMessage,
      fields: this.asFields(profile.fields),
      pages: profile.pages,
      demo: profile.extractor === 'demo',
      updatedAt: profile.updatedAt,
    };
  }
}
