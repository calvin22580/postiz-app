// OURS: a deterministic stand-in for the AI, for when no key is set (local
// development, tests, demos). It lays the demo caption writer's ideas over
// four weeks and adds no facts of its own, so the month passes the same
// checks. The app is to label months made with it as demos.
import {
  CaptionFact,
  CaptionPlatform,
  isCaptionPlatform,
  longDate,
  POSTING_DAYS,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';
import { dateOfDay, MONTH_DAYS, MONTH_IDEAS, MONTH_SHAPES, MONTH_TIMES, monthPlatform, pieceKey, videosFor } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { monthProblems, readMonth, withoutPieces } from '@gitroom/nestjs-libraries/ours/month/month.check';
import {
  MonthMaker,
  MonthMakerInput,
  MonthMakerOutput,
  MonthNewsInput,
  MonthNewsOutput,
  MonthNewsWriter,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';

// the weekdays used in each of the four weeks: fourteen ideas in all
const WEEKS = [
  [0, 1, 3, 4],
  [0, 2, 4],
  [0, 1, 3, 4],
  [0, 2, 4],
];

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// "12 January", "12th January" and "12 January 2027", as longDate writes them
const DATE = /\b(\d{1,2})(?:st|nd|rd|th)? (January|February|March|April|May|June|July|August|September|October|November|December)\b(?: (\d{4})\b)?/i;

export class DemoMonthMaker implements MonthMaker, MonthNewsWriter {
  readonly name = 'demo' as const;
  private _writer = new DemoCaptionWriter();

  // The owner's own words, as they typed them, and the posts on the day they
  // say they are closed: the date they give, or else the next such weekday.
  async addNews(input: MonthNewsInput): Promise<MonthNewsOutput> {
    const { id, news, month, earliest } = input;
    const said = news.value.replace(/^[^:]*: /, '');
    const words = said.split(/(?<=[.!?])\s+/)[0];
    const fits = words.length <= 60;
    const { ideas } = readMonth(
      {
        ...month,
        ideas: [{
          id, ...earliest, kind: 'people', shape: 'plain', title: fits ? words.replace(/\.$/, '') : 'Your news', format: fits ? 'picture' : 'text', factIds: [news.id],
          angle: 'Demo idea: your news', picture: { words },
          posts: input.platforms.map((platform) => ({ platform, text: said, factIds: [news.id] })),
        }],
      },
      input
    );
    // "closed on Tuesday, back on 13 January" isn't about the 13th
    const [, closed] = said.match(/\b(?:closed|shut)\b(.*?)(?:[,.;]|\b(?:back|open)|$)/i) || [];
    const weekday = closed !== undefined ? WEEKDAYS.findIndex((name) => said.toLowerCase().includes(name.toLowerCase())) : -1;
    const next = weekday < 0 ? -1 : earliest.day + ((weekday - (earliest.day % 7) + 7) % 7);
    const [, date, monthName, year] = closed?.match(DATE) || [];
    // the months can run into the next one, which is written too
    const day = date
      ? [...Array(MONTH_DAYS * 2).keys()].find((d) => d >= earliest.day && longDate(dateOfDay(input.from, d)).toLowerCase().includes(` ${Number(date)} ${monthName.toLowerCase()} ${year || ''}`)) ?? -1
      : next;
    return {
      idea: ideas.find((idea) => idea.posts.length) || null,
      needs: '',
      forUs: false,
      trueUntil: '',
      clashes: month.ideas
        .filter((idea) => idea.day === day)
        .flatMap((idea) => idea.posts.map((p) => ({ key: pieceKey(idea, p.platform), why: `It goes out on ${WEEKDAYS[day % 7]}, when you’re closed.` }))),
      doubts: [],
      usages: [],
      checkUsages: [],
    };
  }

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const videos = videosFor(input.platforms);
    // a video-only channel borrows Facebook's voice
    const written = [...new Set([...input.platforms.filter(isCaptionPlatform), 'facebook' as CaptionPlatform])];
    const ideas: Record<string, unknown>[] = [];
    const name = input.facts.find((f) => f.field === 'businessName')?.value || 'this business';
    for (const [week, days] of WEEKS.entries()) {
      const { raw } = await this._writer.write({
        // a UK date, or a fact that ends, that this week's posts would go out
        // after is left alone
        facts: input.facts.filter((f) => [f.date, f.trueUntil].every((day) => !day || day >= dateOfDay(input.from, week * 7 + POSTING_DAYS.length - 1))) as CaptionFact[],
        tone: input.tone,
        days: [...POSTING_DAYS],
        dates: POSTING_DAYS.map((_, d) => dateOfDay(input.from, week * 7 + d)),
        platforms: written,
      });
      for (const day of days) {
        const post = raw.posts?.find((p) => p.day === day);
        if (!post) continue;
        const caption = (platform: string) => post.captions?.find((c) => c.platform === platform);
        const isVideo = (ideas.length % 2 === 1 || videos > MONTH_IDEAS / 2) && ideas.filter((i) => i.format === 'video').length < videos;
        const factIds = post.captions?.[0]?.factIds || [];
        const values = input.facts.filter((f) => factIds.includes(f.id)).map((f) => f.value);
        const title = post.theme || '';
        // the owner's photos, one each, on the first pictures
        const photo = input.photos?.[ideas.filter((i) => i.format === 'picture').length];
        ideas.push({
          day: week * 7 + day,
          kind: 'service',
          shape: MONTH_SHAPES[ideas.length % MONTH_SHAPES.length].key,
          time: MONTH_TIMES[ideas.length % MONTH_TIMES.length].key,
          title,
          angle: `Demo idea: ${title}`,
          format: isVideo ? 'video' : 'picture',
          factIds,
          picture: { words: title.length <= 60 ? title : '', points: [], ordered: false, art: '', photoId: photo?.id || '' },
          scenes: [title, ...values, ...values, title].slice(0, 4).map((words) => ({
            seconds: Math.min(8, Math.max(3, Math.ceil(words.split(/\s+/).length / 3))),
            words,
          })),
          posts: input.platforms.map((platform) => ({
            platform,
            // a channel with room for little more than a title gets one
            text: caption(platform)?.text || (monthPlatform(platform)!.maxLength < 200 ? `${title} at ${name}` : caption('facebook')?.text),
            factIds: caption(platform)?.factIds || factIds,
          })),
        });
      }
    }
    const month = readMonth({ voice: [input.tone], ideas, questions: [] }, input);
    const dropped = monthProblems(month, input).filter((p) => p.hard);
    return {
      month: withoutPieces(month, new Set(dropped.map((p) => p.key)), input),
      doubts: [],
      dropped,
      usages: [],
      checkUsages: [],
      extraCostUsd: 0,
      steps: [{ name: 'demo', seconds: 0 }],
    };
  }
}
