// OURS: logs the cost of every AI generation call against the organisation
// that triggered it (FORK_RULES: engineering rules). Paid data calls (search
// data, D1) are logged in the same table, with no tokens and the provider's
// own charge, so one place holds what each organisation costs us.
import { Injectable, Logger } from '@nestjs/common';
import { AiUsageRepository } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.repository';
import { costUsd, dearestUsd, TokenUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';

export interface AiCallUsage extends TokenUsage {
  provider: string;
  model: string;
}

@Injectable()
export class AiUsageService {
  private _logger = new Logger(AiUsageService.name);

  constructor(private _aiUsageRepository: AiUsageRepository) {}

  // OURS (2026-12-14): guarded calls must persist before proceeding. Never
  // swallow an ambiguous write or insert a second charge on settlement.
  reserveCaptionCall(orgId: string, request: Parameters<AiUsageRepository['reserveCaptionCall']>[1]) {
    return this._aiUsageRepository.reserveCaptionCall(orgId, request);
  }

  settleCaptionCall(orgId: string, id: string, model: string, usage: TokenUsage) {
    const cost = costUsd(model, usage);
    if (cost == null || !Number.isFinite(cost) || cost <= 0) throw new Error('Unknown caption cost.');
    this._logger.log(
      `Guarded caption model=${model} in=${usage.inputTokens} out=${usage.outputTokens} cost=${cost} USD`
    );
    return this._aiUsageRepository.settleCaptionCall(orgId, id, model, usage, cost);
  }

  async logCall(orgId: string, feature: string, usage: AiCallUsage) {
    const cost = costUsd(usage.model, usage);
    this._logger.log(
      `AI call org=${orgId} feature=${feature} model=${usage.model} in=${usage.inputTokens} out=${usage.outputTokens}${usage.imageOutputTokens ? ` image=${usage.imageOutputTokens}` : ''} cost=${cost ?? 'unknown'} USD`
    );
    try {
      return await this._aiUsageRepository.logUsage(orgId, {
        ...usage,
        feature,
        costUsd: cost,
      });
    } catch (e) {
      // the generation already happened; keep the cost visible in the logs
      this._logger.error(
        `Could not store AI cost for org=${orgId}: ${(e as Error).message}`
      );
      return null;
    }
  }

  // What one feature or more has cost for an organisation since then.
  async spentUsd(orgId: string, features: string[], from: Date) {
    const unpriced = await this._aiUsageRepository.unpriced(orgId, features, from);
    return unpriced.reduce((sum, usage) => sum + dearestUsd(usage), await this._aiUsageRepository.spentUsd(orgId, features, from));
  }

  // A paid data call priced by the provider per request, not per token.
  async logDataCall(
    orgId: string,
    feature: string,
    call: { provider: string; endpoint: string; costUsd: number }
  ) {
    this._logger.log(
      `Data call org=${orgId} feature=${feature} provider=${call.provider} endpoint=${call.endpoint} cost=${call.costUsd} USD`
    );
    try {
      return await this._aiUsageRepository.logUsage(orgId, {
        feature,
        provider: call.provider,
        model: call.endpoint,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: call.costUsd,
      });
    } catch (e) {
      this._logger.error(`Could not store data call cost for org=${orgId}: ${(e as Error).message}`);
      return null;
    }
  }
}
