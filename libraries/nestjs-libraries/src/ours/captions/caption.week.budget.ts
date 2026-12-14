// OURS (2026-12-14): single-use writer + checker for an isolated, approved week.
// See ours/docs/caption-week-budget.md for the limits of this application guard.
import type Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { costUsd } from '../ai/ai.pricing';
import type { AiUsageService } from '../ai/ai.usage.service';
import { autumnSandboxMode } from '../plans/plans.config';
import type { StoredCaptionWeek } from './caption.repository';
import { nextWeekStart } from './caption.plan';

const models = { captions: 'claude-opus-5-5', 'caption-check': 'claude-sonnet-5-5' };
type Step = keyof typeof models;
type Week = Pick<StoredCaptionWeek, 'id' | 'startedAt' | 'weekStart' | 'timezone'>;
const maxOutput = 16_000;
const maxInput = 96_000;
// Reserve at $10/$25 per million, including 32k input slack above the
// serialised byte limit. This is an assumption, not a tokenizer guarantee.
const reserveMicros = maxInput * 10 + maxOutput * 25;
const ceilingMicros = 3_000_000; // deliberately tighter than the $10 approval
const disabled = 'This caption request is outside the approved budget.';
const logger = new Logger('CaptionWeekBudget');

export const captionBudgetOn = () => process.env.OURS_CAPTION_WEEK_BUDGET !== undefined;

export function assertCaptionScope(orgId: string, weekStart: string) {
  // A missing or blank API key must never select a different billed account
  // via a workstation profile or token. Debug logs may include request data.
  if (autumnSandboxMode() || !process.env.ANTHROPIC_API_KEY?.trim() ||
      process.env.ANTHROPIC_AUTH_TOKEN !== undefined || process.env.ANTHROPIC_PROFILE !== undefined ||
      process.env.ANTHROPIC_LOG !== undefined ||
      process.env.ANTHROPIC_BASE_URL !== undefined || process.env.ANTHROPIC_CUSTOM_HEADERS !== undefined ||
      typeof orgId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(orgId) ||
      process.env.OURS_CAPTION_WEEK_BUDGET !== `${orgId}@${weekStart}`) {
    throw new Error(disabled);
  }
}

function assertModel(step: Step, model: string) {
  if (model !== models[step]) throw new Error(disabled);
  const cost = costUsd(model, {
    inputTokens: maxInput, outputTokens: maxOutput, cacheReadTokens: 0, cacheWriteTokens: 0,
  });
  if (cost == null || !Number.isFinite(cost) || cost <= 0 || cost > reserveMicros / 1e6) {
    throw new Error(disabled);
  }
}

const noCacheWrites = (value: Anthropic.Beta.BetaCacheCreation | null) =>
  value == null || (value.ephemeral_1h_input_tokens === 0 && value.ephemeral_5m_input_tokens === 0);

// Avoid usagesFrom's permissive defaults on the guarded path. An unexpected
// stream leaves a durable unresolved row and cannot authorise another call.
function verifiedUsage(message: Anthropic.Beta.BetaMessage, model: string) {
  const u = message.usage;
  if (!u || message.model !== model || message.container != null ||
      message.content.some((b) => b.type === 'fallback' || b.type === 'server_tool_use')) {
    throw new Error(disabled);
  }
  const iterations = u.iterations ?? [];
  if (!Array.isArray(iterations) || iterations.length > 1) throw new Error(disabled);
  if (iterations.length === 1) {
    const [entry] = iterations;
    // A single message iteration may explicitly inherit the model from its parent.
    if (entry.type !== 'message' || (entry.model !== null && entry.model !== model) ||
        !noCacheWrites(entry.cache_creation) ||
        entry.input_tokens !== u.input_tokens || entry.output_tokens !== u.output_tokens ||
        entry.cache_read_input_tokens !== 0 || entry.cache_creation_input_tokens !== 0) {
      throw new Error(disabled);
    }
  }

  if ((u.speed != null && u.speed !== 'standard') ||
      (u.inference_geo != null && !['global', 'not_available'].includes(u.inference_geo)) ||
      !noCacheWrites(u.cache_creation) ||
      (u.service_tier != null && u.service_tier !== 'standard') ||
      u.fallback_credit != null || (u.server_tool_use && Object.values(u.server_tool_use).some((n) => n !== 0)) ||
      (u.cache_read_input_tokens ?? 0) !== 0 || (u.cache_creation_input_tokens ?? 0) !== 0 ||
      !Number.isSafeInteger(u.input_tokens) || u.input_tokens <= 0 || u.input_tokens > maxInput ||
      !Number.isSafeInteger(u.output_tokens) || u.output_tokens < 0 || u.output_tokens > maxOutput ||
      // A refusal can bill only the input. Record it, then stop before the next step.
      (u.output_tokens === 0 && message.stop_reason !== 'refusal')) {
    throw new Error(disabled);
  }
  return {
    inputTokens: u.input_tokens, outputTokens: u.output_tokens, cacheReadTokens: 0, cacheWriteTokens: 0,
  };
}

export class CaptionWeekBudget {
  private next: Step | null = 'captions';
  private priorRows?: number;

  constructor(
    private usage: AiUsageService,
    private orgId: string,
    private week: Week,
    writerModel: string,
    checkerModel: string
  ) {
    assertCaptionScope(orgId, week.weekStart);
    assertModel('captions', writerModel);
    assertModel('caption-check', checkerModel);
  }

  async stream(
    client: Pick<Anthropic, 'beta'>,
    step: Step,
    model: string,
    system: string,
    content: string,
    schema: Record<string, unknown>
  ) {
    assertCaptionScope(this.orgId, this.week.weekStart);
    assertModel(step, model);
    if (this.next !== step || this.week.weekStart !== nextWeekStart(this.week.timezone)) {
      throw new Error(disabled);
    }
    this.next = null;
    const body = {
      model,
      max_tokens: maxOutput,
      service_tier: 'standard_only',
      output_config: {
        effort: step === 'captions' ? 'medium' : 'low',
        format: { type: 'json_schema', schema },
      },
      system,
      messages: [{ role: 'user', content }],
    } satisfies Parameters<Anthropic['beta']['messages']['stream']>[0];
    if (Buffer.byteLength(JSON.stringify({ ...body, stream: true })) > 64_000) {
      throw new Error(disabled);
    }

    const { id, rows } = await this.usage.reserveCaptionCall(this.orgId, {
      week: this.week, feature: step, model, expectedRows: this.priorRows,
      maxPriorMicros: ceilingMicros - (step === 'captions' ? 2 : 1) * reserveMicros,
    });
    // A claim may have waited on a competing transaction across a week boundary.
    assertCaptionScope(this.orgId, this.week.weekStart);
    if (this.week.weekStart !== nextWeekStart(this.week.timezone)) throw new Error(disabled);
    const stream = client.beta.messages.stream(body, {
      maxRetries: 0, fetchOptions: { redirect: 'error' },
    });
    const message = await stream.finalMessage();
    let tokens: ReturnType<typeof verifiedUsage>;
    try {
      if (stream.receivedMessages.length !== 1) throw new Error(disabled);
      tokens = verifiedUsage(message, model);
    } catch {
      // Report counts only. The response may contain private or untrusted text.
      const count = (n: number | undefined) => n != null && Number.isSafeInteger(n) && n >= 0 ? n : 'unknown';
      logger.error(
        `Guarded ${step} requested=${model} modelMatch=${message?.model === model} ` +
        `in=${count(message?.usage?.input_tokens)} out=${count(message?.usage?.output_tokens)} cost=unknown`
      );
      throw new Error(disabled);
    }
    await this.usage.settleCaptionCall(this.orgId, id, model, tokens);
    if (message.stop_reason !== 'end_turn') throw new Error(disabled);
    if (step === 'captions') {
      this.priorRows = rows + 1;
      this.next = 'caption-check';
    }
    return message;
  }
}
