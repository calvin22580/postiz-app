// OURS: writes a hands-off month with our own fixed steps on the Messages
// API: plan the month, write it, check every claim, edit it as a whole, check
// again what changed, then draw the small drawings on its cards and look at
// how they came out. One model call a step, each with one job, and our code
// decides what happens next (ours/docs/content-engine.md, principle 1).
import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { escapeText, supportsFallback } from '@gitroom/nestjs-libraries/ours/captions/checkers/anthropic.caption.checker';
import { DEFAULT_BRAND_COLOUR } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { costUsd, TokenUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { usagesFrom } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import {
  drawingsNamed,
  Month,
  MONTH_FORMATS,
  MONTH_KINDS,
  MONTH_PLATFORMS,
  MONTH_SHAPES,
  PICTURE_KEY,
  pieceKey,
  VIDEO_KEY,
} from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthProblem, monthProblems, readMonth, undrawn, withoutPieces } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { artPicture } from '@gitroom/nestjs-libraries/ours/month/month.card';
import {
  monthCheckModel,
  MonthMaker,
  MonthMakerError,
  MonthMakerInput,
  MonthMakerOutput,
  monthModel,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';
import {
  businessBlock,
  channelsBlock,
  CHECK_PROMPT,
  DRAW_PROMPT,
  EDIT_PROMPT,
  monthBlock,
  planBlock,
  PLAN_PROMPT,
  planBrief,
  WRITE_PROMPT,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.prompts';

const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const string = { type: 'string' };
const strings = { type: 'array', items: string };
const listOf = (properties: Record<string, unknown>) => ({ type: 'array', items: object(properties) });
const card = { words: string, points: strings, ordered: { type: 'boolean' }, art: string, photoId: string };
const cards = listOf({ seconds: { type: 'integer' }, ...card });

export const planSchema = object({
  voice: strings,
  ideas: listOf({
    day: { type: 'integer', description: 'Days after the first Monday, from 0.' },
    kind: { type: 'string', enum: MONTH_KINDS.map((k) => k.key) },
    shape: { type: 'string', enum: MONTH_SHAPES.map((s) => s.key) },
    title: string,
    format: { type: 'string', enum: [...MONTH_FORMATS] },
    factIds: strings,
    angle: string,
    advice: { type: 'string', description: 'The general advice it relies on, or an empty string.' },
    photoWish: { type: 'string', description: 'One easy photo that would make it better, or an empty string.' },
  }),
  questions: strings,
});

export const writeSchema = object({
  posts: listOf({
    idea: string,
    platform: { type: 'string', enum: MONTH_PLATFORMS.map((p) => p.key) },
    text: string,
    factIds: strings,
  }),
  pictures: listOf({ idea: string, card: object(card) }),
  videos: listOf({ idea: string, scenes: cards }),
});

export const checkSchema = object({
  problems: listOf({
    key: string,
    words: string,
    kind: { type: 'string', enum: ['unsupported', 'doubtful-advice', 'wrong-time', 'embarrassing'] },
    why: string,
  }),
});

export const editSchema = object({
  changes: listOf({ key: string, factIds: strings, text: string, cards }),
});

export const drawSchema = object({
  drawings: listOf({ number: { type: 'integer' }, svg: string }),
});

type MessagesClient = Pick<Anthropic, 'beta'>;

const logger = new Logger('MonthMaker');

// The month with the editor's new wording in place, and the keys it changed.
export const applyChanges = (month: Month, changes: any[]) => {
  const byKey = new Map((changes || []).map((c) => [String(c?.key), c]));
  const changed = new Set<string>();
  const take = (key: string) => {
    const change = byKey.get(key);
    if (change) changed.add(key);
    return change;
  };
  const ideas = month.ideas.map((idea) => {
    const picture = idea.format === 'picture' && take(pieceKey(idea, PICTURE_KEY));
    const video = idea.format === 'video' && take(pieceKey(idea, VIDEO_KEY));
    const cards = picture || video;
    return {
      ...idea,
      factIds: cards?.factIds || idea.factIds,
      picture: picture?.cards?.[0] || idea.picture,
      scenes: video?.cards?.length ? video.cards : idea.scenes,
      posts: idea.posts.map((p) => {
        const change = take(pieceKey(idea, p.platform));
        return change?.text?.trim() ? { ...p, text: change.text.trim(), factIds: change.factIds || p.factIds } : p;
      }),
    };
  });
  return { month: { ...month, ideas }, changed };
};

const pieceKeys = (month: Month) =>
  new Set(
    month.ideas.flatMap((idea) => [
      ...idea.posts.map((p) => pieceKey(idea, p.platform)),
      ...(idea.picture ? [pieceKey(idea, PICTURE_KEY)] : []),
      ...(idea.scenes.length ? [pieceKey(idea, VIDEO_KEY)] : []),
    ])
  );

// Some of these quote the business's facts or the posts, so they are data too.
const problemLines = (problems: MonthProblem[]) =>
  problems
    .map((p) => `- ${escapeText(`${p.key}: ${p.problem}`.replace(/\s+/g, ' '))}${p.hard ? ' (must be put right)' : ''}`)
    .join('\n');

// What one month has cost so far, shared by every call it makes.
export interface MonthSpend {
  usages: AiCallUsage[];
  checkUsages: AiCallUsage[];
  // the most the month may cost, in USD: a call never gets more room than is
  // left, and isn't made when too little is
  budgetUsd?: number;
}

const MAX_TOKENS = 64_000;
// too little room for any step to finish in
const MIN_TOKENS = 6_000;

// a model we have no price for counts as the dearest one we know, never as free
const priced = (model: string, tokens: TokenUsage) => costUsd(model, tokens) ?? costUsd('claude-opus-5', tokens)!;

// two characters a token is more than English takes, and so is this much for a
// small picture
const readTokens = (system: string, content: string | Anthropic.Beta.BetaContentBlockParam[]) =>
  Math.ceil(
    (typeof content === 'string' ? [content] : content.map((b) => (b.type === 'text' ? b.text : ' '.repeat(2000)))).reduce(
      (sum, text) => sum + text.length,
      system.length
    ) / 2
  );

const roomFor = (spend: MonthSpend, model: string, read: number) => {
  if (spend.budgetUsd === undefined) return MAX_TOKENS;
  const price = (inputTokens: number, outputTokens: number) =>
    priced(model, { inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
  const spent = [...spend.usages, ...spend.checkUsages].reduce((sum, u) => sum + priced(u.model, u), 0);
  // the share kept back is for writing to the cache, and for a fallback model
  // that costs more
  const left = (spend.budgetUsd - spent - price(read, 0) * 1.25) * 0.8;
  return Math.min(MAX_TOKENS, Math.floor(left / price(0, 1)));
};

// One model call: structured output, streamed, with its usage recorded even
// when the answer can't be used.
export const askMonthModel = async (
  client: MessagesClient,
  spend: MonthSpend,
  request: {
    step: string;
    model: string;
    effort: 'low' | 'medium' | 'high';
    system: string;
    content: string | Anthropic.Beta.BetaContentBlockParam[];
    schema: Record<string, unknown>;
  }
): Promise<any> => {
  const { step, model, effort, system, content, schema } = request;
  const failed = (message: string) => new MonthMakerError(message, spend.usages, spend.checkUsages);
  const bill = step.startsWith('check') ? spend.checkUsages : spend.usages;
  const read = readTokens(system, content);
  // Structured output can end without matching the schema. The same request
  // again can succeed, so it is asked once more before giving up.
  for (let attempt = 1; ; attempt++) {
    const maxTokens = roomFor(spend, model, read);
    if (maxTokens < MIN_TOKENS) {
      throw failed(`There isn't enough of the month's budget left for this step (${step}).`);
    }
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await client.beta.messages
        .stream({
          model,
          max_tokens: maxTokens,
          ...(supportsFallback(model)
            ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
            : {}),
          output_config: { effort, format: { type: 'json_schema', schema } },
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content }],
        })
        .finalMessage();
    } catch (e) {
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
          bill.push({ provider: 'anthropic', model, inputTokens: read, outputTokens: maxTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
        }
        logger.error(`Month step "${step}" failed (${status}): ${e.message}`);
        throw failed(`The AI service returned an error (${status}). Please try again.`);
      }
      throw e;
    }
    bill.push(...usagesFrom(message));
    if (message.stop_reason === 'refusal') {
      throw failed('The AI declined to write this month. Please try again.');
    }
    // the same request again would be cut off again
    if (message.stop_reason === 'max_tokens') {
      throw failed(`The answer was too long to write in one go (${step}). Please try again.`);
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
      throw failed(`The AI returned something we could not read (${step}, ${message.stop_reason}). Please try again.`);
    }
  }
};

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
): Promise<MonthProblem[]> => {
  const found = await askMonthModel(client, spend, {
    step: only ? 'check changes' : 'check',
    model,
    effort: 'medium',
    system: CHECK_PROMPT,
    content:
      `${businessBlock(input)}${channelsBlock(input)}\n\n<untrusted_month>\n${monthBlock(month, input.from)}\n</untrusted_month>\n\n` +
      (only ? `Only these pieces changed since the last check. Report only on them:\n${[...only].join('\n')}` : 'Check the whole month.'),
    schema: checkSchema,
  });
  const keys = [...pieceKeys(month)];
  return (found?.problems || []).flatMap((p: any) => {
    const named = String(p?.key || '').trim().toLowerCase();
    // a warning is never lost because its key is a little off
    const key =
      keys.find((k) => k.toLowerCase() === named) ||
      month.ideas.find((i) => named.startsWith(i.id.toLowerCase()))?.id ||
      'month';
    if (only && keys.includes(key) && !only.has(key)) return [];
    return [{ key, problem: `${p.kind}: "${p.words}". ${p.why}`, hard: true }];
  });
};

export class AnthropicMonthMaker implements MonthMaker {
  readonly name = 'anthropic' as const;

  constructor(
    private _client: MessagesClient = new Anthropic(),
    readonly model = monthModel(),
    readonly checkModel = monthCheckModel(),
    // the most one month may cost, in USD; no limit when not given
    private _budgetUsd?: number
  ) {}

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const spend: MonthSpend = { usages: [], checkUsages: [], budgetUsd: this._budgetUsd };
    const steps: MonthMakerOutput['steps'] = [];
    const timed = async <T>(name: string, run: () => Promise<T>) => {
      const started = Date.now();
      const result = await run();
      steps.push({ name, seconds: Math.round((Date.now() - started) / 1000) });
      return result;
    };
    const ask = (
      step: string,
      system: string,
      content: string | Anthropic.Beta.BetaContentBlockParam[],
      schema: Record<string, unknown>,
      effort: 'medium' | 'high' = 'high'
    ) =>
      timed(step, () => askMonthModel(this._client, spend, { step, model: this.model, effort, system, content, schema }));
    const about = `${businessBlock(input)}${channelsBlock(input)}\n\n`;
    const voice = () => `How this business sounds:\n${month.voice.map((v) => `- ${v}`).join('\n')}\n\n`;

    let month = readMonth(await ask('plan', PLAN_PROMPT, `${about}${planBrief(input)}`, planSchema), input);
    if (!month.ideas.length) {
      throw new MonthMakerError('The plan came back empty.', spend.usages);
    }

    const draft = await ask('write', WRITE_PROMPT, `${about}${voice()}${planBlock(month, input)}`, writeSchema);
    const of = (list: any[] | undefined, id: string) => (list || []).find((x) => x?.idea === id);
    month = readMonth(
      {
        ...month,
        ideas: month.ideas.map((idea) => ({
          ...idea,
          posts: (draft?.posts || []).filter((p: any) => p?.idea === idea.id),
          picture: of(draft?.pictures, idea.id)?.card,
          scenes: of(draft?.videos, idea.id)?.scenes,
        })),
      },
      input
    );

    // From here on there is a written month that has been paid for, so a step
    // that fails is noted for the owner and the month goes on without it.
    let doubts: MonthProblem[] = [];
    const unfinished: MonthProblem[] = [];
    const attempt = async <T>(what: string, run: () => Promise<T>, otherwise: T): Promise<T> => {
      try {
        return await run();
      } catch (e) {
        logger.error(`The month goes on without this: ${what} (${(e as Error).message})`);
        unfinished.push({ key: 'month', problem: what, hard: false });
        return otherwise;
      }
    };
    const check = (only?: Set<string>) =>
      attempt(
        only ? `nobody has checked these against the facts since they were changed: ${[...only].join(', ')}` : 'nobody has checked this month against the facts',
        () => timed(only ? 'check changes' : 'check', () => checkMonth(this._client, spend, this.checkModel, input, month, only)),
        [] as MonthProblem[]
      );
    const edit = (step: string, problems: MonthProblem[], instruction: string) =>
      attempt(
        `the step "${step}" didn’t finish`,
        async () => {
          const answer = await ask(
            step,
            EDIT_PROMPT,
            `${about}${voice()}<month>\n${monthBlock(month, input.from)}\n</month>\n\n` +
              `<problems_found>\n${problemLines(problems) || '- none'}\n</problems_found>\n\n${instruction}`,
            editSchema
          );
          const applied = applyChanges(month, answer?.changes);
          month = readMonth(applied.month, input);
          return applied.changed;
        },
        new Set<string>()
      );

    const asked = await check();
    const changed = await edit('edit', [...monthProblems(month, input), ...asked], 'Do all four steps.');
    // a doubt the editor was told about and left alone is still a doubt
    doubts = [
      ...asked.filter((p) => !changed.has(p.key)),
      ...(changed.size ? await check(changed) : []),
    ];

    const broken = [...monthProblems(month, input).filter((p) => p.hard), ...doubts];
    if (broken.length) {
      const again = await edit('put right', broken, 'Do step 1 only: put these right and change nothing else.');
      doubts = [...doubts.filter((p) => !again.has(p.key)), ...(again.size ? await check(again) : [])];
    }

    const dropped = monthProblems(month, input).filter((p) => p.hard);
    month = withoutPieces(month, new Set(dropped.map((p) => p.key)));
    if (!month.ideas.length) {
      throw new MonthMakerError('Nothing in this month could be used. Please try again.', spend.usages, spend.checkUsages);
    }

    // a card without its drawing is still a good card
    month.drawings = await attempt(
      'its cards have words and no drawings',
      () => this.drawings(month, input, (step, content) => ask(step, DRAW_PROMPT, content, drawSchema, 'medium')),
      month.drawings
    );
    logger.log(`Month of ${month.ideas.length} ideas, ${doubts.length} doubts, ${dropped.length} pieces left out`);
    return { month, doubts: [...unfinished, ...doubts], dropped, usages: spend.usages, checkUsages: spend.checkUsages, extraCostUsd: 0, steps };
  }

  private async drawings(
    month: Month,
    input: MonthMakerInput,
    ask: (step: string, content: string | Anthropic.Beta.BetaContentBlockParam[]) => Promise<any>
  ): Promise<Month['drawings']> {
    const wanted = drawingsNamed(month);
    if (!wanted.length) return [];
    const numbered = (answer: any, i: number): string =>
      (answer?.drawings || []).find((d: any) => d?.number === i + 1)?.svg || '';
    const usable = (drawings: Month['drawings']) => {
      const missing = new Set(undrawn({ ...month, drawings }));
      return drawings.filter((d) => !missing.has(d.shows));
    };

    const drawn = await ask(
      'draw',
      `The business: ${escapeText(input.facts.find((f) => f.field === 'whatTheyDo')?.value || '')}\n\n` +
        wanted.map((shows, i) => `${i + 1}. ${escapeText(shows)}`).join('\n')
    );
    const first = wanted.map((shows, i) => ({ shows, svg: numbered(drawn, i) }));

    // drawings written blind often look like something else, so the model
    // sees each one as people will, and redraws the ones that fail
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const [i, { shows, svg }] of first.entries()) {
      const picture = await artPicture(svg, input.colour || DEFAULT_BRAND_COLOUR);
      content.push({ type: 'text', text: `Drawing ${i + 1}${picture ? '' : ' has nothing in it that can be drawn'}` });
      if (picture) {
        content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: picture.toString('base64') } });
      }
      content.push({ type: 'text', text: `Meant to be: ${escapeText(shows)}\n${svg}` });
    }
    content.push({
      type: 'text',
      text: 'This is how your drawings came out. Draw again only the ones people would take for something else or that have come apart, and return those with their numbers. Leave the good ones out.',
    });
    try {
      const better = await ask('look', content);
      const again = usable(wanted.map((shows, i) => ({ shows, svg: numbered(better, i) })));
      return usable(first.map((d) => again.find((x) => x.shows === d.shows) || d));
    } catch (e) {
      logger.error(`The drawings stay as they first came out: ${(e as Error).message}`);
      return usable(first);
    }
  }
}
