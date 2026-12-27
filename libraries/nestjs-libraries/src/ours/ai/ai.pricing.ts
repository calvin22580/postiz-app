// OURS: list prices for the AI models we call, in US dollars per million
// tokens (Anthropic first-party rates, checked 15/11/2026; Google's Gemini API
// standard rates for Nano Banana 3, checked 09/12/2026). Used to log the
// cost of every generation against the organisation that triggered it.
// Unknown models are still logged, with their tokens, and a null cost.

interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  // image models: output image tokens cost more than text and thinking
  imageOutput?: number;
}

const PRICES: Record<string, ModelPrice> = {
  // checked 22/12/2026
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // Photo touch-ups: Gemini API paid tier, standard (not batch), checked
  // 09/12/2026 at aistudio.google.com/docs/models/gemini-nano-banana-3. Input
  // is text, image or video; "output" is text and thinking. A 2K image is
  // 1,680 image tokens ($0.0504). No context caching for this model.
  'gemini-nano-banana-3': { input: 1.5, output: 7.5, cacheRead: 0, cacheWrite: 0, imageOutput: 30 },
};

export interface TokenUsage {
  inputTokens: number;
  // text and thinking
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  // image models only: the output image's tokens
  imageOutputTokens?: number;
}

// For a spending limit: a model whose price we don't know counts as the
// dearest one we do.
export const dearestUsd = (usage: TokenUsage) => Math.max(...Object.keys(PRICES).map((model) => costUsd(model, usage)!));

export const costUsd = (model: string, usage: TokenUsage): number | null => {
  const price = PRICES[model];
  if (!price) {
    return null;
  }
  const total =
    usage.inputTokens * price.input +
    usage.outputTokens * price.output +
    usage.cacheReadTokens * price.cacheRead +
    usage.cacheWriteTokens * price.cacheWrite +
    (usage.imageOutputTokens || 0) * (price.imageOutput ?? price.output);
  return Math.round(total) / 1_000_000;
};
