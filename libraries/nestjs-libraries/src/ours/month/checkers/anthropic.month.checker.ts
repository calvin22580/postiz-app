// OURS: the Checker of a hands-off month reads it against the business's facts,
// whoever wrote it, and says what it doubts. Every model call our own steps
// make goes through askMonthModel() here too, so one limit covers what a month
// costs, the check included.
import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { supportsFallback } from '@gitroom/nestjs-libraries/ours/captions/checkers/anthropic.caption.checker';
import { costUsd, TokenUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { usagesFrom } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { Month, PICTURE_KEY, pieceKey, VIDEO_KEY } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthOutside, MonthProblem } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { MonthMakerError, MonthMakerInput, NOT_WRITTEN } from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';
import { businessBlock, channelsBlock, CHECK_PROMPT, monthBlock } from '@gitroom/nestjs-libraries/ours/month/makers/month.prompts';
import { timer } from '@gitroom/helpers/utils/timer';

const logger = new Logger('MonthMaker');

// What the Checker can doubt, and how the owner is told about it.
const DOUBTS: Record<string, string> = {
  unsupported: 'We couldn’t find this in your profile',
  'doubtful-advice': 'Check this advice',
  'wrong-time': 'This may not be true on that day',
  mismatch: 'The words and the picture may not match',
  embarrassing: 'This could read badly',
};
export const NOT_CHECKED = 'We couldn’t check this month against your profile this time, so please read it closely.';
export const NOT_CHECKED_AGAIN = 'We changed this and couldn’t check it again.';
export const NOT_CHECKED_NEWS = 'We couldn’t check this against your profile this time, so please read it closely.';
export const doubtForOwner = (problem: string) =>
  problem.replace(/^([a-z-]+)(?=: ")/, (kind) => DOUBTS[kind] || 'Please check this');

export const checkSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['problems', 'outside'],
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'words', 'kind', 'why'],
        properties: {
          key: { type: 'string' },
          words: { type: 'string' },
          kind: { type: 'string', enum: Object.keys(DOUBTS) },
          why: { type: 'string' },
        },
      },
    },
    outside: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'says'],
        properties: { key: { type: 'string' }, says: { type: 'string' } },
      },
    },
  },
};

// What one check found: its doubts, and what the posts say that came from
// neither the business nor the plan.
export interface MonthChecked {
  doubts: MonthProblem[];
  outside: MonthOutside[];
}

export type MessagesClient = Pick<Anthropic, 'beta'>;
export type MonthContent = string | Anthropic.Beta.BetaContentBlockParam[];

// What one month has cost so far, shared by every call it makes.
export interface MonthSpend {
  usages: AiCallUsage[];
  checkUsages: AiCallUsage[];
  // the most the month may cost, in USD: a call never gets more room than is
  // left, and isn't made when too little is
  budgetUsd?: number;
  onCall?: MonthMakerInput['onCall'];
}

// more than twice what any step has needed, so that an answer lost halfway,
// which counts as all it could have been, leaves room to ask again
const MAX_TOKENS = 40_000;
// too little room for any step to finish in
const MIN_TOKENS = 6_000;
// how often a step waits for a busy service, or one it lost, before it gives up
const MAX_WAITS = 2;
const WAIT_MS = 10_000;

// a model we have no price for counts as the dearest one we know, never as free
export const priced = (model: string, tokens: TokenUsage) => costUsd(model, tokens) ?? costUsd('claude-opus-5', tokens)!;

// two characters a token is more than English takes, and so is this much for a
// small picture
const readTokens = (system: string, content: MonthContent) =>
  Math.ceil(
    (typeof content === 'string' ? [content] : content.map((b) => (b.type === 'text' ? b.text : ' '.repeat(2000)))).reduce(
      (sum, text) => sum + text.length,
      system.length
    ) / 2
  );

const roomFor = (spend: MonthSpend, model: string, read: number, atMost: number) => {
  if (spend.budgetUsd === undefined) return atMost;
  const price = (inputTokens: number, outputTokens: number) =>
    priced(model, { inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
  const spent = [...spend.usages, ...spend.checkUsages].reduce((sum, u) => sum + priced(u.model, u), 0);
  // the share kept back is for writing to the cache, and for a fallback model
  // that costs more
  const left = (spend.budgetUsd - spent - price(read, 0) * 1.25) * 0.8;
  return Math.min(atMost, Math.floor(left / price(0, 1)));
};

// One model call: structured output, streamed, with its usage recorded even
// when the answer can't be used.
export const askMonthModel = async <Answer>(
  client: MessagesClient,
  spend: MonthSpend,
  request: {
    step: string;
    model: string;
    effort: 'low' | 'medium' | 'high';
    system: string;
    content: MonthContent;
    schema: Record<string, unknown>;
    // the most it may write, for a step that needs less than the others
    atMost?: number;
    // where its cost is counted: the writer's calls or the Checker's
    bill: AiCallUsage[];
  }
): Promise<Answer | null> => {
  const { step, model, effort, system, content, schema, atMost = MAX_TOKENS, bill } = request;
  const failed = (message: string, ownerMessage = message) => new MonthMakerError(message, spend.usages, spend.checkUsages, 0, ownerMessage);
  const billed = (...usages: AiCallUsage[]) => {
    bill.push(...usages);
    usages.forEach((usage) => spend.onCall?.(usage, bill === spend.checkUsages));
  };
  const read = readTokens(system, content);
  // Structured output can end without matching the schema. The same request
  // again can succeed, so it is asked once more before giving up.
  let waits = 0;
  for (let attempt = 1; ; attempt++) {
    const maxTokens = roomFor(spend, model, read, atMost);
    if (maxTokens < MIN_TOKENS) {
      throw failed(`There isn't enough of the month's budget left for this step (${step}).`, NOT_WRITTEN);
    }
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await client.beta.messages
        .stream(
          {
            model,
            max_tokens: maxTokens,
            ...(supportsFallback(model)
              ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
              : {}),
            output_config: { effort, format: { type: 'json_schema', schema } },
            system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
            messages: [{ role: 'user', content }],
          },
          // the SDK's own retries would send a lost request again uncounted
          { maxRetries: 0 }
        )
        .finalMessage();
    } catch (e) {
      // a request turned away because the service is busy costs nothing
      if (e instanceof Anthropic.APIError && (e.status === 429 || e.status >= 500) && waits < MAX_WAITS) {
        await timer(WAIT_MS * ++waits);
        attempt--;
        continue;
      }
      if (e instanceof Anthropic.AuthenticationError) {
        throw failed('The AI key is not valid. Please tell support.');
      }
      if (e instanceof Anthropic.RateLimitError) {
        throw failed('The AI service is busy. Please try again in a few minutes.');
      }
      // a connection lost in the middle of an answer isn't an APIError
      if (e instanceof Anthropic.AnthropicError) {
        const status = (e instanceof Anthropic.APIError && e.status) || 'network';
        // an answer that broke off is still charged for, and nobody says how
        // much, so it counts as all it could have been
        if (status === 'network') {
          billed({ provider: 'anthropic', model, inputTokens: read, outputTokens: maxTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
        }
        logger.error(`Month step "${step}" failed (${status}): ${e.message}`);
        // a dropped connection is worth another try, when what's left of the
        // budget can pay for one
        if (status === 'network' && waits < MAX_WAITS && roomFor(spend, model, read, atMost) >= MIN_TOKENS) {
          await timer(WAIT_MS * ++waits);
          attempt--;
          continue;
        }
        throw failed(`The AI service returned an error (${status}). Please try again.`, NOT_WRITTEN);
      }
      throw e;
    }
    billed(...usagesFrom(message));
    if (message.stop_reason === 'refusal') {
      throw failed('The AI declined to write this month. Please try again.');
    }
    // the same request again would be cut off again
    if (message.stop_reason === 'max_tokens') {
      throw failed(`The answer was too long to write in one go (${step}). Please try again.`, NOT_WRITTEN);
    }
    if (message.stop_reason === 'end_turn') {
      try {
        return JSON.parse(
          message.content
            .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
            .map((b) => b.text)
            .join('')
        );
      } catch {
        // not whole JSON: ask once more
      }
    }
    if (attempt === 2) {
      throw failed(`The AI returned something we could not read (${step}, ${message.stop_reason}). Please try again.`, NOT_WRITTEN);
    }
  }
};

const pieceKeys = (month: Month) =>
  new Set(
    month.ideas.flatMap((idea) => [
      ...idea.posts.map((p) => pieceKey(idea, p.platform)),
      ...(idea.picture ? [pieceKey(idea, PICTURE_KEY)] : []),
      ...(idea.scenes.length ? [pieceKey(idea, VIDEO_KEY)] : []),
    ])
  );

// The Checker reads the month, or only the pieces that changed, against the
// facts. What it finds is a doubt for the editor and the owner, never a
// reason on its own to delete a post.
export const checkMonth = async (
  client: MessagesClient,
  spend: MonthSpend,
  model: string,
  input: MonthMakerInput,
  month: Month,
  only?: Set<string>
): Promise<MonthChecked> => {
  const found = await askMonthModel<{
    problems?: { key: string; words: string; kind: string; why: string }[];
    outside?: MonthOutside[];
  }>(client, spend, {
    step: only ? 'check changes' : 'check',
    model,
    effort: 'medium',
    system: CHECK_PROMPT,
    content:
      `${businessBlock(input)}${channelsBlock(input)}\n\n<untrusted_month>\n${monthBlock(month, input)}\n</untrusted_month>\n\n` +
      (only ? `Only these pieces changed since the last check. Report only on them:\n${[...only].join('\n')}` : 'Check the whole month.'),
    schema: checkSchema,
    bill: spend.checkUsages,
  });
  const keys = [...pieceKeys(month)];
  const about = <T extends { key: string }>(list?: T[]) =>
    (list || []).flatMap((p) => {
      const named = String(p.key || '').trim().toLowerCase();
      // a warning is never lost because its key is a little off
      const key =
        keys.find((k) => k.toLowerCase() === named) ||
        month.ideas.find((i) => named.startsWith(i.id.toLowerCase()))?.id ||
        'month';
      return only && keys.includes(key) && !only.has(key) ? [] : [{ ...p, key }];
    });
  return {
    doubts: about(found?.problems).map((p) => ({ key: p.key, problem: `${p.kind}: "${p.words}". ${p.why}`, hard: true })),
    outside: about(found?.outside),
  };
};
