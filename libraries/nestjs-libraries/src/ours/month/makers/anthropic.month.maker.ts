// OURS: writes a hands-off month with our own fixed steps on the Messages
// API: plan the month, write it, check every claim, edit it as a whole, check
// again what changed, then draw the small drawings on its cards and look at
// how they came out. One model call a step, each with one job, and our code
// decides what happens next (ours/docs/content-engine.md, principle 1).
import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { escapeText } from '@gitroom/nestjs-libraries/ours/captions/checkers/anthropic.caption.checker';
import { DEFAULT_BRAND_COLOUR } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { lastDay } from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import {
  dateOfDay,
  drawingsNamed,
  Month,
  MonthCard,
  MONTH_FOLLOWED,
  MONTH_FORMATS,
  MONTH_KINDS,
  MONTH_PLATFORMS,
  MONTH_SHAPES,
  MONTH_TIMES,
  MonthIdea,
  MonthClash,
  MonthPost,
  MonthScene,
  PICTURE_KEY,
  pieceKey,
  VIDEO_KEY,
} from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { cutTo, doubtsLeft, MonthProblem, monthProblems, MonthRules, readMonth, undrawn, usableThen, withoutPieces, withOutside } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { artPicture } from '@gitroom/nestjs-libraries/ours/month/month.card';
import {
  monthCheckModel,
  monthDrawModel,
  MonthMaker,
  MonthMakerError,
  MonthMakerInput,
  MonthMakerOutput,
  monthModel,
  MonthNewsInput,
  MonthNewsOutput,
  MonthNewsWriter,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';
import {
  askMonthModel,
  checkMonth,
  MessagesClient,
  MonthChecked,
  MonthContent,
  MonthSpend,
  NOT_CHECKED,
  NOT_CHECKED_AGAIN,
  NOT_CHECKED_NEWS,
} from '@gitroom/nestjs-libraries/ours/month/checkers/anthropic.month.checker';
import {
  businessBlock,
  channelsBlock,
  DRAW_PROMPT,
  EDIT_PROMPT,
  heldBlock,
  monthBlock,
  NEWS_PROMPT,
  newsBrief,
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

const kindShapeTime = {
  kind: { type: 'string', enum: MONTH_KINDS.map((k) => k.key) },
  shape: { type: 'string', enum: MONTH_SHAPES.map((s) => s.key) },
  time: { type: 'string', enum: MONTH_TIMES.map((t) => t.key) },
};

export const planSchema = object({
  followedFor: { type: 'string', enum: MONTH_FOLLOWED.map((f) => f.key) },
  voice: strings,
  ideas: listOf({
    day: { type: 'integer', description: 'Days after the first Monday, from 0.' },
    ...kindShapeTime,
    like: { type: 'integer', description: 'The number of the earlier post it is typed like, or 0 when there are none.' },
    title: string,
    format: { type: 'string', enum: [...MONTH_FORMATS] },
    platforms: { type: 'array', items: { type: 'string', enum: MONTH_PLATFORMS.map((p) => p.key) } },
    factIds: strings,
    angle: string,
    gives: { type: 'string', description: 'What the reader comes away with, or an empty string when it is only good company.' },
    advice: { type: 'string', description: 'The general advice it gives that no fact says, in full, or an empty string.' },
    photoWish: { type: 'string', description: 'One easy photo that would make it better, or an empty string.' },
  }),
  held: listOf({ what: string, needs: string }),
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

export const editSchema = object({
  changes: listOf({ key: string, factIds: strings, text: string, cards }),
});

export const drawSchema = object({
  drawings: listOf({ number: { type: 'integer' }, svg: string }),
});

export const newsSchema = object({
  clashes: listOf({ key: string, why: string }),
  ideas: listOf({
    day: { type: 'integer' },
    ...kindShapeTime,
    title: string,
    format: { type: 'string', enum: ['text', 'picture'] },
    platforms: { type: 'array', items: { type: 'string', enum: MONTH_PLATFORMS.map((p) => p.key) } },
    factIds: strings,
    angle: string,
    gives: string,
    advice: { type: 'string', description: 'The general advice it gives that no fact says, in full, or an empty string.' },
    picture: object(card),
    posts: listOf({ platform: { type: 'string', enum: MONTH_PLATFORMS.map((p) => p.key) }, text: string, factIds: strings }),
  }),
  needs: string,
  forUs: { type: 'boolean' },
  until: { type: 'string', description: 'The last day the note holds, as YYYY-MM-DD, or an empty string.' },
});

// What the steps answer, in the shape of their schemas.
interface Draft {
  posts?: (MonthPost & { idea: string })[];
  pictures?: { idea: string; card: MonthCard }[];
  videos?: { idea: string; scenes: MonthScene[] }[];
}
interface Change {
  key: string;
  factIds?: string[];
  text?: string;
  cards?: MonthScene[];
}
interface News {
  clashes?: MonthClash[];
  ideas?: Partial<MonthIdea>[];
  needs?: string;
  forUs?: boolean;
  until?: string;
}
interface Drawn {
  drawings?: { number: number; svg: string }[];
}

const logger = new Logger('MonthMaker');

// how many drawings one answer holds, and the most it may take
const DRAWN_AT_ONCE = 9;
const DRAW_TOKENS = 20_000;
// one post, and the thinking before it
const NEWS_TOKENS = 16_000;

export interface MonthDrawing {
  model: string;
  effort: 'low' | 'medium' | 'high';
}
type Begun = ReturnType<AnthropicMonthMaker['begin']>;

// The month with the editor's new wording in place, and the keys it changed.
export const applyChanges = (month: Month, changes: Change[] | undefined, rules: MonthRules) => {
  const byKey = new Map((changes || []).map((c) => [c.key, c]));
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
    const reworded = idea.format === 'text' && idea.platforms.some((p) => byKey.get(pieceKey(idea, p))?.text?.trim());
    const usable = usableThen(idea, idea.factIds, rules);
    // a post that is left alone goes on leaning on the facts its idea had
    const had = reworded ? idea.factIds : cards?.factIds ? usable : [];
    return {
      ...idea,
      factIds: cards?.factIds || (reworded ? usable : idea.factIds),
      picture: picture?.cards?.[0] || idea.picture,
      scenes: video?.cards?.length ? video.cards : idea.scenes,
      // for every channel it goes to: the editor may write one that is missing
      posts: idea.platforms.flatMap((platform) => {
        const post = idea.posts.find((p) => p.platform === platform);
        const change = take(pieceKey(idea, platform));
        if (change?.text?.trim()) return [{ platform, text: change.text.trim(), factIds: change.factIds || post?.factIds || [] }];
        return post ? [{ ...post, factIds: [...new Set([...post.factIds, ...had])] }] : [];
      }),
    };
  });
  return { month: { ...month, ideas }, changed };
};

// Some of these quote the business's facts or the posts, so they are data too.
const problemLines = (problems: MonthProblem[]) =>
  problems
    .map((p) => `- ${escapeText(`${p.key}: ${p.problem}`.replace(/\s+/g, ' '))}${p.hard ? ' (must be put right)' : ''}`)
    .join('\n');

// The post written from the owner's news, in a month of its own, and never
// before one can still go out.
const newsMonth = (answer: News | null, input: MonthNewsInput): Month => {
  const slot = (x: Partial<Pick<MonthIdea, 'day' | 'time'>>) => Number(x.day) * MONTH_TIMES.length + MONTH_TIMES.findIndex((t) => t.key === x.time);
  const ideas = (answer?.ideas || [])
    .slice(0, 1)
    .map((idea) => ({ ...idea, ...(slot(idea) < slot(input.earliest) ? input.earliest : {}), id: input.id }));
  const month = readMonth({ ...input.month, ideas }, input);
  return { ...month, ideas: month.ideas.filter((idea) => idea.posts.length) };
};

// The last day it says the note holds: a real one, and not before the note.
const heldUntil = (answer: News | null, { news }: MonthNewsInput) => {
  const day = lastDay(answer?.until, new Date());
  return day && day >= (news.trueFrom || '') ? day : '';
};

// The posts it says the news makes wrong. One named by its idea alone, or by
// its picture, or with a channel it doesn't go to, is every channel's version.
const clashesIn = (month: Month, clashes: MonthClash[] = []) => {
  const pieces = new Set(month.ideas.flatMap((idea) => idea.posts.map((p) => pieceKey(idea, p.platform).toLowerCase())));
  const named = clashes.map((c) => ({ key: String(c?.key || '').trim().toLowerCase(), why: cutTo(String(c?.why || '').trim(), 300) }));
  const about = (idea: MonthIdea, { key }: MonthClash) =>
    !pieces.has(key) && (key === idea.id.toLowerCase() || key.startsWith(`${idea.id.toLowerCase()}:`));
  const lost = named.filter((c) => !pieces.has(c.key) && !month.ideas.some((idea) => about(idea, c)));
  if (lost.length) logger.warn(`The owner's news changes posts we don't have: ${lost.map((c) => c.key).join(', ')}`);
  return month.ideas.flatMap((idea) =>
    idea.posts.flatMap((post) => {
      const key = pieceKey(idea, post.platform);
      const clash = named.find((c) => c.key === key.toLowerCase() || about(idea, c));
      return clash ? [{ key, why: clash.why }] : [];
    })
  );
};

export class AnthropicMonthMaker implements MonthMaker, MonthNewsWriter {
  readonly name = 'anthropic' as const;

  constructor(
    private _client: MessagesClient = new Anthropic(),
    readonly model = monthModel(),
    readonly checkModel = monthCheckModel(),
    // the most one month may cost, in USD; no limit when not given
    private _budgetUsd?: number,
    // who draws; the model that writes looks at how the drawings came out
    readonly drawing: MonthDrawing = { model: monthDrawModel(), effort: 'medium' }
  ) {}

  // What every step of one month shares: its costs, its times, and what the
  // month went on without.
  private begin({ onCall }: MonthMakerInput) {
    const spend: MonthSpend = { usages: [], checkUsages: [], budgetUsd: this._budgetUsd, onCall };
    const steps: MonthMakerOutput['steps'] = [];
    const unfinished: MonthProblem[] = [];
    const timed = async <T>(name: string, run: () => Promise<T>) => {
      const started = Date.now();
      const result = await run();
      steps.push({ name, seconds: Math.round((Date.now() - started) / 1000) });
      return result;
    };
    const ask = <Answer>(
      step: string,
      system: string,
      content: MonthContent,
      schema: Record<string, unknown>,
      { model, effort }: MonthDrawing = { model: this.model, effort: 'high' },
      atMost?: number
    ) =>
      timed(step, () =>
        askMonthModel<Answer>(this._client, spend, { step, model, effort, system, content, schema, atMost, bill: spend.usages })
      );
    // A step that fails once the month is written is noted for the owner, and
    // the month goes on without it.
    const note = (what: string) => {
      if (!unfinished.some((u) => u.problem === what)) unfinished.push({ key: 'month', problem: what, hard: false });
    };
    const attempt = async <T>(what: string, run: () => Promise<T>, otherwise: T, aboutAll = true): Promise<T> => {
      try {
        return await run();
      } catch (e) {
        logger.error(`The month goes on without this: ${what} (${(e as Error).message})`);
        if (aboutAll) note(what);
        return otherwise;
      }
    };
    return { spend, steps, unfinished, timed, ask, note, attempt };
  }

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const begun = this.begin(input);
    const { spend, steps, unfinished, timed, ask, attempt } = begun;
    const about = `${businessBlock(input)}${channelsBlock(input)}\n\n`;
    const voice = () => `People follow this business for: ${month.followedFor}\n\nHow this business sounds:\n${month.voice.map((v) => `- ${v}`).join('\n')}\n\n${heldBlock(month)}`;

    let month = readMonth(await ask('plan', PLAN_PROMPT, `${about}${planBrief(input)}`, planSchema), input);
    if (!month.ideas.length) {
      throw new MonthMakerError('The plan came back empty.', spend.usages);
    }

    const draft = await ask<Draft>('write', WRITE_PROMPT, `${about}${voice()}${planBlock(month, input)}`, writeSchema);
    const of = <T extends { idea: string }>(list: T[] | undefined, id: string) => (list || []).find((x) => x.idea === id);
    month = readMonth(
      {
        ...month,
        ideas: month.ideas.map((idea) => ({
          ...idea,
          posts: (draft?.posts || []).filter((p) => p.idea === idea.id),
          picture: of(draft?.pictures, idea.id)?.card,
          scenes: of(draft?.videos, idea.id)?.scenes,
        })),
      },
      input
    );

    // From here on there is a written month that has been paid for, so no step
    // that fails may lose it. A check of the changes that fails leaves what the
    // last one found about them: a doubt too many is safer than one lost.
    let { doubts, outside }: MonthChecked = { doubts: [], outside: [] };
    const check = (only?: Set<string>) =>
      attempt(
        only ? NOT_CHECKED_AGAIN : NOT_CHECKED,
        () => timed(only ? 'check changes' : 'check', () => checkMonth(this._client, spend, this.checkModel, input, month, only)),
        // only the pieces that changed are left in doubt, with what was found about them before
        {
          doubts: [
            ...doubts.filter((p) => only?.has(p.key) && p.problem !== NOT_CHECKED_AGAIN),
            ...[...(only || [])].map((key) => ({ key, problem: NOT_CHECKED_AGAIN, hard: false })),
          ],
          outside: outside.filter((o) => only?.has(o.key)),
        },
        !only
      );
    const edit = (step: string, problems: MonthProblem[], instruction: string) =>
      attempt(
        'Our last read-through of this month didn’t finish.',
        async () => {
          const answer = await ask<{ changes?: Change[] }>(
            step,
            EDIT_PROMPT,
            `${about}${voice()}<month>\n${monthBlock(month, input)}\n</month>\n\n` +
              `<problems_found>\n${problemLines(problems) || '- none'}\n</problems_found>\n\n${instruction}`,
            editSchema
          );
          const applied = applyChanges(month, answer?.changes, input);
          month = readMonth(applied.month, input);
          return applied.changed;
        },
        new Set<string>()
      );

    ({ doubts, outside } = await check());
    // a doubt the editor was told about and left alone is still a doubt
    const recheck = async (changed: Set<string>) => {
      const now = changed.size ? await check(changed) : { doubts: [], outside: [] };
      doubts = [...doubts.filter((p) => !changed.has(p.key)), ...now.doubts];
      outside = [...outside.filter((o) => !changed.has(o.key)), ...now.outside];
    };
    await recheck(await edit('edit', [...monthProblems(month, input), ...doubts], 'Do all four steps.'));

    const broken = [...monthProblems(month, input).filter((p) => p.hard), ...doubts];
    if (broken.length) {
      await recheck(await edit('put right', broken, 'Do step 1 only: put these right and change nothing else.'));
    }

    const dropped = monthProblems(month, input).filter((p) => p.hard);
    const gone = new Set(dropped.map((p) => p.key));
    month = withOutside(withoutPieces(month, gone, input), outside.filter((o) => !gone.has(o.key)));
    if (!month.ideas.length) {
      throw new MonthMakerError('Nothing in this month could be used. Please try again.', spend.usages, spend.checkUsages);
    }

    month = await this.withDrawings(month, input, begun);
    logger.log(`Month of ${month.ideas.length} ideas, ${doubts.length} doubts, ${dropped.length} pieces left out`);
    return { month, doubts: [...unfinished, ...doubtsLeft(month, gone, doubts, outside)], dropped, usages: spend.usages, checkUsages: spend.checkUsages, extraCostUsd: 0, steps };
  }

  // Something the owner told us once the month was written: the posts it makes
  // wrong, and one of its own when it makes a good one.
  async addNews(input: MonthNewsInput): Promise<MonthNewsOutput> {
    const { spend, timed, ask } = this.begin(input);
    const { month } = input;
    const content =
      `${businessBlock(input)}${channelsBlock(input)}\n\n` +
      `People follow this business for: ${month.followedFor}\n\nHow this business sounds:\n${month.voice.map((v) => `- ${v}`).join('\n')}\n\n` +
      `<posts_still_to_come>\n${monthBlock(month, input) || 'none'}\n</posts_still_to_come>\n\n${newsBrief(input)}`;
    const write = (step: string, more = '') =>
      ask<News>(step, NEWS_PROMPT, `${content}${more}`, newsSchema, undefined, NEWS_TOKENS);
    // the last day the note holds, which its own post never goes out after
    let trueUntil = '';
    const dated = (): MonthNewsInput =>
      trueUntil ? { ...input, facts: input.facts.map((f) => (f.id === input.news.id ? { ...f, trueUntil } : f)) } : input;
    // found: what an earlier check said, kept when the next one can't be made
    const check = async (own: Month, found?: MonthChecked): Promise<MonthChecked> => {
      if (!own.ideas.length) return { doubts: [], outside: [] };
      try {
        const now = await timed('check', () => checkMonth(this._client, spend, this.checkModel, dated(), own));
        // there is one post here, so whatever the check named is about it
        const here = <T extends { key: string }>(list: T[]) => list.map((x) => (x.key === 'month' ? { ...x, key: input.id } : x));
        return { doubts: here(now.doubts), outside: here(now.outside) };
      } catch (e) {
        logger.error(`The owner's news goes on unchecked: ${(e as Error).message}`);
        return { doubts: [...(found?.doubts || []).filter((d) => d.problem !== NOT_CHECKED_NEWS), { key: input.id, problem: NOT_CHECKED_NEWS, hard: false }], outside: found?.outside || [] };
      }
    };
    // the whole post is about the note, whichever facts each part of it lists
    const tooLate = (own: Month): MonthProblem[] =>
      own.ideas
        .filter((idea) => trueUntil && dateOfDay(input.from, idea.day) > trueUntil)
        .flatMap((idea) => idea.posts.map((p) => ({ key: pieceKey(idea, p.platform), problem: `goes out after ${trueUntil}, the last day the note holds`, hard: true })));
    // what one post does to the balance of a month isn't its problem
    const broken = (own: Month) => [...monthProblems(own, input).filter((p) => p.hard && p.key !== 'month'), ...tooLate(own)];

    const first = await write('news');
    let own = newsMonth(first, input);
    let needs = first?.needs || '';
    let forUs = !!first?.forUs;
    trueUntil = heldUntil(first, input);
    let { doubts, outside } = await check(own);
    const wrong = [...broken(own), ...doubts.filter((d) => d.hard)];
    if (wrong.length) {
      try {
        const again = await write(
          'put right',
          `\n\n<your_post>\n${monthBlock(own, input)}\n</your_post>\n\n<problems_found>\n${problemLines(wrong)}\n</problems_found>\n\n` +
            'Your post has these problems. Return it put right, with nothing else about it changed, or return none and ask for what is missing in "needs".'
        );
        own = newsMonth(again, input);
        needs = again?.needs || '';
        forUs ||= !!again?.forUs;
        trueUntil ||= heldUntil(again, input);
        ({ doubts, outside } = await check(own, { doubts, outside }));
      } catch (e) {
        logger.error(`The owner's news stays as it was first written: ${(e as Error).message}`);
      }
    }
    // a note for us alone never becomes a post, even when one came with it
    const [idea] = forUs ? [] : withOutside(withoutPieces(own, new Set(broken(own).map((p) => p.key)), input), outside).ideas;
    return {
      idea: idea || null,
      needs: idea ? '' : cutTo(needs.trim(), 400),
      forUs,
      trueUntil,
      clashes: clashesIn(month, first?.clashes),
      doubts: idea ? doubts : [],
      usages: spend.usages,
      checkUsages: spend.checkUsages,
    };
  }

  // The drawings alone, for a month that is already written.
  async draw(written: Month, input: MonthMakerInput): Promise<MonthMakerOutput> {
    const begun = this.begin(input);
    const { spend, steps, unfinished } = begun;
    const month = await this.withDrawings({ ...written, drawings: [] }, input, begun);
    return { month, doubts: unfinished, dropped: [], usages: spend.usages, checkUsages: spend.checkUsages, extraCostUsd: 0, steps };
  }

  // A few drawings at a time, each lot looked at before the next is begun, so
  // one that fails or runs out of budget never takes the finished ones with it.
  // A card without its drawing is still a good card.
  private async withDrawings(month: Month, input: MonthMakerInput, { ask, note, attempt }: Begun): Promise<Month> {
    const without = 'Some of the pictures have words and no drawing this time.';
    const wanted = drawingsNamed(month);
    let drawings: Month['drawings'] = [];
    for (let n = 0; n < wanted.length; n += DRAWN_AT_ONCE) {
      const lot = await attempt(
        without,
        () => this.drawings(wanted.slice(n, n + DRAWN_AT_ONCE), { ...month, drawings }, input, ask),
        []
      );
      drawings = [...drawings, ...lot];
    }
    if (drawings.length < wanted.length) note(without);
    return { ...month, drawings };
  }

  private async drawings(
    wanted: string[],
    month: Month,
    input: MonthMakerInput,
    ask: Begun['ask']
  ): Promise<Month['drawings']> {
    const numbered = (answer: Drawn | null, i: number) =>
      (answer?.drawings || []).find((d) => d.number === i + 1)?.svg || '';
    const usable = (drawings: Month['drawings']) => {
      const missing = new Set(undrawn({ ...month, drawings }));
      return drawings.filter((d) => !missing.has(d.shows));
    };
    // the first ones show the later ones what the set looks like
    const set = month.drawings.slice(0, 2).map((d) => `${escapeText(d.shows)}\n${d.svg}`);

    const drawn = await ask<Drawn>(
      'draw',
      DRAW_PROMPT,
      `The business: ${escapeText(input.facts.find((f) => f.field === 'whatTheyDo')?.value || '')}\n\n` +
        (set.length ? `Already drawn for this set, so match how they look:\n${set.join('\n')}\n\nTo draw now:\n` : '') +
        wanted.map((shows, i) => `${i + 1}. ${escapeText(shows)}`).join('\n'),
      drawSchema,
      this.drawing,
      DRAW_TOKENS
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
      const better = await ask<Drawn>('look', DRAW_PROMPT, content, drawSchema, { model: this.model, effort: 'medium' }, DRAW_TOKENS);
      const again = usable(wanted.map((shows, i) => ({ shows, svg: numbered(better, i) })));
      return usable(first.map((d) => again.find((x) => x.shows === d.shows) || d));
    } catch (e) {
      logger.error(`The drawings stay as they first came out: ${(e as Error).message}`);
      return usable(first);
    }
  }
}
