// OURS (2026-12-27): the link page: what the owner keeps on it, and what a
// visitor sees. It goes online only when the owner or an admin says so.
import { HttpException, Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { normaliseWebsiteUrl, UnsafeUrlError } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { LinkPageDto, PageLinkDto } from '@gitroom/nestjs-libraries/ours/link-page/dtos/link.page.dto';
import {
  isPhone,
  isReservedName,
  isWhatsApp,
  linkPageBase,
  linkPageOn,
  nameFrom,
  PageLink,
  PagePost,
  POSTS_SHOWN,
  PublicLinkPage,
} from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
import { LinkPageRepository, StoredLinkPage } from '@gitroom/nestjs-libraries/ours/link-page/link.page.repository';
import { calendarText } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { ProfileFieldKey, ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';

const BUSINESS_SWITCHED =
  'You’ve switched to another business since this page opened. Reload the page to see it. Nothing was saved.';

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

  // The screen: the page as it is saved, or what the business has told us
  // already as a start. A start isn't saved or shown to anyone until the owner
  // saves it.
  async overview(orgId: string, canChange: boolean) {
    this.assertOn();
    const [page, channels] = await Promise.all([
      this._linkPageRepository.getPage(orgId),
      this._linkPageRepository.channels(orgId),
    ]);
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
      channels: channels.map(({ id, name, customName, providerIdentifier }) => ({
        id,
        name: customName || name,
        identifier: providerIdentifier,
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
    const title = first('businessName').slice(0, 60).trim();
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
    this.assertOn();
    if (body.organizationId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    if (!canChange) {
      throw new HttpException('Only the owner or an admin can change your link page.', 403);
    }
    const page = await this._linkPageRepository.getPage(orgId);
    // taking a page down always works, also after the plan has ended
    if (body.online || !page?.online) await this._planService.assertActive(orgId);
    if (page?.blockedAt && body.online) {
      throw new HttpException('We’ve taken this page down. Write to support@kanosena.com if you think that’s a mistake.', 403);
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
      if (!channels.some(({ id }) => id === postsFrom)) refuse('We couldn’t find that channel. Please choose another.');
    }
    if (body.online && !phone && !whatsapp && !email && !links.length && !postsFrom) {
      refuse('Add at least one way to reach you before you put your page online.');
    }
    const saved = await this._linkPageRepository.save(orgId, {
      name: body.name,
      title,
      intro,
      phone,
      whatsapp,
      email,
      links: links as unknown as { label: string; url: string }[],
      postsFrom,
      online: body.online,
      firstOnlineAt: page?.firstOnlineAt || (body.online ? new Date() : null),
    });
    if (!saved) {
      throw new HttpException('Another business has that address. Try adding your town to it.', 409);
    }
    return this.overview(orgId, canChange);
  }

  private checkedLink({ label, url }: PageLinkDto): PageLink {
    const words = tidy(label);
    if (!words) refuse('Say what each button opens.');
    try {
      return { label: words, url: linkAddress(url) };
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
      .flatMap(({ id, content, image, releaseURL }) => {
        const picture = pictureOf(image!);
        // a repeating post is shown once
        if (!picture || seen.has(picture)) return [];
        seen.add(picture);
        const text = Array.from(tidy(calendarText(content))).slice(0, 120).join('');
        return [{ id, image: picture, url: releaseURL!, text }];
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
    const page = await this._linkPageRepository.byName(name.toLowerCase());
    if (!page?.online || page.blockedAt) throw new HttpException('Not found', 404);
    return page;
  }
}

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
