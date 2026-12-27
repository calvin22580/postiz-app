// OURS (2026-12-27): the link page: what the owner keeps on it, and what a
// visitor sees. It goes online only when the owner or an admin says so.
import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isEmail } from 'class-validator';
import { channelSuffixes, labelText } from '@gitroom/helpers/ours/channel.label';
import { normaliseWebsiteUrl, UnsafeUrlError } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { COMPANY } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { LinkPageDto, PageLinkDto } from '@gitroom/nestjs-libraries/ours/link-page/dtos/link.page.dto';
import {
  isPhone,
  isReservedName,
  isWhatsApp,
  linkPageBase,
  linkPageOn,
  NAME,
  NAME_MAX,
  nameFrom,
  PageLink,
  PagePost,
  POSTS_SHOWN,
  PUBLIC_CHANNELS,
  PublicLinkPage,
  TITLE_MAX,
  URL_MAX,
} from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
import { LinkPageRepository, StoredLinkPage } from '@gitroom/nestjs-libraries/ours/link-page/link.page.repository';
import { calendarText } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { ProfileFieldKey, ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { platformName } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

const BUSINESS_SWITCHED =
  'You’ve switched to another business since this page opened. Reload the page to see it. Nothing was saved.';
const CHANGED_SINCE =
  'This page was changed somewhere else after you opened it, so nothing was saved. Reload the page to see the latest version.';

// The page a button opens: a web address, with https:// added when it was left
// out. A place on the page (#prices) is kept.
const linkAddress = (raw: string) => normaliseWebsiteUrl(raw).toString() + (/#.*$/.exec(raw.trim())?.[0] || '');

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
const refuse = (message: string): never => {
  throw new HttpException(message, 400);
};

@Injectable()
export class LinkPageService {
  constructor(
    private _linkPageRepository: LinkPageRepository,
    private _businessProfileService: BusinessProfileService,
    private _graphicService: GraphicService,
    private _planService: PlanService
  ) {}

  // The menu asks this on every page, so it reads nothing.
  status() {
    return { on: linkPageOn() };
  }

  private assertOn() {
    if (!linkPageOn()) throw new HttpException('Not found', 404);
  }

  private assertCanChange(orgId: string, canChange: boolean, seenOrgId: string) {
    this.assertOn();
    if (seenOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    if (!canChange) {
      throw new HttpException('Only the owner or an admin can change your link page.', 403);
    }
  }

  // The screen: the page as it is saved, or what the business has told us
  // already as a start. A start isn't saved or shown to anyone until the owner
  // saves it.
  async overview(orgId: string, canChange: boolean) {
    this.assertOn();
    const [page, channels] = await Promise.all([
      this._linkPageRepository.getPage(orgId),
      this._linkPageRepository.channels(orgId),
    ]);
    // told apart over all the channels, as on every other screen
    const suffixes = channelSuffixes(
      channels.map(({ id, name, customName, providerIdentifier, profile }) => ({
        id,
        name: customName || name,
        identifier: providerIdentifier,
        display: profile,
      }))
    );
    return {
      organizationId: orgId,
      canChange,
      // what the page's address starts with
      base: linkPageBase(),
      saved: !!page,
      online: !!page?.online,
      nameFixed: !!page?.firstOnlineAt,
      blocked: !!page?.blockedAt,
      page: page ? this.content(page) : await this.start(orgId),
      version: page?.updatedAt.toISOString() || null,
      channels: channels
        .filter(({ providerIdentifier }) => PUBLIC_CHANNELS.includes(providerIdentifier))
        .map(({ id, name, customName, providerIdentifier }) => ({
          id,
          label: labelText(customName || name, suffixes.get(id), platformName(providerIdentifier)),
        })),
    };
  }

  private content(page: StoredLinkPage) {
    const { name, title, intro, phone, whatsapp, email, postsFrom } = page;
    return { name, title, intro, phone, whatsapp, email, postsFrom, links: page.links as unknown as PageLink[] };
  }

  private async start(orgId: string) {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    const fields = profile?.fields as ProfileFields | undefined;
    const first = (key: ProfileFieldKey) => tidy(fields?.[key]?.claims[0]?.value || '');
    const title = first('businessName').slice(0, TITLE_MAX).trim();
    const phone = first('phone');
    const email = first('email');
    const website = profile?.websiteUrl;
    return {
      name: nameFrom(title),
      title,
      intro: '',
      phone: isPhone(phone) ? phone : '',
      whatsapp: '',
      email: isEmail(email) ? email : '',
      links: website ? [{ label: 'Our website', url: website }] : [],
      postsFrom: null as string | null,
    };
  }

  async save(orgId: string, canChange: boolean, body: LinkPageDto) {
    this.assertCanChange(orgId, canChange, body.organizationId);
    await this._planService.assertActive(orgId);
    const page = await this._linkPageRepository.getPage(orgId);
    if ((page?.updatedAt.toISOString() || null) !== (body.version || null)) throw new HttpException(CHANGED_SINCE, 409);
    if (page?.blockedAt && body.online) {
      throw new HttpException(`We’ve taken this page down. Write to ${COMPANY.contactEmail} if you think that’s a mistake.`, 403);
    }
    if (page?.firstOnlineAt && page.name !== body.name) {
      refuse('Your page has been online, so its address can’t change: it may be in your bio already.');
    }
    if (isReservedName(body.name) && page?.name !== body.name) {
      refuse('Please choose another address for your page.');
    }
    const [title, intro, phone, whatsapp, email] = [body.title, body.intro, body.phone, body.whatsapp, body.email].map(tidy);
    if (!title) refuse('Add the name of your business.');
    if (phone && !isPhone(phone)) refuse('That doesn’t look like a phone number.');
    if (whatsapp && !isWhatsApp(whatsapp)) {
      refuse('Start your WhatsApp number with its country code, for example +44 7700 900123.');
    }
    if (email && !isEmail(email)) refuse('That doesn’t look like an email address.');
    const links = body.links.map((link) => this.checkedLink(link));
    const postsFrom = body.postsFrom || null;
    // a channel that was disconnected since stays chosen, and shows nothing
    if (postsFrom && postsFrom !== page?.postsFrom) {
      const channels = await this._linkPageRepository.channels(orgId);
      if (!channels.some(({ id, providerIdentifier }) => id === postsFrom && PUBLIC_CHANNELS.includes(providerIdentifier))) refuse('We couldn’t find that channel. Please choose another.');
    }
    if (body.online && !phone && !whatsapp && !email && !links.length && !postsFrom) {
      refuse('Add at least one way to reach you before you put your page online.');
    }
    const saved = await this._linkPageRepository.save(orgId, page?.updatedAt || null, {
      name: body.name,
      title,
      intro,
      phone,
      whatsapp,
      email,
      links: links as unknown as Prisma.InputJsonValue,
      postsFrom,
      online: body.online,
      firstOnlineAt: page?.firstOnlineAt || (body.online ? new Date() : null),
    });
    if (!saved) {
      const holder = await this._linkPageRepository.byName(body.name);
      throw new HttpException(
        holder && holder.organizationId !== orgId ? 'Another business has that address. Try adding your town to it.' : CHANGED_SINCE,
        409
      );
    }
    return this.overview(orgId, canChange);
  }

  // Always works, also after the plan has ended, and leaves the words alone.
  async takeDown(orgId: string, canChange: boolean, seenOrgId: string) {
    this.assertCanChange(orgId, canChange, seenOrgId);
    await this._linkPageRepository.takeDown(orgId);
    return this.overview(orgId, canChange);
  }

  private checkedLink({ label, url }: PageLinkDto): PageLink {
    const words = tidy(label);
    if (!words) refuse('Say what each button opens.');
    try {
      const address = linkAddress(url);
      // longer once its accents are written as an address
      if (address.length > URL_MAX) refuse('One of your web addresses is too long.');
      return { label: words, url: address };
    } catch (e) {
      if (!(e instanceof UnsafeUrlError)) throw e;
      return refuse(`Check the web address for “${words}”. It should look like www.yourbusiness.co.uk.`);
    }
  }

  // The posts of the chosen channel, for the page and for its preview.
  async posts(orgId: string, postsFrom: string | null): Promise<PagePost[]> {
    this.assertOn();
    if (!postsFrom) return [];
    const seen = new Set<string>();
    return (await this._linkPageRepository.latestPosts(orgId, postsFrom))
      .flatMap((post) => {
        const { content, image, releaseURL } = post;
        const picture = isStillPublic(post) ? pictureOf(image!) : null;
        // a repeating post is shown once
        if (!picture || seen.has(picture)) return [];
        seen.add(picture);
        const text = Array.from(tidy(calendarText(content))).slice(0, 120).join('');
        return [{ image: picture, url: releaseURL!, text }];
      })
      .slice(0, POSTS_SHOWN);
  }

  // What a visitor sees, or a 404 that doesn't say why.
  async visit(name: string): Promise<PublicLinkPage> {
    const page = await this.shown(name);
    const [posts, kit] = await Promise.all([
      this.posts(page.organizationId, page.postsFrom),
      this._graphicService.getBrandKit(page.organizationId),
    ]);
    const { postsFrom, ...content } = this.content(page);
    return {
      ...content,
      posts,
      colour: kit.colour,
      logo: kit.hasLogo ? String(kit.updatedAt?.getTime() || 1) : null,
    };
  }

  async logo(name: string) {
    return this._graphicService.getLogo((await this.shown(name)).organizationId);
  }

  private async shown(name: string) {
    this.assertOn();
    const wanted = name.toLowerCase();
    if (wanted.length > NAME_MAX || !NAME.test(wanted)) throw new HttpException('Not found', 404);
    const page = await this._linkPageRepository.byName(wanted);
    if (!page?.online || page.blockedAt) throw new HttpException('Not found', 404);
    // gone as soon as the account is closed, not only once it's erased
    if (!(await this._linkPageRepository.isOpen(page.organizationId))) throw new HttpException('Not found', 404);
    return page;
  }
}

// Saving a sent post only changes our copy of it, so one changed after it went
// out may say something nobody published. Sending it writes the row once, and
// anything later is a change.
const SENT_MS = 10_000;

// An ordinary post, as it went out. Stories disappear, and trial reels are kept
// from the business's own followers.
export const isStillPublic = (post: { settings: string | null; publishedAt: Date | null; updatedAt: Date }) => {
  if (!post.publishedAt || +post.updatedAt - +post.publishedAt > SENT_MS) return false;
  try {
    const { post_type, is_trial_reel } = JSON.parse(post.settings || '{}') || {};
    return (!post_type || post_type === 'post') && String(is_trial_reel) !== 'true';
  } catch {
    return false;
  }
};

// The first picture of a post: a photo, or a video's own cover.
export const pictureOf = (image: string): string | null => {
  try {
    for (const { path, thumbnail } of JSON.parse(image) as { path?: string; thumbnail?: string }[]) {
      const picture = /\.mp4(\?|$)/i.test(path || '') ? thumbnail : path;
      if (picture && /^https?:\/\//.test(picture)) return picture;
    }
  } catch {
    // not a list of files
  }
  return null;
};
