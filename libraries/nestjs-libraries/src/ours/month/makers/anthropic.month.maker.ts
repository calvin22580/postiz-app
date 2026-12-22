// OURS: writes a hands-off month with our own fixed steps on the Messages
// API: plan the month, write it, check every claim, edit it as a whole, check
// again what changed, then draw the small drawings on its cards and look at
// how they came out. One model call a step, each with one job, and our code
// decides what happens next (ours/docs/content-engine.md, principle 1).
import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { escapeText } from '@gitroom/nestjs-libraries/ours/captions/checkers/anthropic.caption.checker';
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
  MonthMaker,
  MonthMakerError,
  MonthMakerInput,
  MonthMakerOutput,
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

export const monthModel = () => process.env.OURS_AI_MONTH_MODEL || 'claude-opus-5-6';
export const monthCheckModel = () => process.env.OURS_AI_MONTH_CHECK_MODEL || 'claude-sonnet-5-6';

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
  changes: listOf({ key: string, text: string, cards }),
});

export const drawSchema = object({
  drawings: listOf({ number: { type: 'integer' }, svg: string }),
});

// for looking at a drawing when we don't know the business's own colour
const LOOK_COLOUR = '#1F6F8B';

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
    return {
      ...idea,
      picture: picture?.cards?.[0] || idea.picture,
      scenes: video?.cards?.length ? video.cards : idea.scenes,
      posts: idea.posts.map((p) => {
        const change = take(pieceKey(idea, p.platform));
        return change?.text?.trim() ? { ...p, text: change.text.trim() } : p;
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

const problemLines = (problems: MonthProblem[]) =>
  problems.map((p) => `- ${p.key}: ${p.problem}${p.hard ? ' (must be put right)' : ''}`).join('\n');

// One model call: structured output, streamed, with its usage recorded even
// when the answer can't be used.
export const askMonthModel = async (
  client: MessagesClient,
  usages: AiCallUsage[],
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
  // Structured output can end without matching the schema. The same request
  // again can succeed, so it is asked once more before giving up.
  for (let attempt = 1; ; attempt++) {
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await client.beta.messages
        .stream({
          model,
          max_tokens: 64000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort, format: { type: 'json_schema', schema } },
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content }],
        })
        .finalMessage();
    } catch (e) {
      if (e instanceof Anthropic.APIError) {
        logger.error(`Month step "${step}" failed (${e.status ?? 'network'}): ${e.message}`);
        throw new MonthMakerError(`The AI service returned an error (${e.status ?? 'network'}). Please try again.`, usages);
      }
      throw e;
    }
    usages.push(...usagesFrom(message));
    if (message.stop_reason === 'refusal') {
      throw new MonthMakerError('The AI declined to write this month. Please try again.', usages);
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
      throw new MonthMakerError(`The AI returned something we could not read (${step}, ${message.stop_reason}). Please try again.`, usages);
    }
  }
};

// The Checker reads the month, or only the pieces that changed, against the
// facts. What it finds is a doubt for the editor and the owner, never a
// reason on its own to delete a post.
export const checkMonth = async (
  client: MessagesClient,
  usages: AiCallUsage[],
  model: string,
  input: MonthMakerInput,
  month: Month,
  only?: Set<string>
): Promise<MonthProblem[]> => {
  const found = await askMonthModel(client, usages, {
    step: 'check',
    model,
    effort: 'medium',
    system: CHECK_PROMPT,
    content:
      `${businessBlock(input)}${channelsBlock(input)}\n\n<untrusted_month>\n${monthBlock(month, input.from)}\n</untrusted_month>\n\n` +
      (only ? `Only these pieces changed since the last check. Report only on them:\n${[...only].join('\n')}` : 'Check the whole month.'),
    schema: checkSchema,
  });
  return (found?.problems || [])
    .filter((p: any) => (only || pieceKeys(month)).has(p?.key))
    .map((p: any) => ({ key: p.key, problem: `${p.kind}: "${p.words}". ${p.why}`, hard: true }));
};

export class AnthropicMonthMaker implements MonthMaker {
  readonly name = 'code';

  constructor(
    private _client: MessagesClient = new Anthropic(),
    readonly model = monthModel(),
    readonly checkModel = monthCheckModel()
  ) {}

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const usages: AiCallUsage[] = [];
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
      timed(step, () => askMonthModel(this._client, usages, { step, model: this.model, effort, system, content, schema }));
    const about = `${businessBlock(input)}${channelsBlock(input)}\n\n`;
    const voice = () => `How this business sounds:\n${month.voice.map((v) => `- ${v}`).join('\n')}\n\n`;

    let month = readMonth(await ask('plan', PLAN_PROMPT, `${about}${planBrief(input)}`, planSchema), input);
    if (!month.ideas.length) {
      throw new MonthMakerError('The plan came back empty.', usages);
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

    const check = (only?: Set<string>) =>
      timed(only ? 'check changes' : 'check', () =>
        checkMonth(this._client, usages, this.checkModel, input, month, only)
      );
    const edit = async (step: string, problems: MonthProblem[], instruction: string) => {
      const answer = await ask(
        step,
        EDIT_PROMPT,
        `${about}${voice()}<month>\n${monthBlock(month, input.from)}\n</month>\n\n` +
          `Problems found so far:\n${problemLines(problems) || '- none'}\n\n${instruction}`,
        editSchema
      );
      const applied = applyChanges(month, answer?.changes);
      month = readMonth(applied.month, input);
      return applied.changed;
    };

    const asked = await check();
    const changed = await edit('edit', [...monthProblems(month, input), ...asked], 'Do all four steps.');
    // a doubt the editor was told about and left alone is still a doubt
    let doubts = [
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

    // a card without its drawing is still a good card, so a month that is
    // written is never lost over its drawings
    try {
      month.drawings = await this.drawings(month, input, (step, content) => ask(step, DRAW_PROMPT, content, drawSchema, 'medium'));
    } catch (e) {
      if (!(e instanceof MonthMakerError)) throw e;
      logger.error(`The month goes on without new drawings: ${e.message}`);
    }
    logger.log(`Month of ${month.ideas.length} ideas, ${doubts.length} doubts, ${dropped.length} pieces left out`);
    return { month, doubts, dropped, usages, otherCostUsd: 0, steps };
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
      const picture = await artPicture(svg, input.colour || LOOK_COLOUR);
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
      if (!(e instanceof MonthMakerError)) throw e;
      logger.error(`The drawings stay as they first came out: ${e.message}`);
      return usable(first);
    }
  }
}
