// OURS: writes a hands-off month in one Managed Agents session. The agent
// gets the same facts, rules and notes on writing as our own steps, a sandbox
// with no internet, and our own checks as a program it can run. It decides how
// to work. An outcome with a rubric makes a separate grader send it back until
// the month is good enough, and a budget stops it spending more than we allow.
// It has no tool that can approve, schedule or publish: it can only hand in a
// file, which our code checks again like any other maker's month.
// Docs: https://platform.claude.com/docs/en/managed-agents/overview
import Anthropic, { toFile } from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { MONTH_DAYS, MONTH_FORMATS, MONTH_KINDS, MONTH_SHAPES } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthProblem, monthProblems, readMonth, withoutPieces } from '@gitroom/nestjs-libraries/ours/month/month.check';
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
  CRAFT,
  DRAWING,
  PICTURES,
  planBrief,
  TRUTH,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.prompts';
import { checkMonth, MonthSpend } from '@gitroom/nestjs-libraries/ours/month/makers/anthropic.month.maker';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { timer } from '@gitroom/helpers/utils/timer';

const BETA = 'managed-agents-2026-04-01';
const UPLOADS = '/mnt/session/uploads';
const RESULT = 'month.json';
const POLL_MS = 10_000;
const MAX_WAIT_MS = 60 * 60_000;
// how many times in a row asking after a session may fail
const MAX_MISSES = 10;
// how long a session gets to stop once it is told to
const STOP_MS = 2 * 60_000;
// kept back from the session for the Checker's read of its month
const CHECK_USD = 0.25;

export const PRODUCER_PROMPT = `You are the head of marketing for a small UK business, and you hand in a finished month of social media posts. The owner approves the whole month with one press, so it has to be ready to go out as it is. You work alone: nobody answers questions while you work.

${TRUTH}

${CRAFT}

${PICTURES}

# The drawings

${DRAWING}

# How you work

- Read ${UPLOADS}/brief.md first. It has the facts, the channels and the month.
- Write the month to /mnt/session/outputs/${RESULT}, in the shape below. Edit that file as you improve it rather than writing it out again. Write with your eye on the reader and don't count as you go: the check counts shapes, openings, endings, questions, prices and contact details for you.
- Run \`node ${UPLOADS}/check.cjs /mnt/session/outputs/${RESULT}\` whenever you have changed it. It runs the business's own rules. Everything it marks "must be put right" would be thrown away, so fix all of those. The other lines are things to weigh. It can't tell whether a post is any good, so a clean check is where your own reading starts.
- When the draft is complete, put it down and read it as a follower would, in order. Then rewrite the posts you would scroll past, the ones that could be any business's, and the ones that sound like a machine. Check every claim against the facts one last time.
- Make the drawings last. The check puts them all on one page and gives you the command that turns it into a picture. Look at it as a stranger would, before you read what each was meant to be: about half of first drawings turn out to look like something else. Redraw those and look again. It also lays out every card and video scene roughly as people will see them: read those too, for words and drawings that don't belong together and videos that don't make sense.
- There is no internet, and you don't need any other tool or file.

# The shape of ${RESULT}

{
  "voice": ["six to eight short notes on how this business sounds, exact enough to imitate"],
  "ideas": [{
    "id": "i01", "day": 0, "kind": "${MONTH_KINDS.map((k) => k.key).join(' | ')}", "shape": "${MONTH_SHAPES.map((s) => s.key).join(' | ')}", "title": "short label",
    "angle": "the point it makes and why this customer cares",
    "format": "${MONTH_FORMATS.join(' | ')}",
    "factIds": ["ids of the facts it uses, the leading one first; empty for pure advice or good company"],
    "advice": "the general advice it relies on, or empty",
    "photoWish": "one easy photo that would make it better, or empty",
    "picture": { "words": "", "points": [], "ordered": false, "art": "", "photoId": "" },
    "scenes": [{ "seconds": 3, "words": "", "points": [], "ordered": false, "art": "", "photoId": "" }],
    "posts": [{ "platform": "the channel's key", "text": "the post exactly as it goes out", "factIds": ["ids"] }]
  }],
  "drawings": [{ "shows": "an \"art\" text, word for word", "svg": "<g>…</g>" }],
  "questions": ["up to three things only the owner knows that would make next month better"]
}

"picture" is only for picture ideas and "scenes" only for videos. Every "art" text needs its drawing. "day" counts from 0 to ${MONTH_DAYS - 1}. A video goes to every channel. Pictures go to every channel that isn't videos only, and so do words, except where the channel needs a picture.`;

// What the grader marks. Each line can be judged from the file and the brief.
export const PRODUCER_RUBRIC = `# A month of posts the owner approves without changing a word

Judge /mnt/session/outputs/${RESULT} against ${UPLOADS}/brief.md.

## True
- Every statement about the business, in posts, on pictures and in videos, is supported by a fact in the brief that says the same thing, no wider and no stronger. No job, customer, opinion, price or offer is made up.
- General advice is sound, ordinary trade advice and harmless to follow, and is listed in the idea's "advice".
- UK dates are right, used on or before the day, and never suggest the business does something special for them.
- Nothing in it, photos included, would point to a customer who hasn't agreed.

## Complete
- It has the number of ideas and videos the brief asks for, on different days, with a post for every channel each idea goes to.
- Running the checker on it prints nothing marked "must be put right".

## Worth following
- At least four in five posts could go out unchanged. Name any post that couldn't, and say why.
- Everything it sells or is proud of in the brief is in the month, as far as it fits, and at least five ideas are ones only this business could post. The month is also good company: about a third of it is advice people can use, and about four ideas are talk about the trade, the place or the season that a follower would enjoy. No more than one idea is about hours or how to book, and one about something it doesn't do.
- Any news in the brief is told soon after its first usable day, as the owner told it, and no post contradicts it.
- A customer who did exactly what each post says would be safe, would turn up at the right time, and would hear the same thing from every post.
- A post that sells says how to buy, book or visit. The others don't have it stuck on the end.
- No post about the business could belong to a competitor just by changing the name.
- Read straight down one channel: no pattern shows. Posts open, turn and stop in different ways. Most don't end on a joke, a question or a neat line, no more than one in four ends with a question, and the line about the business isn't always the last one.
- On each channel at least a third of the posts are completely plain, with no joke, neat image or clever turn. No more than about one post in four opens with a line on its own and then a gap, and few first lines are built on no, not, nothing or nobody.
- First lines start on something concrete. Each post names its subject, makes sense without its picture or video, and adds to it instead of retelling it.
- It reads as someone who works there, not as the website: no service lists, price lists or brochure wording.
- Each channel's version of an idea is its own, not a trimmed copy.
- Nothing reads as written by a machine: no em dashes, stock marketing phrases, questions answered straight away, or neat morals.
- The voice stays the same from the first week to the last. If the brief has earlier posts, a regular reader would believe the same person wrote these.
- Every video makes sense with the sound off, and its first scene gives a reason to stay.
- Every drawing named on a card is there, and is recognisable as what it says it shows.

## No work for the owner
- No idea depends on a photo, an answer or filming from the owner.`;

export const producerAgent = (model = monthModel()) =>
  ({
    name: 'Kanosena month producer',
    model: { id: model, effort: 'high' },
    system: PRODUCER_PROMPT,
    tools: [
      {
        type: 'agent_toolset_20260401',
        default_config: { enabled: false },
        configs: [
          { name: 'bash', enabled: true },
          { name: 'read', enabled: true },
          { name: 'write', enabled: true },
          { name: 'edit', enabled: true },
        ],
      },
    ],
    // one agent does the work: helpers would multiply the cost
    multiagent: {
      type: 'multiagent_20261001',
      subagents: { type: 'disabled' },
      workflows: { type: 'disabled' },
    },
  }) satisfies Anthropic.Beta.AgentCreateParams;

export const producerEnvironment = {
  name: 'Kanosena month producer (no internet)',
  config: { type: 'cloud', networking: { type: 'limited' } },
} satisfies Anthropic.Beta.EnvironmentCreateParams;

export interface ManagedMonthOptions {
  // made once with producerAgent() and producerEnvironment, then reused
  agent: { id: string; version?: number };
  environmentId: string;
  // month.check.ts bundled as a program (ours/eval/month/check.ts)
  checkScript: string;
  budgetUsd: number;
  // how often the grader may send it back
  iterations?: number;
  // the finished session's events, for looking into how it worked
  onEvents?: (sessionId: string, events: unknown[]) => void;
  // sessions hold the business's facts and are kept until deleted
  keepSession?: boolean;
}

type SessionEvent = Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;

export class ManagedMonthMaker implements MonthMaker {
  readonly name = 'managed' as const;
  private _logger = new Logger(ManagedMonthMaker.name);

  constructor(
    private _options: ManagedMonthOptions,
    private _client: Pick<Anthropic, 'beta'> = new Anthropic(),
    readonly checkModel = monthCheckModel()
  ) {}

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const { agent, environmentId, checkScript, budgetUsd, iterations = 3, onEvents, keepSession } = this._options;
    const started = Date.now();
    const spend: MonthSpend = { usages: [], checkUsages: [] };
    const uploads: string[] = [];
    let sessionId = '';
    let raw: unknown;
    let ended = '';
    let extraCostUsd = 0;
    const failed = (message: string) => new MonthMakerError(message, spend.usages, spend.checkUsages, extraCostUsd);
    try {
      const mount = async (name: string, content: string) => {
        const { id } = await this._client.beta.files.upload({ file: await toFile(Buffer.from(content), name) });
        uploads.push(id);
        return { type: 'file' as const, file_id: id, mount_path: `/${name}` };
      };
      const session = await this._client.beta.sessions.create({
        agent: agent.version ? { type: 'agent', id: agent.id, version: agent.version } : agent.id,
        environment_id: environmentId,
        title: 'Hands-off month',
        budget: { type: 'limit', max_list_cost: { amount: String(Math.round((budgetUsd - CHECK_USD) * 100)), currency: 'USD' } },
        resources: [
          await mount('brief.md', `${businessBlock(input)}${channelsBlock(input)}\n\n${planBrief(input)}\n`),
          await mount(
            'rules.json',
            JSON.stringify({ facts: input.facts, photos: input.photos, platforms: input.platforms, from: input.from, colour: input.colour })
          ),
          await mount('check.cjs', checkScript),
        ],
        initial_events: [
          {
            type: 'user.define_outcome',
            description: `Write the month described in ${UPLOADS}/brief.md and hand it in as /mnt/session/outputs/${RESULT}.`,
            rubric: { type: 'text', content: PRODUCER_RUBRIC },
            max_iterations: iterations,
          },
        ],
      });
      sessionId = session.id;
      ended = await this.finished(sessionId);
      raw = await this.result(sessionId);
    } catch (e) {
      if (!(e instanceof Anthropic.AnthropicError)) throw e;
      const status = (e instanceof Anthropic.APIError && e.status) || 'network';
      this._logger.error(`Managed month failed (${status}): ${e.message}`);
      ended = `The AI service returned an error (${status}). Please try again.`;
    } finally {
      // whatever happened, the session is stopped, its cost is read, and
      // nothing about the business stays behind
      if (sessionId) {
        await this.stop(sessionId);
        const cost = await this.cost(sessionId, onEvents);
        spend.usages.push(...cost.usages);
        extraCostUsd = cost.extraCostUsd;
        ended = [ended, cost.grades && `graded: ${cost.grades}`].filter(Boolean).join('; ');
      }
      if (!keepSession) await this.forget(sessionId, uploads);
    }
    if (!raw) throw failed(`There is no month: ${ended}`);

    let month = readMonth(raw, input);
    const writing = Math.round((Date.now() - started) / 1000);
    let doubts: MonthProblem[];
    try {
      doubts = await checkMonth(this._client, spend, this.checkModel, input, month);
    } catch (e) {
      if (!(e instanceof MonthMakerError)) throw e;
      doubts = [{ key: 'month', problem: 'nobody has checked this month against the facts', hard: false }];
    }
    const dropped = monthProblems(month, input).filter((p) => p.hard);
    month = withoutPieces(month, new Set(dropped.map((p) => p.key)));
    if (!month.ideas.length) throw failed('Nothing in this month could be used. Please try again.');
    this._logger.log(`Session ${sessionId}: ${ended}`);
    return {
      month,
      doubts,
      dropped,
      ...spend,
      extraCostUsd,
      steps: [
        { name: 'session', seconds: writing, note: `${ended}; session ${sessionId}` },
        { name: 'check', seconds: Math.round((Date.now() - started) / 1000) - writing },
      ],
    };
  }

  // Waits until the session stops for good, and says why it did. There are no
  // tools of ours to answer, so it never waits for us, and asking now and then
  // is enough. One question that fails doesn't end a session we pay for.
  private async finished(sessionId: string, wait = MAX_WAIT_MS) {
    const until = Date.now() + wait;
    let misses = 0;
    while (Date.now() < until) {
      await timer(POLL_MS);
      try {
        const { status } = await this._client.beta.sessions.retrieve(sessionId);
        misses = 0;
        if (status === 'terminated') return status;
        if (status !== 'idle') continue;
        const last = (await this.events(sessionId)).filter((e) => e.type === 'session.status_idle').pop();
        if (last) return last.stop_reason.type;
      } catch (e) {
        if (!(e instanceof Anthropic.AnthropicError) || ++misses === MAX_MISSES) throw e;
      }
    }
    return 'it took too long and was stopped';
  }

  private async events(sessionId: string) {
    const events: SessionEvent[] = [];
    for await (const event of this._client.beta.sessions.events.list(sessionId)) events.push(event);
    return events;
  }

  // A session that is still running can't be deleted and goes on spending.
  private async stop(sessionId: string) {
    try {
      const { status } = await this._client.beta.sessions.retrieve(sessionId);
      if (status === 'idle' || status === 'terminated') return;
      await this._client.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
      await this.finished(sessionId, STOP_MS);
    } catch (e) {
      this._logger.error(`Could not stop session ${sessionId}: ${(e as Error).message}`);
    }
  }

  // What the session cost: its calls and its grader's as tokens, and the rest
  // of what Anthropic charges for it (running time) on its own.
  private async cost(sessionId: string, onEvents?: ManagedMonthOptions['onEvents']) {
    const usages: AiCallUsage[] = [];
    try {
      const { usage, agent, outcome_evaluations } = await this._client.beta.sessions.retrieve(sessionId);
      const events = await this.events(sessionId);
      onEvents?.(sessionId, events);
      for (const event of events) {
        if (event.type !== 'span.model_request_end' && event.type !== 'span.outcome_evaluation_end') continue;
        const used = event.type === 'span.model_request_end' ? event.model_usage : event.usage;
        usages.push({
          provider: 'anthropic',
          model: agent?.model?.id || monthModel(),
          inputTokens: used.input_tokens || 0,
          outputTokens: used.output_tokens || 0,
          cacheReadTokens: used.cache_read_input_tokens || 0,
          cacheWriteTokens: used.cache_creation_input_tokens || 0,
        });
      }
      const tokens = usages.reduce((sum, u) => sum + (costUsd(u.model, u) || 0), 0);
      return {
        usages,
        extraCostUsd: Math.max(0, Number(usage.list_cost?.amount || 0) / 100 - tokens),
        grades: outcome_evaluations.map((o) => o.result).join(', '),
      };
    } catch (e) {
      // it can't have cost more than its budget
      this._logger.error(`Could not read what session ${sessionId} cost: ${(e as Error).message}`);
      return { usages: [], extraCostUsd: this._options.budgetUsd, grades: '' };
    }
  }

  // Output files are listed a moment after the session stops.
  private async result(sessionId: string) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { data } = await this._client.beta.files.list({ scope_id: sessionId, betas: [BETA] });
      const file = data.filter((f) => f.downloadable && f.filename.endsWith(RESULT)).pop();
      if (file) {
        try {
          return JSON.parse(await (await this._client.beta.files.download(file.id)).text());
        } catch {
          return null;
        }
      }
      await timer(3000);
    }
    return null;
  }

  private async forget(sessionId: string, fileIds: string[]) {
    const all = [
      ...(sessionId ? [() => this._client.beta.sessions.delete(sessionId)] : []),
      ...fileIds.map((id) => () => this._client.beta.files.delete(id)),
    ];
    for (const remove of all) {
      try {
        await remove();
      } catch (e) {
        this._logger.error(`Could not delete session ${sessionId} or one of its files: ${(e as Error).message}`);
      }
    }
  }
}
