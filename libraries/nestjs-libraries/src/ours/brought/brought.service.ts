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
import { taggedLink, validLink } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import { calendarText, PerformanceService } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import { broughtOn, isClick, linkBase, LINKS_MAX, MonthAnswer, Visit } from '@gitroom/nestjs-libraries/ours/brought/brought.config';
import { dayOf, isMonth, monthOf, monthPlus, monthRange, outIn } from '@gitroom/nestjs-libraries/ours/brought/brought.month';
import { BroughtRepository, StoredLink } from '@gitroom/nestjs-libraries/ours/brought/brought.repository';

// posts the screen lists; the rest are counted, and are in the calendar
const SHOWN = 30;
const TEXT_MAX = 160;
// no letters or digits that look alike, in case someone types it from a sign
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 7;

const newCode = () => Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');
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
    private _planService: PlanService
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
    const [firstOut, links] = await Promise.all([
      this._broughtRepository.firstOut(orgId),
      this._broughtRepository.links(orgId),
    ]);
    // the first month with anything in it
    const first = [firstOut, links[0]?.createdAt]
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
      this._broughtRepository.failed(orgId, from, to < now ? to : now),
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
      posts: await this.postsSummary(orgId, real, failed, posts.length - real.length),
      clicks: this.clicksSummary(links, clicks, from, to),
      question: { answer: answer?.answer as MonthAnswer | undefined ?? null, note: answer?.note ?? null, canAnswer: isOwner && real.length > 0 },
      askAbout,
      links: links.map((link) => ({ ...this.shown(link), createdAt: link.createdAt })),
      linksLeft: this.linksLeft(links),
    };
  }

  // The posts that went out in a month, newest first.
  private async posts(orgId: string, month: string, tz: string) {
    const range = monthRange(month, tz);
    const rows = await this._broughtRepository.published(orgId, range.from, range.to);
    return rows
      .flatMap(({ integration, ...post }) => {
        const at = outIn(post, range);
        return at
          ? [{
              ...post,
              at,
              channelId: integration.id,
              channel: integration.customName || integration.name,
              platform: integration.providerIdentifier,
              sandbox: integration.providerIdentifier === SANDBOX_IDENTIFIER,
            }]
          : [];
      })
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  private async unanswered(orgId: string, month: string, tz: string) {
    if (await this._broughtRepository.answer(orgId, month)) return false;
    return (await this.posts(orgId, month, tz)).some((p) => !p.sandbox);
  }

  private async postsSummary(
    orgId: string,
    posts: Awaited<ReturnType<BroughtService['posts']>>,
    failed: number,
    sandbox: number
  ) {
    if (posts.length) await this._performanceService.refresh(orgId);
    const reported = await this._performanceService.reported(orgId, posts.map((p) => p.id));
    const withInteractions = [...reported.values()].flatMap((r) => (r.interactions === null ? [] : [r.interactions]));
    const channels = new Map<string, { id: string; name: string; platform: string; posts: number }>();
    for (const p of posts) {
      const channel = channels.get(p.channelId) || { id: p.channelId, name: p.channel, platform: p.platform, posts: 0 };
      channel.posts += 1;
      channels.set(p.channelId, channel);
    }
    return {
      out: posts.length,
      failed,
      // test posts, which never went anywhere
      sandbox,
      channels: [...channels.values()].sort((a, b) => b.posts - a.posts),
      // posts whose numbers we ask the platforms for (the ones we wrote), how
      // many have some, and what those add up to. Views are never added up:
      // one platform counts people and another counts times.
      checked: reported.size,
      reported: withInteractions.length,
      interactions: withInteractions.length ? withInteractions.reduce((sum, n) => sum + n, 0) : null,
      list: posts.slice(0, SHOWN).map((p) => ({
        id: p.id,
        at: p.at,
        channel: p.channel,
        platform: p.platform,
        text: shorten(calendarText(p.content)),
        url: /^https:\/\//.test(p.releaseURL || '') ? p.releaseURL : null,
        repeats: !!p.intervalInDays,
        reach: reported.get(p.id)?.reach ?? null,
        interactions: reported.get(p.id)?.interactions ?? null,
      })),
    };
  }

  // Null when there was nothing to count with: no counted link existed yet.
  private clicksSummary(links: StoredLink[], clicks: Map<string, number>, from: Date, to: Date) {
    const then = links.filter((link) => link.createdAt < to);
    if (!then.length) return null;
    const counted = then.map((link) => ({ ...this.shown(link), clicks: clicks.get(link.id) || 0 }));
    return {
      total: counted.reduce((sum, link) => sum + link.clicks, 0),
      // set when the first link was made partway through the month
      since: then[0].createdAt > from ? then[0].createdAt : null,
      links: counted.sort((a, b) => b.clicks - a.clicks),
    };
  }

  private shown({ id, code, label, url }: StoredLink) {
    return { id, label, url, address: this.address(code) };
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
      note: (answer === 'yes' && note?.trim()) || null,
    });
    return { saved: true };
  }

  async addLink(orgId: string, shownOrgId: string, label: string, url: string) {
    this.assertShown(orgId, shownOrgId);
    const name = label.replace(/\s+/g, ' ').trim();
    if (!name) {
      throw new HttpException('Say where you’ll use the link, for example Instagram bio.', 400);
    }
    const page = this.pageFrom(url);
    // our address sends people on to a page the owner chose, so only for a
    // business that is a customer
    await this._planService.assertActive(orgId);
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
    if (!(await this._broughtRepository.changeLink(orgId, id, page))) {
      throw new HttpException('We couldn’t find that link.', 404);
    }
    return { saved: true };
  }

  private pageFrom(input: string) {
    const typed = input.trim();
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
    if (!validLink(url)) {
      throw new HttpException('Check the web address. It should look like www.yourbusiness.co.uk.', 400);
    }
    if (url.toLowerCase().startsWith(`${linkBase().toLowerCase()}/`)) {
      throw new HttpException('That’s already a counted link. Put in the page people should land on.', 400);
    }
    return url;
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
  // own account counts its clicks. Null when it's off or can't be made.
  async campaignAddress(orgId: string, campaignId: string, headline: string, url: string | null) {
    if (!broughtOn() || !url) return null;
    try {
      const link =
        (await this._broughtRepository.campaignLink(orgId, campaignId)) ||
        (await this.create(orgId, { campaignId, label: `Email: ${headline}`, url }));
      return this.address(link.code);
    } catch (e) {
      this._logger.error(`Could not make a counted link for campaign=${campaignId} org=${orgId}: ${(e as Error)?.message}`);
      return null;
    }
  }

  // Someone opened a counted link: the page to send them to, or null. A click
  // that couldn't be counted never keeps them waiting.
  async open(code: string, visit: Visit, now = new Date()) {
    const link = await this._broughtRepository.linkByCode(code.toLowerCase());
    if (!link) return null;
    if (isClick(visit)) {
      this._broughtRepository.addClick(link.organizationId, link.id, dayOf(now, captionTimezone())).catch((e) => {
        this._logger.error(`Could not count a click on link=${link.id}: ${(e as Error)?.message}`);
      });
    }
    // labelled for the website's own statistics, unless the owner did that
    if (/[?&]utm_source=/i.test(link.url)) return link.url;
    const source = link.label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'link';
    return taggedLink(link.url, source, 'link', { headline: link.label, startsOn: dayOf(link.createdAt, captionTimezone()) });
  }
}
