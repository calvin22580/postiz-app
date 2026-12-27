// OURS: blog posts B1. A blog post for the business's own website, written
// in the background like a week of captions: profile facts (plus the owner's
// answer to "Anything new to tell customers?") → writer (AI or demo) → the
// Checker, when on → hard rules → saved, waiting for the owner. The owner
// approves, edits, rewrites or rejects it, and copies an approved post into
// their website. With OURS_BLOG_TO_SITE=true (B2), an approved post can go to
// a website the owner has connected as a channel instead: it becomes an
// ordinary calendar post, published on its date or saved there as a draft.
// Writing a post takes one unit of the plan's monthly `blogPosts` allowance; a post that
// couldn't be written gives it back. Off unless OURS_BLOG_POSTS=true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { CreationMethod, OursBlogPostStatus, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { channelSuffixes, labelText } from '@gitroom/helpers/ours/channel.label';
import { approvalChannelDisabledMessage } from '@gitroom/nestjs-libraries/ours/publishing/channel.availability';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  captionTimezone,
  factsFromProfile,
  hasEnoughToWrite,
  toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { changedSinceSeen, MIN_LEAD_MS, namedChannel } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { calendarText } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { CalendarRepository, savedRootId } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import {
  CaptionWriterError,
  CaptionWriterWithUsageError,
} from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { CaptionCheckerError } from '@gitroom/nestjs-libraries/ours/captions/checkers/caption.checker';
import { PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BrandSignalService } from '@gitroom/nestjs-libraries/ours/memory/brand.signal.service';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { RejectReason } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';
import {
  BlogPostRepository,
  BlogPostVersion,
  BlogPostWords,
  StoredBlogPost,
  StoredSitePost,
} from '@gitroom/nestjs-libraries/ours/blog/blog.post.repository';
import {
  blogContentFromRaw,
  blogShapeProblem,
  CheckedBlogPost,
  cleanBlogContent,
  groundBlogContent,
  groundBlogPost,
  unsupportedBlogDetails,
} from '@gitroom/nestjs-libraries/ours/blog/blog.grounding';
import { blogHtml, wordCount } from '@gitroom/nestjs-libraries/ours/blog/blog.text';
import { BLOG_SITES, blogSiteFor } from '@gitroom/nestjs-libraries/ours/blog/blog.sites';
import {
  BlogContent,
  BlogFact,
  BlogWriter,
  NEWS_FIELD,
  RawBlogPost,
} from '@gitroom/nestjs-libraries/ours/blog/writers/blog.writer';
import { AnthropicBlogWriter } from '@gitroom/nestjs-libraries/ours/blog/writers/anthropic.blog.writer';
import { DemoBlogWriter } from '@gitroom/nestjs-libraries/ours/blog/writers/demo.blog.writer';
import { applyBlogCheck, BlogChecker } from '@gitroom/nestjs-libraries/ours/blog/checkers/blog.checker';
import { AnthropicBlogChecker } from '@gitroom/nestjs-libraries/ours/blog/checkers/anthropic.blog.checker';
import { DemoBlogChecker } from '@gitroom/nestjs-libraries/ours/blog/checkers/demo.blog.checker';

dayjs.extend(utc);
dayjs.extend(timezone);

// AI cost features (ours_ai_usage.feature), named like the caption ones
export const BLOG_POST_FEATURE = 'blog-post';
export const BLOG_REWRITE_FEATURE = 'blog-rewrite';
export const BLOG_CHECK_FEATURE = 'blog-check';
// A long post costs more to rewrite than a caption, so fewer rewrites each;
// the owner can still edit the words themselves.
export const MAX_BLOG_REWRITES = 3;
export const NEWS_MAX = 600;
const STALE_AFTER_MS = 10 * 60 * 1000;
// the posts the screen lists
const SHOWN = 6;
const RECENT_TITLES = 10;

export const blogPostsOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_BLOG_POSTS === 'true';

// B2: approved posts can go to a connected website
export const blogToSiteOn = (env: NodeJS.ProcessEnv = process.env) =>
  blogPostsOn(env) && env.OURS_BLOG_TO_SITE === 'true';

const CHANGED_SINCE_SEEN =
  'This post changed after you opened this page, so it wasn’t approved. Check the latest version before approving it.';
const CHANGED_WHILE_EDITING =
  'This post was changed somewhere else after you started editing it, so your changes haven’t been saved. Copy anything you want to keep, then cancel to see the latest version.';
const APPROVED_ELSEWHERE =
  'This post was approved in another tab or window. Reload this page to see where it is.';
const ALREADY_SENT = 'This post is already in your calendar. Reload this page to see where it is.';

type Channels = Awaited<ReturnType<IntegrationService['getIntegrationsList']>>;
type SitePosts = Map<string, StoredSitePost & { channel: string; tried: boolean }>;

// where and when the owner chose to send a post
export interface BlogSend {
  version: string;
  integrationId: string;
  draft?: boolean;
  date?: string;
}

// Spacing and markup don't count: the calendar's editor lays a post out in its
// own way as soon as it is opened and saved.
const sameWording = (a: string, b: string) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');

// The publisher turns an escaped "<" back into a real one (upstream's
// stripHtmlValidation), so words such as "<b>" would reach the website as
// code: not what the owner saw, and never something to publish unseen.
const readsAsCode = (text: string) => /<[a-z/!?]/i.test(text);

export const blogWriterName = (): BlogWriter['name'] =>
  process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo';

export const createBlogWriter = (): BlogWriter =>
  blogWriterName() === 'anthropic' ? new AnthropicBlogWriter() : new DemoBlogWriter();

// The blog Checker runs only when switched on, and stays off until the
// long-post test set shows it helps (ours/eval/blog).
export const createBlogChecker = (): BlogChecker | null =>
  process.env.OURS_BLOG_CHECKER !== 'true'
    ? null
    : blogWriterName() === 'anthropic'
    ? new AnthropicBlogChecker()
    : new DemoBlogChecker();

// The owner's news as facts for this post: one per line they wrote.
export const newsFacts = (news: string | null | undefined): BlogFact[] =>
  String(news || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((value, i) => ({ id: `${NEWS_FIELD}.${i}`, field: NEWS_FIELD, value }));

// What a post keeps of each fact it relies on.
const storedFact = (f: BlogFact) => ({ id: f.id, field: f.field, value: f.value });

// the version before the AI rewrites, while there is one
const previousVersion = (p: StoredBlogPost): BlogPostVersion | null =>
  p.previousBody
    ? {
        title: p.previousTitle || '',
        description: p.previousDescription || '',
        body: p.previousBody,
        facts: (p.previousFacts ?? []) as Prisma.InputJsonValue,
        editedAt: p.previousEditedAt,
      }
    : null;

const sameWords = (a: BlogPostWords, b: BlogPostWords) =>
  a.title === b.title && a.description === b.description && a.body === b.body;

const wordsOf = (p: Pick<StoredBlogPost, 'title' | 'description' | 'body'>): BlogPostWords => ({
  title: p.title,
  description: p.description,
  body: p.body,
});

// Content engine E1: which post an owner signal is about, and its words as
// one text, as the keeper reads them. Only the title and search description:
// the keeper reads blog signals next to captions, and whole posts would
// swamp its prompt (and its cost). Learning from body edits can come later.
const signalTarget = (p: Pick<StoredBlogPost, 'id' | 'title'>) => ({
  draftId: p.id,
  platform: 'blog',
  theme: p.title.slice(0, 120),
});
const asText = (p: Pick<BlogContent, 'title' | 'description'>) => `${p.title}\n\n${p.description}`;

@Injectable()
export class BlogPostService {
  private _logger = new Logger(BlogPostService.name);

  constructor(
    private _blogPostRepository: BlogPostRepository,
    private _businessProfileService: BusinessProfileService,
    private _aiUsageService: AiUsageService,
    private _planService: PlanService,
    private _brandSignalService: BrandSignalService,
    private _brandMemoryService: BrandMemoryService,
    private _integrationService: IntegrationService,
    private _postsService: PostsService,
    private _calendar: CalendarRepository
  ) {}

  private assertOn() {
    if (!blogPostsOn()) {
      throw new HttpException('Not found', 404);
    }
  }

  async overview(orgId: string) {
    if (!blogPostsOn()) {
      return { on: false as const };
    }
    let posts = await this._blogPostRepository.latest(orgId, SHOWN);
    const stale = posts.find(
      (p) => p.status === OursBlogPostStatus.WRITING && Date.now() - p.startedAt.getTime() > STALE_AFTER_MS
    );
    if (stale) {
      const failed = await this._blogPostRepository.fail(orgId, stale.id, 'Writing your blog post took too long. Please try again.');
      if (failed) await this._planService.releaseStale?.(orgId, 'blogPosts', stale.id);
      posts = await this._blogPostRepository.latest(orgId, SHOWN);
    }
    const [{ profile }, allowance, channels] = await Promise.all([
      this._businessProfileService.getProfile(orgId),
      this._planService.allowance(orgId, 'blogPosts'),
      blogToSiteOn() || posts.some((p) => p.sitePostId) ? this._integrationService.getIntegrationsList(orgId) : [],
    ]);
    const sitePosts = await this.sitePosts(orgId, posts, channels);
    const profileFacts = profile?.fields ? factsFromProfile(profile.fields as ProfileFields) : [];
    // the answer is offered again only to try once more: when this month's
    // latest post with it failed or was rejected. Once a post told the news,
    // the next one starts from a blank question.
    const tz = captionTimezone();
    const thisMonth = dayjs().tz(tz).format('YYYY-MM');
    const last = posts[0];
    const retryNews =
      last?.news &&
      (last.status === OursBlogPostStatus.FAILED || last.status === OursBlogPostStatus.REJECTED) &&
      dayjs(last.startedAt).tz(tz).format('YYYY-MM') === thisMonth
        ? last.news
        : null;
    return {
      on: true as const,
      // posts and rewrites come from the demo writer when no AI service is connected
      demo: blogWriterName() === 'demo',
      allowance,
      maxRewrites: MAX_BLOG_REWRITES,
      newsMax: NEWS_MAX,
      news: retryNews,
      sites: this.sites(channels),
      posts: posts.map((p) => this.present(p, profileFacts, sitePosts)),
    };
  }

  async startWriting(orgId: string, news?: string) {
    this.assertOn();
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Set up your business profile first, so we know what to write about.', 400);
    }
    const fields = profile.fields as ProfileFields;
    const facts = factsFromProfile(fields);
    if (!hasEnoughToWrite(facts)) {
      throw new HttpException('Add your business name and what you do or offer to your profile first.', 400);
    }
    const cleanNews = String(news || '').replace(/\r\n?/g, '\n').trim().slice(0, NEWS_MAX) || null;
    const open = await this._blogPostRepository.open(orgId);
    if (open?.status === OursBlogPostStatus.WRITING) {
      return this.overview(orgId);
    }
    if (open) {
      throw new HttpException('Approve or reject the blog post that’s waiting for you first.', 400);
    }

    // one post from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'blogPosts');
    let post: StoredBlogPost | null;
    let recentTitles: string[];
    try {
      recentTitles = await this._blogPostRepository.recentTitles(orgId, RECENT_TITLES);
      post = await this._blogPostRepository.start(orgId, cleanNews);
    } catch (e) {
      await this._planService.giveBack(orgId, ticket);
      throw e;
    }
    if (!post) {
      // another request started a post a moment ago (a double click)
      await this._planService.giveBack(orgId, ticket);
      return this.overview(orgId);
    }
    // background: the request returns now, the screen polls for progress
    if (ticket.period === null) this._planService.trackAttempt(orgId, ticket, post.id);
    this.runWriting(orgId, post.id, [...facts, ...newsFacts(cleanNews)], toneFromProfile(fields), recentTitles, ticket).catch((e) =>
      this._logger.error(`Blog writing crashed for org=${orgId}: ${e?.message}`)
    );
    return this.overview(orgId);
  }

  async runWriting(
    orgId: string,
    postId: string,
    facts: BlogFact[],
    tone: string,
    recentTitles: string[],
    ticket?: UsageTicket,
    writer?: BlogWriter,
    checker?: BlogChecker | null
  ) {
    try {
      writer ??= createBlogWriter();
      if (checker === undefined) checker = createBlogChecker();
      // Content engine E4: the brand brief as it stands (the keeper learns
      // when a week is written, not here)
      const brief = await this._brandMemoryService.brief(orgId);
      let output;
      try {
        output = await writer.write({
          facts,
          tone,
          month: dayjs().tz(captionTimezone()).format('MMMM YYYY'),
          recentTitles,
          ...(brief ? { brief } : {}),
        });
      } catch (e) {
        if (e instanceof CaptionWriterWithUsageError) {
          await this.logUsages(orgId, e.usages, BLOG_POST_FEATURE);
        }
        throw e;
      }
      await this.logUsages(orgId, output.usages, BLOG_POST_FEATURE);
      const checked = await this.checkAndGround(orgId, output.raw, facts, checker);
      if (!checked.post) {
        this._logger.log(`Blog post for org=${orgId} not kept (${checked.reason})`);
        throw new CaptionWriterError(
          'We couldn’t write a blog post we were sure about. Add more detail to your profile, or tell us what’s new, and try again.'
        );
      }
      const saved = await this._blogPostRepository.finish(orgId, postId, {
        title: checked.post.title,
        description: checked.post.description,
        body: checked.post.body,
        facts: checked.post.facts.map(storedFact),
        writer: writer.name,
      });
      if (!saved) {
        if (ticket?.period === null) await this._planService.giveBack(orgId, ticket);
        this._logger.warn(`Blog post ${postId} for org=${orgId} was no longer being written; result discarded`);
      } else if (ticket?.period === null) {
        await this._planService.confirm(orgId, ticket);
      }
    } catch (e) {
      // a post that wasn't written doesn't count towards the plan
      await this._planService.giveBack(orgId, ticket);
      const known = e instanceof CaptionWriterError;
      if (!known) {
        this._logger.error(`Blog writing failed for org=${orgId}: ${(e as Error)?.stack}`);
      }
      await this._blogPostRepository.fail(
        orgId,
        postId,
        known ? (e as Error).message : 'Something went wrong while writing your blog post. Please try again.'
      );
    }
  }

  // version: the post's version the owner saw, checked before anything else
  // and again in the write, as for weekly posts (QA R11-003)
  async approve(orgId: string, id: string, version: string) {
    this.assertOn();
    const post = await this.waitingPost(orgId, id, version);
    if (!(await this._blogPostRepository.approve(orgId, id, wordsOf(post), post.updatedAt))) {
      throw changedSinceSeen(CHANGED_SINCE_SEEN);
    }
    await this.recordApproval(orgId, post);
    return this.overview(orgId);
  }

  private async recordApproval(orgId: string, post: StoredBlogPost) {
    // Content engine E1: approved as written, or after the owner's own changes
    await this._brandSignalService.record(orgId, {
      kind: 'approved',
      ...signalTarget(post),
      after: asText(post),
      edited: !!post.editedAt,
    });
  }

  // B2: the owner's connected websites an approved post can go to.
  private sites(list: Channels) {
    if (!blogToSiteOn()) {
      return { on: false, kinds: [] as string[], channels: [] };
    }
    const suffixes = channelSuffixes(list.map(namedChannel));
    return {
      on: true,
      kinds: BLOG_SITES.map((s) => s.label),
      channels: list
        .filter((i) => blogSiteFor(i.providerIdentifier) && !i.disabled && !i.inBetweenSteps && !i.refreshNeeded)
        .map((i) => ({
          id: i.id,
          name: i.customName || i.name,
          suffix: suffixes.get(i.id) || null,
        })),
    };
  }

  // The calendar posts of these blog posts, by calendar post id.
  // tried: the website was asked to take it, so it may be there.
  private async sitePosts(orgId: string, posts: StoredBlogPost[], list: Channels): Promise<SitePosts> {
    const ids = posts.map((p) => p.sitePostId).filter((id): id is string => !!id);
    if (!ids.length) return new Map();
    const [rows, sent] = await Promise.all([
      this._blogPostRepository.sitePosts(orgId, ids),
      this._blogPostRepository.sentSitePosts(orgId, ids),
    ]);
    const suffixes = channelSuffixes(list.map(namedChannel));
    return new Map(
      rows.map((r) => [
        r.id,
        {
          ...r,
          channel: labelText(r.integration.customName || r.integration.name, suffixes.get(r.integration.id)),
          tried: !!r.publishedAt || !!r.error || sent.includes(r.id),
        },
      ])
    );
  }

  // B2: takes the words the owner saw to their website, as an ordinary
  // calendar post: published on its date, or saved there as a draft straight
  // away. Approves the post if it is still waiting. The approval, the link and
  // the calendar post are saved together or not at all, so a post is never
  // approved for a website it isn't going to, nor sent twice.
  async send(orgId: string, id: string, input: BlogSend) {
    this.assertOn();
    if (!blogToSiteOn()) {
      throw new HttpException('Not found', 404);
    }
    const found = await this.findPost(orgId, id);
    const waiting = found.status !== OursBlogPostStatus.APPROVED;
    const post = waiting ? await this.waitingPost(orgId, id, input.version) : found;
    const list = await this._integrationService.getIntegrationsList(orgId);
    if (!waiting) {
      if (input.version !== post.updatedAt.toISOString()) {
        throw changedSinceSeen(post.sitePostId ? ALREADY_SENT : APPROVED_ELSEWHERE);
      }
      const site = this.presentSite(post, await this.sitePosts(orgId, [post], list));
      if (site && !site.canSendAgain) {
        throw new HttpException(ALREADY_SENT, 400);
      }
    }
    if (readsAsCode(post.title) || readsAsCode(post.body)) {
      throw new HttpException(
        `Your website would treat words that follow a “<” as code, so this post wouldn’t look as it does here. ${
          waiting ? 'Edit it to take out the “<”, or copy it in yourself.' : 'Copy it into your website instead.'
        }`,
        400
      );
    }
    const draft = !!input.draft;
    const at = input.date ? dayjs.utc(input.date) : null;
    if (!draft && (!at?.isValid() || at.valueOf() < Date.now() + MIN_LEAD_MS)) {
      throw new HttpException('Choose a time at least five minutes from now.', 400);
    }
    const integration = list.find((i) => i.id === input.integrationId);
    const site = integration && blogSiteFor(integration.providerIdentifier);
    if (!site) {
      throw new HttpException('Choose one of your connected websites for this post.', 400);
    }
    const label = labelText(
      integration.customName || integration.name,
      channelSuffixes(list.map(namedChannel)).get(integration.id)
    );
    if (integration.disabled) {
      throw new HttpException(approvalChannelDisabledMessage(label), 400);
    }
    if (integration.inBetweenSteps || integration.refreshNeeded) {
      throw new HttpException(`${label} needs connecting again before it can take this post. You can do that in your calendar.`, 400);
    }

    // one scheduled post from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'postsScheduled');
    let postId: string | undefined;
    // why the website's own rules refused the post, to tell the owner
    let refused = '';
    try {
      const body = await this._postsService.mapTypeToPost(
        {
          type: draft ? 'now' : 'schedule',
          shortLink: false,
          date: (draft ? dayjs.utc() : at).format('YYYY-MM-DDTHH:mm:ss'),
          tags: [],
          posts: [
            {
              integration: { id: integration.id },
              group: makeId(10),
              settings: { __type: integration.providerIdentifier, ...site.settings(post.title, draft) },
              value: [{ id: makeId(10), content: blogHtml(post.body), delay: 0, image: [] }],
            },
          ],
        } as unknown as CreatePostDto,
        orgId
      );
      const [validation] = await this._postsService.validatePosts(orgId, body.posts);
      if (!validation?.valid || validation.errors !== true || validation.tooLong || validation.emptyContent) {
        refused =
          validation?.settingsError ||
          (typeof validation?.errors === 'string' ? validation.errors : '') ||
          (validation?.tooLong ? 'it is too long for this website' : '');
        throw new Error(`post validation failed: ${refused || validation?.errors}`);
      }
      await this._postsService.createPost(orgId, body, CreationMethod.WEB, false, async (_, write) => {
        const result = await this._calendar.save(
          orgId,
          undefined,
          async (tx) => {
            const saved = await write(tx);
            const link = { postId: savedRootId(saved), tx };
            const linked =
              !!link.postId &&
              (waiting
                ? await this._blogPostRepository.approve(orgId, id, wordsOf(post), post.updatedAt, link)
                : await this._blogPostRepository.setSitePost(orgId, id, post.sitePostId, link));
            // rolls the calendar post back too
            if (!linked) throw changedSinceSeen(waiting ? CHANGED_SINCE_SEEN : ALREADY_SENT);
            return saved;
          },
          undefined,
          undefined,
          ticket.standardReservation,
          ticket.schedulerHold,
          ticket.track
        );
        // A later workflow error must not undo the approval of a saved post.
        postId = savedRootId(result);
        return result;
      });
    } catch (e) {
      this._logger.error(`Sending blog post ${id} for org=${orgId} failed: ${(e as Error)?.message}`);
      if (!postId) {
        await this._planService.giveBack(orgId, ticket);
        // changed since the owner saw it, here or in the calendar's own check
        if (e instanceof HttpException && e.getStatus() === 409) {
          throw changedSinceSeen(waiting ? CHANGED_SINCE_SEEN : ALREADY_SENT);
        }
        throw new HttpException(
          refused ? `${label} can’t take this post: ${refused}` : 'We couldn’t send this post to your website. Please try again.',
          400
        );
      }
    }
    if (ticket.period === null) await this._planService.confirm(orgId, ticket);
    if (waiting) await this.recordApproval(orgId, post);
    return this.overview(orgId);
  }

  // Where a post for the owner's website stands, from its calendar post as it
  // is now. null: it was approved to be copied.
  private presentSite(p: StoredBlogPost, sitePosts: SitePosts) {
    if (!p.sitePostId) return null;
    const post = sitePosts.get(p.sitePostId);
    // its calendar post is no longer there
    if (!post) return { state: 'GONE' as const, canSendAgain: false };
    let settings: Record<string, unknown> = {};
    try {
      settings = JSON.parse(post.settings || '{}') || {};
    } catch {
      // shown without what the settings would say
    }
    const chosen = blogSiteFor(post.integration.providerIdentifier)?.read(settings);
    // on the website, even if its calendar post was deleted since. Scheduled
    // or put back to drafts again, it still has the release of the first time.
    const again = !post.deletedAt && (post.state === 'QUEUE' || post.state === 'DRAFT');
    const sent = post.state === 'PUBLISHED' || (!!post.releaseId && !again);
    // Deleted after it may have reached the website (it was scheduled again,
    // or we never heard back): never offered again, or it could be there twice
    if (!sent && post.deletedAt && (post.tried || post.state === 'ERROR')) {
      return { state: 'GONE' as const, canSendAgain: false };
    }
    const state = sent
      ? ('SENT' as const)
      : post.deletedAt
      ? ('REMOVED' as const)
      : post.state === 'ERROR'
      ? ('FAILED' as const)
      : post.state === 'DRAFT'
      ? ('HELD' as const)
      : ('SCHEDULED' as const);
    return {
      state,
      channel: post.channel,
      // the calendar won't send it until the owner sorts this out
      channelOff: !sent && (post.integration.disabled || post.integration.refreshNeeded),
      // saved on the website as a draft, not published
      draft: !!chosen?.draft,
      // where visitors can see it, unless the owner chose otherwise in the calendar
      live: chosen?.live ?? true,
      date: post.publishDate,
      // its time has come: worked out here, so the card changes when it does
      due: post.publishDate.getTime() <= Date.now(),
      url: sent && /^https?:\/\//i.test(post.releaseURL || '') ? post.releaseURL : null,
      // the owner changed the words in the calendar after approving them
      edited:
        !sameWording(calendarText(post.content), calendarText(blogHtml(p.body))) || (!!chosen && chosen.title !== p.title),
      // taken out of the calendar before it reached the website
      canSendAgain: state === 'REMOVED',
    };
  }

  // The owner's own words are their claims about their own business, so they
  // are kept, but the screen points out details the facts don't have.
  // version: the post's version when the editor opened, so a change made
  // elsewhere since is never replaced unseen (QA R13-001).
  async editWords(orgId: string, id: string, input: Partial<BlogContent>, version: string) {
    this.assertOn();
    const post = await this.waitingPost(orgId, id, version, CHANGED_WHILE_EDITING);
    const words = cleanBlogContent(input);
    const problem = blogShapeProblem(words);
    if (problem) {
      throw new HttpException(problem, 400);
    }
    if (!(await this._blogPostRepository.editWords(orgId, id, words, post.updatedAt))) {
      throw changedSinceSeen(CHANGED_WHILE_EDITING);
    }
    if (asText(words) !== asText(post)) {
      await this._brandSignalService.record(orgId, {
        kind: 'edited',
        ...signalTarget(post),
        before: asText(post),
        after: asText(words),
        edited: !!post.editedAt,
      });
    }
    return this.overview(orgId);
  }

  async reject(orgId: string, id: string) {
    this.assertOn();
    const post = await this.waitingPost(orgId, id);
    if (!(await this._blogPostRepository.reject(orgId, id))) {
      throw new HttpException('This post can only be rejected while it is waiting for your approval.', 400);
    }
    await this._brandSignalService.record(orgId, {
      kind: 'rejected',
      ...signalTarget(post),
      before: asText(post),
      edited: !!post.editedAt,
    });
    return this.overview(orgId);
  }

  async setRejectReason(orgId: string, id: string, reason: RejectReason) {
    this.assertOn();
    const post = await this.findPost(orgId, id);
    if (!(await this._blogPostRepository.setRejectReason(orgId, id, reason))) {
      throw new HttpException('You can only say why for a post you rejected.', 400);
    }
    await this._brandSignalService.record(orgId, { kind: 'reject-reason', ...signalTarget(post), reason });
    return this.overview(orgId);
  }

  async restore(orgId: string, id: string) {
    this.assertOn();
    const post = await this.findPost(orgId, id);
    const open = await this._blogPostRepository.open(orgId);
    if (open && open.id !== id) {
      throw new HttpException('Approve or reject the blog post that’s waiting for you first.', 400);
    }
    if (!(await this._blogPostRepository.restore(orgId, id))) {
      throw new HttpException('Only a rejected post can be brought back.', 400);
    }
    await this._brandSignalService.record(orgId, { kind: 'restored', ...signalTarget(post) });
    return this.overview(orgId);
  }

  // A new version, from the profile as it is now and the news the post was
  // written with. It goes through the same checks; if it fails them the
  // current version is kept. Rewrites come from the plan's monthly rewrites.
  async rewrite(
    orgId: string,
    id: string,
    note?: string,
    writer: BlogWriter = createBlogWriter(),
    checker: BlogChecker | null = createBlogChecker()
  ) {
    this.assertOn();
    const post = await this.waitingPost(orgId, id);
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Your business profile is being updated. Try again when it is ready.', 400);
    }
    const fields = profile.fields as ProfileFields;
    const facts = [...factsFromProfile(fields), ...newsFacts(post.news)];
    const ticket = await this._planService.claim(orgId, 'rewrites');
    // Local plans count billed attempts. A sandbox hold pays only for a
    // saved version, including when the writer or the approval race fails.
    let saved = false;
    try {
      if (!(await this._blogPostRepository.claimRewrite(orgId, id, MAX_BLOG_REWRITES))) {
        if (ticket.period !== null) await this._planService.giveBack(orgId, ticket);
        throw new HttpException(
          `This post has already been rewritten ${MAX_BLOG_REWRITES} times. You can still edit it yourself.`,
          400
        );
      }
      const brief = await this._brandMemoryService.brief(orgId);
      let output;
      try {
        output = await writer.rewrite({
          facts,
          tone: toneFromProfile(fields),
          month: dayjs().tz(captionTimezone()).format('MMMM YYYY'),
          recentTitles: [],
          current: wordsOf(post),
          note,
          attempt: post.rewriteCount,
          ...(brief ? { brief } : {}),
        });
      } catch (e) {
        if (e instanceof CaptionWriterWithUsageError) {
          await this.logUsages(orgId, e.usages, BLOG_REWRITE_FEATURE);
        } else {
          // nothing was billed, so the owner keeps this rewrite
          await this._blogPostRepository.giveBackRewrite(orgId, id).catch(() => undefined);
          if (ticket.period !== null) await this._planService.giveBack(orgId, ticket);
        }
        if (e instanceof CaptionWriterError) {
          throw new HttpException(e.message, 400);
        }
        this._logger.error(`Blog rewrite failed for org=${orgId} post=${id}: ${(e as Error)?.stack}`);
        throw new HttpException('Something went wrong while writing a new version. Please try again.', 400);
      }
      await this.logUsages(orgId, output.usages, BLOG_REWRITE_FEATURE);
      const checked = await this.checkAndGround(orgId, output.raw, facts, checker);
      const fresh = checked.post;
      const signal = (after: string | null) =>
        this._brandSignalService.record(orgId, {
          kind: 'rewrite',
          ...signalTarget(post),
          before: asText(post),
          after,
          note: note?.trim() || null,
          edited: !!post.editedAt,
        });
      if (!fresh || sameWords(fresh, post)) {
        await signal(null);
        this._logger.log(`Blog rewrite for org=${orgId} post=${id} not kept${checked.reason ? ` (${checked.reason})` : ''}`);
        throw new HttpException(
          'We couldn’t write a new version we were sure about, so we kept the current one. Try again, or edit it yourself.',
          400
        );
      }
      // only over the words it was written from
      saved = await this._blogPostRepository.saveRewrite(orgId, id, wordsOf(post), {
        ...wordsOf(fresh),
        facts: fresh.facts.map(storedFact) as Prisma.InputJsonValue,
        previous: previousVersion(post) || {
          ...wordsOf(post),
          facts: post.facts as Prisma.InputJsonValue,
          editedAt: post.editedAt,
        },
      });
      if (saved && ticket.period === null) await this._planService.confirm(orgId, ticket);
      await signal(saved ? asText(fresh) : null);
      if (!saved) {
        throw new HttpException('This post was changed, approved or rejected while we were writing, so it was left as it is.', 409);
      }
    } finally {
      if (!saved && ticket.period === null) await this._planService.giveBack(orgId, ticket);
    }
    return this.overview(orgId);
  }

  // After AI rewrites, the owner can go back to the version before them, as
  // for captions (a rewrite can replace a post the owner preferred, or the
  // changes they made themselves).
  async keepPrevious(orgId: string, id: string) {
    this.assertOn();
    const post = await this.waitingPost(orgId, id);
    const previous = previousVersion(post);
    if (!previous) {
      throw new HttpException('There’s no earlier version of this post to go back to.', 400);
    }
    if (!(await this._blogPostRepository.keepPrevious(orgId, id, previous))) {
      throw new HttpException('This post can only be changed while it is waiting for your approval.', 400);
    }
    await this._brandSignalService.record(orgId, {
      kind: 'kept-previous',
      ...signalTarget(post),
      before: asText(post),
      after: asText(previous),
      edited: !!previous.editedAt,
    });
    return this.overview(orgId);
  }

  // The Checker passes, fixes or drops the post before the hard rules. If the
  // check itself fails, the post goes on to the hard rules unchanged: those
  // still run, and the owner still approves it.
  private async checkAndGround(
    orgId: string,
    raw: RawBlogPost,
    facts: BlogFact[],
    checker: BlogChecker | null
  ): Promise<{ post: CheckedBlogPost | null; reason: string }> {
    const first = groundBlogPost(raw, facts);
    if (!checker) {
      return first;
    }
    const written = blogContentFromRaw(raw);
    try {
      const brief = await this._brandMemoryService.brief(orgId, ['avoid', 'phrases']);
      const output = await checker.check({ facts, post: written, ...(brief ? { brief } : {}) });
      await this.logUsages(orgId, output.usages, BLOG_CHECK_FEATURE);
      const applied = applyBlogCheck(written, output.result);
      this._logger.log(
        `Blog check for org=${orgId} (${checker.name}): ${output.result.verdict}${applied.edits ? `, ${applied.edits} edits` : ''}`
      );
      if (!applied.post) {
        return { post: null, reason: `checker: ${output.result.verdict}` };
      }
      // the fixed words, with the facts the writer cited, through the hard rules
      return groundBlogContent(applied.post, raw?.factIds, facts);
    } catch (e) {
      if (e instanceof CaptionCheckerError) {
        await this.logUsages(orgId, e.usages, BLOG_CHECK_FEATURE);
      }
      this._logger.error(`Blog check skipped for org=${orgId}: ${(e as Error)?.message}`);
      return first;
    }
  }

  private async findPost(orgId: string, id: string) {
    const post = await this._blogPostRepository.getPost(orgId, id);
    if (!post) {
      throw new HttpException('Blog post not found', 404);
    }
    return post;
  }

  // version: when given, the version the owner saw. Checked first, so a page
  // showing an older one (even of a post since approved) reloads.
  private async waitingPost(orgId: string, id: string, version?: string, changed = CHANGED_SINCE_SEEN) {
    const post = await this.findPost(orgId, id);
    if (version !== undefined && version !== post.updatedAt.toISOString()) {
      throw changedSinceSeen(changed);
    }
    if (post.status === OursBlogPostStatus.APPROVED) {
      throw new HttpException('This post is already approved.', 400);
    }
    if (post.status === OursBlogPostStatus.REJECTED) {
      throw new HttpException('Bring this post back first.', 400);
    }
    if (post.status !== OursBlogPostStatus.PENDING_APPROVAL) {
      throw new HttpException('This post isn’t ready yet.', 400);
    }
    return post;
  }

  private async logUsages(orgId: string, usages: Parameters<AiUsageService['logCall']>[2][], feature: string) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, feature, usage);
    }
  }

  private present(p: StoredBlogPost, profileFacts: BlogFact[], sitePosts: SitePosts) {
    const facts = (p.facts || []) as Pick<BlogFact, 'field' | 'value'>[];
    return {
      id: p.id,
      // sent back with an approval or an edit
      version: p.updatedAt.toISOString(),
      status: p.status,
      site: this.presentSite(p, sitePosts),
      news: p.news,
      title: p.title,
      description: p.description,
      body: p.body,
      words: wordCount(p.body),
      facts,
      demo: p.writer === 'demo',
      errorMessage: p.errorMessage,
      startedAt: p.startedAt,
      editedAt: p.editedAt,
      approvedAt: p.approvedAt,
      rejectedAt: p.rejectedAt,
      rejectReason: p.rejectReason,
      rewritesLeft: Math.max(0, MAX_BLOG_REWRITES - p.rewriteCount),
      // the version before the AI rewrites, which the owner can go back to
      previous:
        p.status === OursBlogPostStatus.PENDING_APPROVAL && p.previousBody
          ? { title: p.previousTitle || '', description: p.previousDescription || '', body: p.previousBody, edited: !!p.previousEditedAt }
          : null,
      // details in the owner's own words that the facts don't have: shown as
      // a reminder to check, never removed
      notInProfile:
        p.editedAt && p.status === OursBlogPostStatus.PENDING_APPROVAL
          ? unsupportedBlogDetails(wordsOf(p), [...profileFacts, ...newsFacts(p.news)])
          : [],
    };
  }
}
