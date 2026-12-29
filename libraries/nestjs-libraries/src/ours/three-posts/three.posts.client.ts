// OURS (2026-12-27): the only way the free "three posts" page reaches Claude.
// The app's own readers, writers and checkers do the work; this stands between
// them and the API and fixes what one preview can cost, whatever they ask for.
// See ours/docs/three-posts.md ("What it can cost").
import Anthropic from '@anthropic-ai/sdk';
import { usagesFrom } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { THREE_POSTS_PHOTOS } from '@gitroom/helpers/ours/three.posts';

// Fixed here, not settings: the ceilings below are worked out from their
// prices. Photos are written about by the model the app uses for them.
export const THREE_POSTS_MODEL = 'claude-sonnet-5-6';
export const THREE_POSTS_PHOTO_MODEL = 'claude-opus-5-6';

interface Step {
  feature: string;
  model: string;
  bytes: number;
  output: number;
  photos: number;
}

// In the order they run, one call each. A token is at least one byte, so the
// size of the request in bytes is the most tokens it can be charged for.
// Thinking counts towards max_tokens.
export const THREE_POSTS_STEPS: Step[] = [
  { feature: 'three-posts-read', model: THREE_POSTS_MODEL, bytes: 36_000, output: 10_000, photos: 0 },
  { feature: 'three-posts-write', model: THREE_POSTS_MODEL, bytes: 24_000, output: 6_000, photos: 0 },
  { feature: 'three-posts-check', model: THREE_POSTS_MODEL, bytes: 24_000, output: 4_000, photos: 0 },
];
export const THREE_POSTS_PHOTO_STEPS: Step[] = [
  { feature: 'three-posts-photos', model: THREE_POSTS_PHOTO_MODEL, bytes: 20_000, output: 8_000, photos: THREE_POSTS_PHOTOS },
  { feature: 'three-posts-photos-check', model: THREE_POSTS_MODEL, bytes: 16_000, output: 6_000, photos: THREE_POSTS_PHOTOS },
];
// A photo is charged by its size on the screen, not in bytes: smallCopy
// (ours/photos/photo.image.ts) makes it no more than this.
export const PHOTO_TOKENS = 1_296;
// The API adds a little of its own around a request (the schema's
// instructions, for one). Counted in the ceiling.
export const API_EXTRA_TOKENS = 2_000;

// The most one call can be charged for.
export const mostTokens = (step: Step) => ({
  inputTokens: step.bytes + step.photos * PHOTO_TOKENS + API_EXTRA_TOKENS,
  outputTokens: step.output, cacheReadTokens: 0, cacheWriteTokens: 0,
});

export const CALL_MS = 150_000;

type Client = Pick<Anthropic, 'beta'>;
type StreamBody = Parameters<Anthropic['beta']['messages']['stream']>[0];

const sizeOf = (body: StreamBody) => {
  let photos = 0;
  const words = JSON.stringify(body, (_, value) => {
    if (value?.type !== 'image') return value;
    photos++;
    return { type: 'image' };
  });
  return { photos, bytes: Buffer.byteLength(words) };
};

// A client for one preview: a call after its last step, or one that is too
// big, is refused before anything is sent.
export const threePostsClient = (
  most: Step[],
  log: (feature: string, usage: AiCallUsage) => Promise<unknown>,
  client: Client = new Anthropic({ apiKey: process.env.OURS_THREE_POSTS_ANTHROPIC_KEY })
): Client => {
  const steps = [...most];

  const send = async (asked: StreamBody) => {
    const step = steps.shift();
    if (!step) throw new Error('This preview has made all its calls.');
    // No fallback model and no caching: either could change the price. A
    // refusal ends the preview instead.
    const body: StreamBody = {
      model: step.model,
      max_tokens: step.output,
      service_tier: 'standard_only',
      output_config: asked.output_config,
      system: Array.isArray(asked.system)
        ? asked.system.map(({ type, text }) => ({ type, text }))
        : asked.system,
      messages: asked.messages,
    };
    const size = sizeOf(body);
    if (size.bytes > step.bytes || size.photos > step.photos) {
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
          await log(step.feature, { provider: 'anthropic', model: step.model, ...mostTokens(step) });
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
