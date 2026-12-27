// OURS: "What this brought you": one plain page a month. The posts that went
// out, the clicks on the owner's counted links, and the owner's own answer to
// "Did a post bring you work?". It shows only what was really counted: a
// number we don't have is null, never 0, and the screen says why. Off unless
// OURS_WHAT_IT_BROUGHT=true. Counted links keep working while it is off,
// because they are already in the owner's posts and emails.
import { randomInt } from 'node:crypto';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { BUSINESS_SWITCHED } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { slug, taggedLink, today, validLink } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import { calendarText, PerformanceService, SETTLED_AFTER_MS } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import { broughtOn, isClick, linkBase, LINKS_MAX, MonthAnswer, Visit } from '@gitroom/nestjs-libraries/ours/brought/brought.config';
import { dayStart, isMonth, monthOf, monthPlus, monthRange } from '@gitroom/nestjs-libraries/ours/brought/brought.month';
import { ClickLimit } from '@gitroom/nestjs-libraries/ours/brought/brought.limit';
import { BroughtRepository, StoredLink } from '@gitroom/nestjs-libraries/ours/brought/brought.repository';

// posts the screen lists; the rest are counted, and are in the calendar
const SHOWN = 30;
const TEXT_MAX = 160;
// no letters or digits that look alike, in case someone types it from a sign
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 7;

const newCode = () => Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');
// PostgreSQL keeps every character but this one
const storable = (text: string) => text.replace(/\0/g, '');
const shorten = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  // by characters, so an emoji is never cut in half
  const all = Array.from(line);
  return all.length > TEXT_MAX ? `${all.slice(0, TEXT_MAX - 1).join('').trimEnd()}…` : line;
};

@Injectable()
export class BroughtService {
  private _logger = new Logger(BroughtService.name);

  constructor(
    private _broughtRepository: BroughtRepository,
    private _performanceService: PerformanceService,
    private _planService: PlanService,
    private _clickLimit: ClickLimit
  ) {}

  // The menu asks this on every page, so it reads nothing.
  status() {
    return { on: broughtOn() };
  }

  private assertOn() {
    if (!broughtOn()) {
      throw new HttpException('Not found', 404);
    }
  }

  private assertShown(orgId: string, shownOrgId: string) {
    this.assertOn();
    if (shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
  }

  async overview(orgId: string, isOwner: boolean, asked?: string, now = new Date()) {
    this.assertOn();
    const tz = captionTimezone();
    const current = monthOf(now, tz);
    if (asked && (!isMonth(asked) || asked > current)) {
      throw new HttpException('Pick a month that has started.', 400);
    }
    const [firstOut, all, firstClicks] = await Promise.all([
      this._broughtRepository.firstOut(orgId),
      this._broughtRepository.links(orgId),
      this._broughtRepository.firstClicks(orgId),
    ]);
    // A campaign's own link is made when the campaign is opened. Before its
    // first click we can't say it was ever sent, so a 0 would mean nothing.
    const links = all
      .flatMap((link) => {
        const firstClick = firstClicks.get(link.id);
        if (!link.campaignId) return [{ ...link, since: link.createdAt }];
        return firstClick ? [{ ...link, since: dayStart(firstClick, tz) }] : [];
      })
      .sort((a, b) => a.since.getTime() - b.since.getTime());
    // the first month with anything in it
    const first = [firstOut, links[0]?.since]
      .flatMap((date) => (date ? [monthOf(date, tz)] : []))
      .sort()[0];

    const last = monthPlus(current, -1);
    let month = asked || current;
    let posts = await this.posts(orgId, month, tz);
    if (!asked && !posts.length && firstOut) {
      // early in a month, before anything has gone out, last month says more
      const before = await this.posts(orgId, last, tz);
      if (before.some((p) => !p.sandbox)) {
        month = last;
        posts = before;
      }
    }
    // last month's question, while it can still be remembered
    const askAbout =
      isOwner && month === current && (await this.unanswered(orgId, last, tz)) ? last : null;

    const real = posts.filter((p) => !p.sandbox);
    const { from, to } = monthRange(month, tz);
    const [failed, clicks, answer] = await Promise.all([
      this._broughtRepository.failed(orgId, from, to < now ? to : now, posts.map((p) => p.id)),
      this._broughtRepository.clicks(orgId, month),
      this._broughtRepository.answer(orgId, month),
    ]);
    return {
      organizationId: orgId,
      month,
      // the month isn't over, so every number can still grow
      soFar: month === current,
      earlier: first && first < month ? monthPlus(month, -1) : null,
      later: month < current ? monthPlus(month, 1) : null,
      posts: await this.postsSummary(orgId, real, failed, posts.length - real.length, tz, now),
      clicks: this.clicksSummary(links, clicks, from, to, tz),
      question: {
        answer: (answer?.answer as MonthAnswer | undefined) ?? null,
        // the owner's own words, for the owner only
        note: isOwner ? answer?.note ?? null : null,
        isOwner,
        canAnswer: isOwner && real.length > 0,
        // answered before the month was over: worth asking once more
        early: isOwner && real.length > 0 && month !== current && this.early(answer, month, tz),
      },
      askAbout,
      links: links.map((link) => this.shown(link)),
      linksLeft: this.linksLeft(all),
    };
  }

  // Every time a post went out in a month, newest first.
  private async posts(orgId: string, month: string, tz: string) {
    const { from, to } = monthRange(month, tz);
    const sends = (await this._broughtRepository.sends(orgId, from, to)).filter((send) => send.postId === send.rootId);
    const rows = await this._broughtRepository.posts(orgId, sends.map((send) => send.postId), from, to);
    // The calendar only knows the last time a post went out. It counts for
    // posts from before the sender kept its record.
    const recorded = await this._broughtRepository.recorded(orgId, rows.map((row) => row.id));
    const sent = new Map<string, { at: Date; releaseURL: string | null }[]>();
    for (const { postId, updatedAt, releaseURL } of sends) {
      sent.set(postId, [...(sent.get(postId) || []), { at: updatedAt, releaseURL }]);
    }
    return rows
      .flatMap(({ integration, publishDate, publishedAt, intervalInDays, ...post }) => {
        const times = recorded.has(post.id)
          ? sent.get(post.id) || []
          : [{ at: publishedAt ?? publishDate, releaseURL: post.releaseURL }];
        return times.map((time) => ({
          ...post,
          ...time,
          repeats: !!intervalInDays || (recorded.get(post.id) || 0) > 1,
          channelId: integration.id,
          channel: integration.customName || integration.name,
          sandbox: integration.providerIdentifier === SANDBOX_IDENTIFIER,
        }));
      })
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  // "No" or "not sure", said while there was still some of the month to go.
  private early(answer: { answer: string; updatedAt: Date } | null, month: string, tz: string) {
    return !!answer && answer.answer !== 'yes' && answer.updatedAt < monthRange(month, tz).to;
  }

  private async unanswered(orgId: string, month: string, tz: string) {
    const answer = await this._broughtRepository.answer(orgId, month);
    if (answer && !this.early(answer, month, tz)) return false;
    return (await this.posts(orgId, month, tz)).some((p) => !p.sandbox);
  }

  private async postsSummary(
    orgId: string,
    posts: Awaited<ReturnType<BroughtService['posts']>>,
    failed: number,
    sandbox: number,
    tz: string,
    now: Date
  ) {
    // what a platform reports is about the last time a post went out, so a
    // repeating post has no figures of its own for each time
    const once = posts.filter((p) => !p.repeats);
    const ids = once.map((p) => p.id);
    let reported = await this._performanceService.reported(orgId, ids);
    // Asking the platforms can take seconds, so only when a post here is one
    // we ask about and its numbers can still change.
    if (once.some((p) => reported.has(p.id) && now.getTime() - p.at.getTime() < SETTLED_AFTER_MS)) {
      await this._performanceService.refresh(orgId);
      reported = await this._performanceService.reported(orgId, ids);
    }
    const withInteractions = [...reported.values()].flatMap((r) => (r.interactions === null ? [] : [r.interactions]));
    const channels = new Map<string, { name: string; posts: number }>();
    for (const p of posts) {
      const channel = channels.get(p.channelId) || { name: p.channel, posts: 0 };
      channel.posts += 1;
      channels.set(p.channelId, channel);
    }
    return {
      out: posts.length,
      failed,
      // test posts, which never went anywhere
      sandbox,
      channels: [...channels.values()].sort((a, b) => b.posts - a.posts).map((c) => c.name),
      // posts whose numbers we ask the platforms for (the ones we wrote), how
      // many have some, and what those add up to. Views are never added up:
      // one platform counts people and another counts times.
      checked: reported.size,
      reported: withInteractions.length,
      interactions: withInteractions.length ? withInteractions.reduce((sum, n) => sum + n, 0) : null,
      list: posts.slice(0, SHOWN).map((p) => ({
        id: `${p.id}:${p.at.getTime()}`,
        // the day where the business is, like the months
        day: today(tz, p.at),
        channel: p.channel,
        text: shorten(calendarText(p.content)),
        url: /^https:\/\//.test(p.releaseURL || '') ? p.releaseURL : null,
        repeats: p.repeats,
        reach: reported.get(p.id)?.reach ?? null,
        interactions: reported.get(p.id)?.interactions ?? null,
      })),
    };
  }

  // Null when there was nothing to count with: no counted link existed yet.
  private clicksSummary(links: (StoredLink & { since: Date })[], clicks: Map<string, number>, from: Date, to: Date, tz: string) {
    const then = links.filter((link) => link.since < to);
    if (!then.length) return null;
    const counted = then.map((link) => ({ ...this.shown(link), clicks: clicks.get(link.id) || 0 }));
    return {
      total: counted.reduce((sum, link) => sum + link.clicks, 0),
      // set when we started counting partway through the month
      since: then[0].since > from ? today(tz, then[0].since) : null,
      links: counted.sort((a, b) => b.clicks - a.clicks),
    };
  }

  private shown({ id, code, label, url, blockedAt }: StoredLink) {
    return { id, label, url, address: this.address(code), blocked: !!blockedAt };
  }

  private address(code: string) {
    return `${linkBase()}/${code}`;
  }

  // a campaign's own link comes with it, so it doesn't use one up
  private linksLeft(links: StoredLink[]) {
    return Math.max(0, LINKS_MAX - links.filter((link) => !link.campaignId).length);
  }

  async answer(orgId: string, isOwner: boolean, shownOrgId: string, month: string, answer: MonthAnswer, note?: string, now = new Date()) {
    this.assertShown(orgId, shownOrgId);
    if (!isOwner) {
      throw new HttpException('Only the owner can answer this.', 403);
    }
    const tz = captionTimezone();
    if (!isMonth(month) || month > monthOf(now, tz) || !(await this.posts(orgId, month, tz)).some((p) => !p.sandbox)) {
      throw new HttpException('No posts went out that month.', 400);
    }
    await this._broughtRepository.saveAnswer(orgId, month, {
      answer,
      note: (answer === 'yes' && note && storable(note).trim()) || null,
    });
    return { saved: true };
  }

  async addLink(orgId: string, shownOrgId: string, label: string, url: string) {
    this.assertShown(orgId, shownOrgId);
    const name = storable(label).replace(/\s+/g, ' ').trim();
    if (!name) {
      throw new HttpException('Say where you’ll use the link, for example Instagram bio.', 400);
    }
    const page = this.pageFrom(url);
    // our address sends people on to a page the owner chose, so only for a
    // business with a plan or a free trial. A bad one can be switched off
    // (ours/scripts/counted-link.mjs).
    await this._planService.assertActive(orgId);
    // two tabs at the same moment can make one link too many or two with the
    // same name, which does no harm
    const links = await this._broughtRepository.links(orgId);
    if (!this.linksLeft(links)) {
      throw new HttpException(`You have ${LINKS_MAX} counted links, which is as many as we can count for now.`, 400);
    }
    if (links.some((link) => !link.campaignId && link.label.toLowerCase() === name.toLowerCase())) {
      throw new HttpException(`You already have a counted link called “${name}”. Use that one, or give this one another name.`, 400);
    }
    return this.shown(await this.create(orgId, { label: name, url: page }));
  }

  // For a page that moved or a slip in the address: the counted link itself,
  // wherever the owner put it, stays the same.
  async changeLink(orgId: string, shownOrgId: string, id: string, url: string) {
    this.assertShown(orgId, shownOrgId);
    const page = this.pageFrom(url);
    await this._planService.assertActive(orgId);
    if (!(await this._broughtRepository.changeLink(orgId, storable(id), page))) {
      throw new HttpException('We couldn’t find that link.', 404);
    }
    return { saved: true };
  }

  private pageFrom(input: string) {
    const typed = storable(input).trim();
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
    if (!validLink(url)) {
      throw new HttpException('Check the web address. It should look like www.yourbusiness.co.uk.', 400);
    }
    if (this.isCountedLink(url)) {
      throw new HttpException('That’s already a counted link. Put in the page people should land on.', 400);
    }
    return url;
  }

  // One of ours, under any address it answers on: it would send people round
  // in circles.
  private isCountedLink(url: string) {
    const ours = [linkBase(), process.env.NEXT_PUBLIC_BACKEND_URL].flatMap((base) => (base && URL.canParse(base) ? [new URL(base).host] : []));
    const { host, pathname } = new URL(url);
    return ours.includes(host) && /(^|\/)go\/[^/]*\/?$/i.test(pathname);
  }

  private async create(orgId: string, data: { label: string; url: string; campaignId?: string }) {
    for (let tries = 0; tries < 5; tries++) {
      const link =
        (await this._broughtRepository.addLink(orgId, { ...data, code: newCode() })) ||
        // two tabs opened the campaign at the same moment
        (data.campaignId && (await this._broughtRepository.campaignLink(orgId, data.campaignId)));
      if (link) return link;
    }
    throw new Error('No free code for a counted link');
  }

  // The counted address for a campaign's email, made the first time it is
  // shown. Adverts keep the page's own address: Google turns down an advert
  // whose link goes through another site
  // (https://support.google.com/adspolicy/answer/16428020), and the advert's
  // own account counts its clicks. Null when it's off, can't be made or was
  // switched off, and the email gets the page's own address.
  async campaignAddress(orgId: string, campaignId: string, headline: string, url: string | null) {
    if (!broughtOn() || !url) return null;
    try {
      const link =
        (await this._broughtRepository.campaignLink(orgId, campaignId)) ||
        (await this.create(orgId, { campaignId, label: `Email: ${headline}`, url }));
      return link.blockedAt ? null : this.address(link.code);
    } catch (e) {
      this._logger.error(`Could not make a counted link for campaign=${campaignId} org=${orgId}: ${(e as Error)?.message}`);
      return null;
    }
  }

  // Someone opened a counted link: the page to send them to, or null. A click
  // that couldn't be counted never keeps them waiting.
  async open(code: string, visit: Visit, now = new Date()) {
    if (!/^[a-z0-9]{1,16}$/i.test(code)) return null;
    const link = await this._broughtRepository.linkByCode(code.toLowerCase());
    if (!link || link.blockedAt) return null;
    if (isClick(visit)) {
      this.count(link, visit, today(captionTimezone(), now)).catch((e) => {
        this._logger.error(`Could not count a click on link=${link.id}: ${(e as Error)?.message}`);
      });
    }
    // labelled for the website's own statistics, unless the owner did that
    if (/[?&]utm_source=/i.test(link.url)) return link.url;
    return taggedLink(link.url, slug(link.label) || 'link', 'link', { headline: link.label, startsOn: today(captionTimezone(), link.createdAt) });
  }

  private async count(link: { id: string; organizationId: string }, { source }: Visit, day: string) {
    if (await this._clickLimit.allow(link.id, source)) {
      await this._broughtRepository.addClick(link.organizationId, link.id, day);
    }
  }
}
