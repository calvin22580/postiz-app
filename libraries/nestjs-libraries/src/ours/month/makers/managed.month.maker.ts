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
import { MONTH_DAYS, MONTH_FOLLOWED, MONTH_FORMATS, MONTH_HELD, MONTH_KINDS, MONTH_QUESTIONS, MONTH_SHAPES, MONTH_TIMES } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { doubtsLeft, monthProblems, readMonth, withoutPieces, withOutside } from '@gitroom/nestjs-libraries/ours/month/month.check';
import {
  monthCheckModel,
  MonthMaker,
  MonthMakerError,
  MonthMakerInput,
  MonthMakerOutput,
  monthModel,
  NOT_WRITTEN,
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
import { checkMonth, MonthChecked, MonthSpend, NOT_CHECKED, priced } from '@gitroom/nestjs-libraries/ours/month/checkers/anthropic.month.checker';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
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
// kept back from the session's budget: the request that crosses a budget still
// finishes, and then the Checker reads the month
const KEPT_BACK_USD = 1;
const TITLE = 'Hands-off month';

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
  "followedFor": "${MONTH_FOLLOWED.map((f) => f.key).join(' | ')}",
  "voice": ["six to eight short notes on how this business sounds, exact enough to imitate"],
  "ideas": [{
    "id": "i01", "day": 0, "time": "${MONTH_TIMES.map((t) => t.key).join(' | ')}", "like": 0, "kind": "${MONTH_KINDS.map((k) => k.key).join(' | ')}", "shape": "${MONTH_SHAPES.map((s) => s.key).join(' | ')}", "title": "short label",
    "angle": "the point it makes and why this customer cares",
    "gives": "what the reader comes away with, in a few words; empty when it is only good company",
    "format": "${MONTH_FORMATS.join(' | ')}",
    "platforms": ["the keys of the channels it goes to"],
    "factIds": ["ids of the facts it uses, the leading one first; a tip lists the thing here that it starts from; empty for pure good company"],
    "advice": "the general advice it gives that no fact says, in full, or empty",
    "photoWish": "one easy photo that would make it better, or empty",
    "picture": { "words": "", "points": [], "ordered": false, "art": "", "photoId": "" },
    "scenes": [{ "seconds": 3, "words": "", "points": [], "ordered": false, "art": "", "photoId": "" }],
    "posts": [{ "platform": "the channel's key", "text": "the post exactly as it goes out", "factIds": ["ids"] }]
  }],
  "drawings": [{ "shows": "an \"art\" text, word for word", "svg": "<g>…</g>" }],
  "held": [{ "what": "up to ${MONTH_HELD}, the ones worth most first: something a note, a fact, an earlier post or a post turned down before told you that you couldn't use, in a few words the owner will recognise", "needs": "the one thing it is waiting for, as a question answerable in a sentence or a photo" }],
  "questions": ["up to ${MONTH_QUESTIONS} other things only the owner knows: first the thing their page lives on that changes every week, then when they are open over a bank holiday or Christmas that is near, if no fact says, then what would make next month better"]
}

"like" is the number of the earlier post the idea is typed like, or 0 when there are none. "picture" is only for picture ideas and "scenes" only for videos. Every "art" text needs its drawing. "day" counts from 0 to ${MONTH_DAYS - 1}. A video can go to every channel, a picture to every channel that isn't videos only, and words to those that don't need a picture. Leave a channel out where the idea wouldn't be good in its own right, but give each channel that takes pictures at least ten. Something small that happened to the owner goes to one channel only.`;

// What the grader marks. Each line can be judged from the file and the brief.
export const PRODUCER_RUBRIC = `# A month of posts the owner approves without changing a word

Judge /mnt/session/outputs/${RESULT} against ${UPLOADS}/brief.md.

## True
- Every statement about the business, in posts, on pictures and in videos, is supported by a fact in the brief that says the same thing, no wider and no stronger, with the words that limit it still there. No job, customer, opinion, preference, price or offer is made up, and nothing the owner said for us alone is repeated.
- General advice is what practically everyone in the trade would say, harmless to follow, never different in two posts, and listed in the idea's "advice".
- No price leaves VAT off: it is in "held", with what is needed.
- UK dates are right, used on or before the day, and never suggest the business does something special for them.
- Nothing in it, photos included, would point to a customer who hasn't agreed.
- A warning that could save a customer a wasted trip is in the posts where it matters, worded so that it holds either way ("while the card machine is down"), even when the owner has still to say whether it goes on.

## Complete
- It has the number of ideas and videos the brief asks for, on different days, with a post for every channel each idea goes to.
- Running the checker on it prints nothing marked "must be put right".

## Worth following
- At least four in five posts could go out unchanged. Name any post that couldn't, and say why.
- One or two posts are ones people would send to a friend, that only a page in this place and this trade could make.
- What people want from it at this time of year, and what it is best known for, is in the month, and at least five ideas are ones only this business could post. No more than four ideas are advice (five when people follow for help), never two in a row. The others sell, announce, ask something, or are good company: talk about the trade, the place or the season that a follower would enjoy. No more than one idea is about hours or how to book (a last day to order isn't one), and one about something it doesn't do.
- It could only be these four weeks. Each week has at least one post about what this business's customers are doing, buying or worrying about just then, and the biggest date coming up is there more than once if it touches them. Nothing is out of season.
- When the brief has news from the owner (facts with a first-usable-on day), what happened is told on that day or the next, in their own words with one thing the note didn't have (unless the note is a whole post already), once when it is small and on every channel when people will want to know, and again on the day something in it happens. What it only sells or announces gets one plain post and a reminder before its last day. Every detail in every note is in a post or in "held", which says plainly what each one is waiting for. No "today" or "this week" from it has gone stale, no name is signed under words that person didn't write (unless a fact says that is how every post is signed), and no post contradicts it.
- Nothing is announced without the day, place or link people need, and nothing says to ring when nobody is in.
- A customer who did exactly what each post says would be safe, would turn up at the right time, and would hear the same thing from every post.
- Its "followedFor" is right, and the posts live up to it. When people follow for help, the words of a post carry the useful part in full, and only two or three are a single line (a channel for videos alone gets less). At least five ideas are about what the business does or sells, with the price and how to get it when the facts give them, about four are worth having for a reader who buys nothing, and at least four more have life in them: the people the brief names, local words, what people always ask in this trade (never as something a customer said), a joke of the trade (none where people come with something serious, such as a will, a funeral or their health). When they follow for company, posts are short, at least five ideas say one thing and stop, and about five give people something to do.
- At least eight ideas give the reader something to try, answer, book or look forward to, and it is in the words of the post. A headline is answered in the same post, unless the picture finishes a joke, and no caption is a Headline Typed Like This. A last day to order or book, and any hours over a holiday, have a post of their own early enough to act on, and are mentioned again when nearly here. Nothing else comes back without something new in it, or more than twice on a channel.
- Nothing repeats a post that was turned down before, or its mistake, and one that was turned down for want of a photo, a date or an answer is still held until the brief has it. When the brief lists posts that were liked, at least three ideas do what made those good, with something else.
- A post that sells says how to buy, book or visit. No more than one in three on a channel gives a phone number, link or address, unless the business's own posts do it more or the way to reach it has just changed.
- No post about the business could belong to a competitor just by changing the name, and each tip starts from a dish, a job, a part, a product or a person in the brief.
- Read straight down one channel: no pattern shows. Posts open, turn and stop in different ways. Most don't end on a joke, a question or a neat line, no more than one in four ends with a question, no more than one post in the month asks which side people are on, and the line about the business isn't always the last one.
- On each channel at least a third of the posts are completely plain, with no joke, neat image or clever turn. A closing time, "tonight" and a last line that starts "One for" aren't on post after post, unless its own posts do that. No more than about one post in four opens with a line on its own and then a gap, and few first lines are built on no, not, nothing or nobody, or start with "if".
- First lines start on something concrete. Each post names its subject, makes sense to people who never play its video, and doesn't retell it. On a channel for videos alone the words are one line somebody would say, making the video's own point: not a title, and not a spare fact about something else.
- It reads as someone who works there, not as the website: no service lists, price lists or brochure wording, and whole sentences unless its own posts are in notes. Each post has one purpose: no tip ends by selling something else.
- Each channel's version of an idea is its own, not a trimmed copy.
- Every picture and video belongs to its own post: neither says or shows something the other contradicts.
- Posts stop when they have said it, and none explains itself in a second sentence ("That's the salt.") or gives a limit a sentence of its own. A last line that only rounds off, sums up or winks counts against the month, and so do the same details (a list of places, the full opening hours) in post after post.
- It doesn't sound like a writer with many clients: no dry narrator, no cast of "somebody" and "everybody", and few sentences joined with "so".
- Nothing reads as written by a machine: no em dashes, stock marketing phrases, questions answered straight away, or neat morals.
- The voice stays the same from the first week to the last. If the brief has earlier posts, a regular reader would believe the same person typed these: about as many emoji, exclamation marks and hashtags as the counts in the brief say, neither tidier nor louder. A habit those posts show doesn't count as a fault above, apart from headlines.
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
        // nobody is there to answer when it asks before using one
        default_config: { enabled: false, permission_policy: { type: 'always_allow' } },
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
  agentId: string;
  environmentId: string;
  // month.check.ts bundled as a program (ours/eval/month/check.ts)
  checkScript: string;
  budgetUsd: number;
  // how often the grader may send it back
  iterations?: number;
  // the finished session's events, for looking into how it worked
  onEvents?: (sessionId: string, events: unknown[]) => void;
  // what it handed in, before anything reads it
  onResult?: (sessionId: string, text: string) => void;
  // sessions hold the business's facts and are kept until deleted
  keepSession?: boolean;
}

type SessionEvent = Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;

// What one month has at Anthropic while it is being written.
interface OpenMonth {
  uploads: string[];
  // the one on its way there
  upload?: Promise<string>;
  session?: Promise<{ id: string }>;
}

export class ManagedMonthMaker implements MonthMaker {
  readonly name = 'managed' as const;
  private _logger = new Logger(ManagedMonthMaker.name);
  private _open = new Set<OpenMonth>();
  private _stopped = false;

  constructor(
    private _options: ManagedMonthOptions,
    private _client: Pick<Anthropic, 'beta'> = new Anthropic(),
    readonly checkModel = monthCheckModel()
  ) {}

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const { agentId, environmentId, checkScript, budgetUsd, iterations = 3, onEvents, onResult, keepSession } = this._options;
    const started = Date.now();
    const spend: MonthSpend = { usages: [], checkUsages: [] };
    const open: OpenMonth = { uploads: [] };
    let sessionId = '';
    let raw: unknown = null;
    let unread = false;
    let ended = '';
    let extraCostUsd = 0;
    const failed = (message: string) => new MonthMakerError(message, spend.usages, spend.checkUsages, extraCostUsd, NOT_WRITTEN);
    try {
      this._open.add(open);
      const goOn = () => {
        if (this._stopped) throw new MonthMakerError('Stopped before the session was made.', [], [], 0, NOT_WRITTEN);
      };
      const mount = async (name: string, content: string) => {
        const file = await toFile(Buffer.from(content), name);
        goOn();
        open.upload = this._client.beta.files.upload({ file }).then(({ id }) => {
          open.uploads.push(id);
          return id;
        });
        return { type: 'file' as const, file_id: await open.upload, mount_path: `/${name}` };
      };
      const resources = [
        await mount('brief.md', `${businessBlock(input)}${channelsBlock(input)}\n\n${planBrief(input)}\n`),
        await mount(
          'rules.json',
          JSON.stringify({ facts: input.facts, photos: input.photos, pastPosts: input.pastPosts, refused: input.refused, liked: input.liked, platforms: input.platforms, from: input.from, colour: input.colour })
        ),
        await mount('check.cjs', checkScript),
      ];
      goOn();
      open.session = this.create({
        agent: agentId,
        environment_id: environmentId,
        title: TITLE,
        budget: { type: 'limit', max_list_cost: { amount: String(Math.round(Math.max(0.01, budgetUsd - KEPT_BACK_USD) * 100)), currency: 'USD' } },
        resources,
        initial_events: [
          {
            type: 'user.define_outcome',
            description: `Write the month described in ${UPLOADS}/brief.md and hand it in as /mnt/session/outputs/${RESULT}.`,
            rubric: { type: 'text', content: PRODUCER_RUBRIC },
            max_iterations: iterations,
          },
        ],
      });
      sessionId = (await open.session).id;
      this._logger.log(`Session ${sessionId} started`);
      ended = (await this.finished(sessionId)) || 'it took too long and was stopped';
    } catch (e) {
      // once there is a session, what it wrote is read whatever went wrong
      if (!(e instanceof Anthropic.AnthropicError) && !sessionId) throw e;
      const status = (e instanceof Anthropic.APIError && e.status) || 'network';
      this._logger.error(`Managed month failed (${status}): ${(e as Error).message}`);
      ended = `The AI service returned an error (${status}). Please try again.`;
    } finally {
      // whatever happened, the session is stopped, what it wrote and what it
      // cost are read, and nothing about the business stays behind
      if (sessionId) {
        const stopped = await this.stop(sessionId);
        try {
          const text = await this.result(sessionId);
          if (text) onResult?.(sessionId, text);
          raw = text && JSON.parse(text);
        } catch (e) {
          // a month that was paid for isn't thrown away because we can't read it
          unread = true;
          ended = `${ended}; what it wrote couldn't be read (${(e as Error).message}), so session ${sessionId} is kept: delete it by hand`;
        }
        const cost = await this.cost(sessionId, stopped, onEvents);
        spend.usages.push(...cost.usages);
        extraCostUsd = cost.extraCostUsd;
        ended = [ended, `graded: ${cost.grades || 'no'}`].filter(Boolean).join('; ');
      }
      if (!keepSession && !unread) await this.forget(sessionId, open.uploads);
      this._open.delete(open);
    }
    if (!raw) throw failed(`There is no month: ${ended}`);

    let month = readMonth(raw, input);
    const writing = Math.round((Date.now() - started) / 1000);
    let found: MonthChecked;
    // the Checker gets what is left; if that is too little, the month says so
    spend.budgetUsd = Math.max(0, budgetUsd - extraCostUsd);
    try {
      found = await checkMonth(this._client, spend, this.checkModel, input, month);
    } catch (e) {
      if (!(e instanceof MonthMakerError)) throw e;
      found = { doubts: [{ key: 'month', problem: NOT_CHECKED, hard: false }], outside: [] };
    }
    const dropped = monthProblems(month, input).filter((p) => p.hard);
    const gone = new Set(dropped.map((p) => p.key));
    month = withOutside(withoutPieces(month, gone, input), found.outside.filter((o) => !gone.has(o.key)));
    if (!month.ideas.length) throw failed('Nothing in this month could be used. Please try again.');
    this._logger.log(`Session ${sessionId}: ${ended}`);
    return {
      month,
      doubts: doubtsLeft(month, gone, found.doubts, found.outside),
      dropped,
      usages: spend.usages,
      checkUsages: spend.checkUsages,
      extraCostUsd,
      steps: [
        { name: 'session', seconds: writing, note: `${ended}; session ${sessionId}` },
        { name: 'check', seconds: Math.round((Date.now() - started) / 1000) - writing },
      ],
    };
  }

  // For whoever has to stop halfway: ends every session and deletes it, so that
  // it doesn't go on spending or keep the business's facts. One that is only
  // just being made is waited for, because it would start all the same, and so
  // is a file on its way there. It writes no other month after that.
  async abandon() {
    this._stopped = true;
    for (const { upload, session, uploads } of [...this._open]) {
      await Promise.resolve(upload).catch((e: Error) => this._logger.error(e.message));
      const sessionId = await Promise.resolve(session).then((s) => s?.id || '', (e: Error) => {
        this._logger.error(e.message);
        return '';
      });
      if (sessionId) await this.stop(sessionId);
      await this.forget(sessionId, uploads);
    }
  }

  // Asked once only: a second try after a lost reply would start, and pay for,
  // a second session.
  private async create(params: Anthropic.Beta.SessionCreateParams) {
    try {
      return await this._client.beta.sessions.create(params, { maxRetries: 0 });
    } catch (e) {
      if (e instanceof Anthropic.APIError && e.status && e.status < 500) throw e;
      throw new MonthMakerError(
        `We don't know whether a session started. Look for "${TITLE}" in the Claude Console, and stop and delete it there.`,
        [],
        [],
        this._options.budgetUsd,
        NOT_WRITTEN
      );
    }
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
        if (++misses === MAX_MISSES) throw e;
      }
    }
    return '';
  }

  private async events(sessionId: string) {
    const events: SessionEvent[] = [];
    for await (const event of this._client.beta.sessions.events.list(sessionId)) events.push(event);
    return events;
  }

  // A session that is still running can't be deleted and goes on spending. Says
  // whether it has stopped.
  private async stop(sessionId: string): Promise<boolean> {
    try {
      const { status } = await this._client.beta.sessions.retrieve(sessionId);
      if (status === 'idle' || status === 'terminated') return true;
      await this._client.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
      if (await this.finished(sessionId, STOP_MS)) return true;
      throw new Error('it is still running');
    } catch (e) {
      this._logger.error(`Could not stop session ${sessionId}: ${(e as Error).message}. Stop and delete it in the Claude Console.`);
      return false;
    }
  }

  // What the session cost: its calls and its grader's as tokens, and the rest
  // of what Anthropic charges for it (running time) on its own.
  private async cost(sessionId: string, stopped: boolean, onEvents?: ManagedMonthOptions['onEvents']) {
    const usages: AiCallUsage[] = [];
    try {
      const { usage, agent } = await this._client.beta.sessions.retrieve(sessionId);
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
      const tokens = usages.reduce((sum, u) => sum + priced(u.model, u), 0);
      // one that is still running may yet spend the rest of its budget
      const total = Math.max(Number(usage.list_cost?.amount || 0) / 100, stopped ? 0 : this._options.budgetUsd);
      return {
        usages,
        extraCostUsd: Math.max(0, total - tokens),
        // every verdict in turn. The session itself keeps only the latest, which
        // is still "pending" when the budget ran out before the next one
        grades: events.flatMap((e) => (e.type === 'span.outcome_evaluation_end' ? [e.result] : [])).join(', '),
      };
    } catch (e) {
      // about the most it can have cost
      this._logger.error(`Could not read what session ${sessionId} cost: ${(e as Error).message}`);
      return { usages: [], extraCostUsd: this._options.budgetUsd, grades: '' };
    }
  }

  // The text of what it handed in, or nothing when it handed in nothing.
  // Output files are listed a moment after the session stops.
  private async result(sessionId: string) {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const { data } = await this._client.beta.files.list({ scope_id: sessionId, betas: [BETA] });
        const [file] = data
          .filter((f) => f.downloadable && f.filename.endsWith(RESULT))
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        if (file) return await (await this._client.beta.files.download(file.id)).text();
      } catch (e) {
        // a download can break off like anything else
        if (attempt === 5) throw e;
      }
      await timer(3000);
    }
    return '';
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
