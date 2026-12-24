// OURS: brand test, the part before the marking.
//   posts  a company's own posts, from Bluesky's open public feed
//   read   its website, with the app's own crawler
//   today  weeks of posts from today's system: the app's extractor, writer
//          and hard rules, with the app's prompts and model
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import Anthropic from '@anthropic-ai/sdk';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  captionTimezone,
  factsFromProfile,
  hasEnoughToWrite,
  isCaptionPlatform,
  POSTING_DAYS,
  toneFromProfile,
  weekPlatforms,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { AnthropicCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/anthropic.caption.writer';
import { CaptionWriterWithUsageError } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';
import { WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { normaliseWebsiteUrl } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { AnthropicProfileExtractor, ExtractionWithUsageError } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { DemoProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/demo.profile.extractor';
import { groundExtraction } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';
import { MAX_MOMENTS_PER_WEEK, momentsForWeek, momentToFact } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { DEFAULT_UK_NATION } from '@gitroom/nestjs-libraries/ours/seasonal/uk.calendar';
import { arg, assertBudget, companies, flag, has, logSpend, OwnPost, OwnPosts, Pages, PostSet, read, withoutLinks, write } from './shared';

dayjs.extend(utc);
dayjs.extend(timezone);

// the weeks compared (Mondays), and how far back older posts are read
const from = arg('from', '2026-11-23')!;
const to = arg('to', '2026-12-20')!;
const pastFrom = arg('past-from', '2026-05-01')!;
const MIN_LENGTH = 40;
const API = 'https://public.api.bsky.app/xrpc';

const get = async (method: string, params: Record<string, string>) => {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/${method}?${new URLSearchParams(params)}`);
    if (res.ok) return res.json() as Promise<any>;
    if (attempt === 4 || (res.status < 500 && res.status !== 429)) throw new Error(`${method}: ${res.status}`);
    await new Promise((r) => setTimeout(r, attempt * 5000));
  }
};

// The words of a post with its links cut out, using the places Bluesky marks
export const ownText = (record: any) => {
  const bytes = Buffer.from(String(record?.text || ''), 'utf8');
  const links = (record?.facets || [])
    .filter((f: any) => (f.features || []).some((x: any) => x.$type === 'app.bsky.richtext.facet#link'))
    .map((f: any) => f.index)
    .sort((a: any, b: any) => a.byteStart - b.byteStart);
  let text = '';
  let at = 0;
  for (const l of links) {
    const label = bytes.subarray(l.byteStart, l.byteEnd).toString('utf8');
    text += bytes.subarray(at, l.byteStart).toString('utf8');
    // a link behind ordinary words keeps its words
    if (!/^(https?:|www\.)|\.[a-z]{2,}(\/|…|\.\.\.|$)/i.test(label)) text += label;
    at = l.byteEnd;
  }
  return withoutLinks(text + bytes.subarray(at).toString('utf8'));
};

export const posts = async () => {
  for (const c of companies()) {
    if (!c.bluesky || (has('posts', `${c.slug}.json`) && !flag('again'))) continue;
    try {
      const profile = await get('app.bsky.actor.getProfile', { actor: c.bluesky });
      // the account asked not to be shown to people who aren't signed in
      if ((profile.labels || []).some((l: any) => l.val === '!no-unauthenticated')) {
        console.log(`${c.slug}: left alone, the account asks for signed-in readers only`);
        continue;
      }
      const list: OwnPost[] = [];
      let cursor = '';
      for (let page = 0; page < 12; page++) {
        const feed = await get('app.bsky.feed.getAuthorFeed', {
          actor: c.bluesky,
          filter: 'posts_no_replies',
          limit: '100',
          ...(cursor ? { cursor } : {}),
        });
        for (const item of feed.feed || []) {
          const record = item.post?.record;
          const media = String(item.post?.embed?.$type || '').replace('app.bsky.embed.', '').replace('#view', '');
          // a post about somebody else's post makes no sense on its own
          if (item.reason || record?.reply || media.startsWith('record')) continue;
          const at = dayjs(record?.createdAt).tz(captionTimezone());
          const text = ownText(record);
          if (text.length < MIN_LENGTH || list.some((p) => p.text === text)) continue;
          list.push({ uri: item.post.uri, date: at.format('YYYY-MM-DD'), time: at.format('HH:mm'), text, ...(media ? { media } : {}) });
        }
        cursor = feed.cursor;
        const oldest = feed.feed?.[feed.feed.length - 1]?.post?.record?.createdAt;
        if (!cursor || !oldest || dayjs(oldest).format('YYYY-MM-DD') < pastFrom) break;
      }
      const out: OwnPosts = {
        handle: c.bluesky,
        about: profile.description,
        followers: profile.followersCount,
        readAt: new Date().toISOString(),
        past: list.filter((p) => p.date >= pastFrom && p.date < from),
        heldOut: list.filter((p) => p.date >= from && p.date <= to),
      };
      write(out, 'posts', `${c.slug}.json`);
      console.log(`${c.slug} (${c.size}, ${profile.followersCount} followers): ${out.heldOut.length} in the weeks compared, ${out.past.length} older`);
    } catch (e) {
      console.log(`${c.slug}: no posts: ${(e as Error).message}`);
    }
  }
};

export const readSites = async () => {
  for (const c of companies()) {
    if (has('pages', `${c.slug}.json`) && !flag('again')) continue;
    try {
      const crawl = await new WebsiteCrawler().crawl(normaliseWebsiteUrl(c.website));
      write(
        { website: c.website, readAt: new Date().toISOString(), pages: crawl.pages.map(({ url, title, text }) => ({ url, title, text })) },
        'pages',
        `${c.slug}.json`
      );
      console.log(`${c.slug}: ${crawl.pages.length} pages, ${crawl.pages.reduce((n, p) => n + p.text.length, 0)} characters, ${crawl.skipped.length} skipped`);
    } catch (e) {
      console.log(`${c.slug}: website not read: ${(e as Error).message}`);
    }
  }
};

// A fact the profile doesn't hold, and where it was found
type MoreFact = CaptionFact & { source?: string; quote?: string; statedOn?: string; trueUntil?: string; otherValue?: string };

// Only what is still true all week and was already known when it began. Where
// the website says two things, neither is used
const usableIn = (weekStart: string) => (f: MoreFact) =>
  !f.otherValue && (!f.statedOn || f.statedOn < weekStart) && (!f.trueUntil || f.trueUntil >= dayjs(weekStart).add(6, 'day').format('YYYY-MM-DD'));

export const today = async () => {
  const demo = !flag('paid');
  const version = arg('version', 'today')!;
  const profiles = arg('profiles', 'profiles')!;
  // --facts: a folder of more facts than the profile holds (learned from the
  // rest of the website, or a note from the owner)
  const more = arg('facts');
  const weeks = (arg('weeks') || [0, 7, 14, 21].map((d) => dayjs(from).add(d, 'day').format('YYYY-MM-DD')).join(',')).split(',');
  const client = demo ? undefined : new Anthropic({ maxRetries: 4 });
  // no model named: whatever the app would use
  const model = arg('model');
  const extractor = client ? new AnthropicProfileExtractor(client) : new DemoProfileExtractor();
  const writer = client ? new AnthropicCaptionWriter(client, ...(model ? [model] : [])) : new DemoCaptionWriter();

  for (const c of companies()) {
    if (!has('pages', `${c.slug}.json`) || (has('sets', version, `${c.slug}.json`) && !flag('again'))) continue;
    const set: PostSet = { company: c.slug, version, costUsd: 0, dropped: [], posts: [] };
    try {
      if (!has(profiles, `${c.slug}.json`)) {
        if (!demo) assertBudget(0.5, `reading ${c.slug}`);
        const { pages } = read<Pages>('pages', `${c.slug}.json`);
        const out = await extractor.extract(pages);
        set.costUsd += logSpend(`profile/${c.slug}`, out.usages);
        write(groundExtraction(out.raw, pages), profiles, `${c.slug}.json`);
      }
      const { fields } = read<{ fields: ProfileFields }>(profiles, `${c.slug}.json`);
      const profileFacts = factsFromProfile(fields);
      if (!hasEnoughToWrite(profileFacts)) {
        console.log(`${c.slug}: the app would say there isn't enough to write from`);
        write({ ...set, dropped: ['not enough to write from'] }, 'sets', version, `${c.slug}.json`);
        continue;
      }
      // --voice: as if the owner had let us read their channel's older posts.
      // The weeks being compared are never among them
      const past = flag('voice') && has('posts', `${c.slug}.json`) ? read<OwnPosts>('posts', `${c.slug}.json`).past : [];
      const voice = past.length
        ? `Posts this business wrote itself. Type the way they do: how a post starts and stops, its length, its capitals, emoji, hashtags and jokes. Never reuse their facts, subjects or phrases.\n${past
            .filter((p) => p.text.length > 20)
            .slice(0, 20)
            .map((p) => `- ${p.text.replace(/\n+/g, ' / ')}`)
            .join('\n')}`
        : undefined;
      // --lessons: what the owner is supposed to have taught us, to see
      // whether the writer follows it over its own taste
      const brief = [arg('lessons'), voice].filter(Boolean).join('\n\n') || undefined;
      const extra = more && has(more, `${c.slug}.json`) ? read<MoreFact[]>(more, `${c.slug}.json`) : [];
      if (extra.length) {
        // the judges check claims against these too, in the page's own words
        const pages = read<Pages>('pages', `${c.slug}.json`);
        const found = extra.map((f) => ({ url: f.source || 'a note from the owner', title: '', text: f.quote || f.value }));
        write({ ...pages, pages: [...pages.pages, ...found] }, 'sets', version, `${c.slug}.pages.json`);
      }
      // as the app plans a week for a business with Bluesky connected
      const channels = arg('channels');
      const platforms = channels ? channels.split(',').filter(isCaptionPlatform) : weekPlatforms(3, ['bluesky']);
      for (const weekStart of weeks) {
        if (!demo) assertBudget(0.3, `writing ${c.slug}`);
        const facts = [
          ...profileFacts,
          ...extra.filter(usableIn(weekStart)).map(({ value, field }, i) => ({ id: `more.${i}`, field, value })),
          ...momentsForWeek(DEFAULT_UK_NATION, weekStart).filter((m) => m.usedInPosts).slice(0, MAX_MOMENTS_PER_WEEK).map(momentToFact),
        ];
        const dates = POSTING_DAYS.map((_, i) => dayjs(weekStart).add(i, 'day').format('YYYY-MM-DD'));
        const out = await writer.write({ facts, tone: toneFromProfile(fields), days: [...POSTING_DAYS], dates, platforms, brief });
        set.costUsd += logSpend(`${version}/${c.slug}/${weekStart}`, out.usages);
        const { captions, reasons } = groundCaptions(out.raw, facts, POSTING_DAYS.length, platforms);
        // the words as well as the reason, so a wrong refusal can be seen
        set.dropped!.push(
          ...reasons.map((r) => {
            const [, day, channel] = r.match(/^day (\S+) (\S+):/) || [];
            const text = out.raw.posts?.find((p) => String(p.day) === day)?.captions?.find((x) => x.platform === channel)?.text;
            return `${weekStart} ${r}${text ? ` | ${text}` : ''}`;
          })
        );
        for (const p of captions) {
          set.posts.push({
            id: `${dates[p.day]}-${p.platform}`,
            date: dates[p.day],
            time: CAPTION_PLATFORMS.find((x) => x.key === p.platform)!.time,
            channel: p.platform,
            text: p.text,
          });
        }
      }
      write(set, 'sets', version, `${c.slug}.json`);
      console.log(`${c.slug}: ${set.posts.length} posts, ${set.dropped!.length} dropped, $${set.costUsd.toFixed(3)}`);
    } catch (e) {
      if (e instanceof CaptionWriterWithUsageError || e instanceof ExtractionWithUsageError) logSpend(`failed/${c.slug}`, e.usages);
      console.log(`${c.slug}: failed: ${(e as Error).message}`);
      if (/^Stopped before/.test((e as Error).message)) return;
    }
  }
};
