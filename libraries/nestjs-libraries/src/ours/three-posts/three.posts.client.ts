// OURS (2026-12-27): the only way the free "three posts" page reaches Claude.
// The app's own reader, writer and checker do the work; this stands between
// them and the API and fixes what one preview can cost, whatever they ask for.
// See ours/docs/three-posts.md ("What it can cost").
import Anthropic from '@anthropic-ai/sdk';
import { usagesFrom } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

// Fixed here, not a setting: the ceiling below is worked out from its price.
export const THREE_POSTS_MODEL = 'claude-sonnet-5-6';

// In the order they run, one call each. A token is at least one byte, so the
// size of the request in bytes is the most tokens it can be charged for.
// Thinking counts towards max_tokens.
export const THREE_POSTS_STEPS = [
  { feature: 'three-posts-read', bytes: 36_000, output: 10_000 },
  { feature: 'three-posts-write', bytes: 24_000, output: 6_000 },
  { feature: 'three-posts-check', bytes: 24_000, output: 4_000 },
] as const;
// The API adds a little of its own around a request (the schema's
// instructions, for one). Counted in the ceiling.
export const API_EXTRA_TOKENS = 2_000;

export const CALL_MS = 150_000;

type Client = Pick<Anthropic, 'beta'>;
type StreamBody = Parameters<Anthropic['beta']['messages']['stream']>[0];

// A client for one preview: the fourth call, or one that is too big, is
// refused before anything is sent.
export const threePostsClient = (
  log: (feature: string, usage: AiCallUsage) => Promise<unknown>,
  client: Client = new Anthropic({ apiKey: process.env.OURS_THREE_POSTS_ANTHROPIC_KEY })
): Client => {
  const steps = [...THREE_POSTS_STEPS];

  const send = async (asked: StreamBody) => {
    const step = steps.shift();
    if (!step) throw new Error('This preview has made all its calls.');
    // No fallback model and no caching: either could change the price. A
    // refusal ends the preview instead.
    const body: StreamBody = {
      model: THREE_POSTS_MODEL,
      max_tokens: step.output,
      service_tier: 'standard_only',
      output_config: asked.output_config,
      system: Array.isArray(asked.system)
        ? asked.system.map(({ type, text }) => ({ type, text }))
        : asked.system,
      messages: asked.messages,
    };
    if (Buffer.byteLength(JSON.stringify(body)) > step.bytes) {
      throw new Error(`The ${step.feature} request is too big.`);
    }
    const message = await client.beta.messages
      .stream(body, {
        maxRetries: 0,
        signal: AbortSignal.timeout(CALL_MS),
        fetchOptions: { redirect: 'error' },
      })
      .finalMessage()
      .catch(async (e) => {
        // Cut off on the way: it may still be charged for and nobody says how
        // much, so the most it can be is logged. An answer with a status (a
        // wrong key, too busy) costs nothing.
        if (!(e instanceof Anthropic.APIError && e.status)) {
          await log(step.feature, {
            provider: 'anthropic', model: THREE_POSTS_MODEL, inputTokens: step.bytes + API_EXTRA_TOKENS,
            outputTokens: step.output, cacheReadTokens: 0, cacheWriteTokens: 0,
          });
        }
        throw e;
      });
    for (const usage of usagesFrom(message)) await log(step.feature, usage);
    // The answer didn't fit the format asked for. The SDK's types don't list
    // this reason yet.
    if ((message.stop_reason as string) === 'schema_enforcement_failed') {
      throw new Error('The answer did not fit the format.');
    }
    return message;
  };

  return {
    beta: { messages: { stream: (body: StreamBody) => ({ finalMessage: () => send(body) }) } },
  } as unknown as Client;
};
