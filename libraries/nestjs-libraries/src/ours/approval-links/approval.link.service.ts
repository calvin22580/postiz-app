// OURS (2026-12-24): approving a week's posts by a link, for someone without
// an account (ours/docs/approval-links.md). The owner picks the posts, their
// channels and the person. The link shows those posts and nothing else, and
// only with its code. A post that changes can't be approved by the link until
// the owner shares it again. Approving goes through CaptionService.approve, as in
// the app: the same checks, the same plan, and only the version they saw.
import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OursApprovalAnswer, type OursApprovalLink, type OursApprovalLinkPost, OursCaptionStatus } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { labelText } from '@gitroom/helpers/ours/channel.label';
import { CAPTION_PLATFORMS } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { CaptionService, changedSinceSeen, type SeenCaption, textVersion } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import {
  approvalLinksOn, CODE_ALPHABET, CODE_LENGTH, MAX_LINKS, MAX_NOTES_LENGTH, MAX_WRONG_CODES,
} from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.config';
import {
  ApproveSharedDto, AskForChangeDto, CreateApprovalLinkDto, ShareAgainDto,
} from '@gitroom/nestjs-libraries/ours/approval-links/dtos/approval.link.dto';
import { ApprovalLinkRepository, type SharedAs } from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.repository';

dayjs.extend(utc);
dayjs.extend(timezone);

type Week = NonNullable<Awaited<ReturnType<CaptionService['getWeek']>>['week']>;
type Caption = Week['captions'][number];
type Channels = Awaited<ReturnType<CaptionService['getChannels']>>['channels'];

const BUSINESS_SWITCHED =
  'You switched to another business in another tab or window, so nothing was changed. Reload this page first.';
const CHANGED_SINCE_SEEN = 'A post changed after you opened this page, so nothing was shared. Check your posts, then try again.';
// The same words whether a link never existed, ran out or was switched off
const ENDED = 'This link doesn’t work any more. Ask the person who sent it for a new one.';
const NOT_SCHEDULED =
  'We couldn’t schedule this post, so it isn’t approved. Please tell the person who sent you the link.';

const CHANGED = 'This post has changed since you opened it. Check it again first.';
// The answer may have been taken: never say that it wasn't
const UNSURE = 'We couldn’t check whether this post was scheduled. Open the link again to see.';

// between two notes about one post
const NEXT_NOTE = '\n\n';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
// The code's hash needs the token too, which isn't kept anywhere, so a copy
// of the table is no help in guessing the code.
const codeHash = (token: string, code: string) => hash(`${token}:${code}`);
const makeCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
// typed by hand: any case, with or without the dash
const cleanCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const waiting = (caption: Caption, minLeadMs: number) =>
  caption.status === OursCaptionStatus.PENDING_APPROVAL &&
  new Date(caption.scheduledFor).getTime() > Date.now() + minLeadMs;

const photoOf = (caption: Caption) => caption.graphic.photo?.version ?? null;
// kept as text: a photo's version can be bigger than a database Int
const keptPhoto = (version?: number | null) => (version == null ? null : String(version));
// exactly as the owner shared it: its words, picture, channel and time
const asShared = (caption: Caption, post: OursApprovalLinkPost) =>
  caption.version === post.sharedVersion && keptPhoto(photoOf(caption)) === post.sharedPhoto;
// the owner hasn't shared what it says now (approving a post ends this)
const unshared = (caption: Caption, post: OursApprovalLinkPost) =>
  caption.status !== OursCaptionStatus.APPROVED && !asShared(caption, post);

const stateOf = (link: Pick<OursApprovalLink, 'stoppedAt' | 'wrongCodes' | 'expiresAt'>) =>
  link.stoppedAt
    ? ('stopped' as const)
    : link.wrongCodes >= MAX_WRONG_CODES
    ? ('locked' as const)
    : link.expiresAt.getTime() <= Date.now()
    ? ('ended' as const)
    : ('working' as const);

const platformLabel = (key: string) => CAPTION_PLATFORMS.find((p) => p.key === key)?.label || key;

@Injectable()
export class ApprovalLinkService {
  private _logger = new Logger(ApprovalLinkService.name);

  constructor(
    private _repository: ApprovalLinkRepository,
    private _captionService: CaptionService,
    private _notificationService: NotificationService
  ) {}

  // The owner's side, on the weekly posts screen: this week's links, and what
  // was said. canManage: an owner or admin, who may hand approving to someone.
  async overview(orgId: string, canManage: boolean, userId: string) {
    const on = approvalLinksOn() && canManage;
    const { week } = on ? await this._captionService.getWeek(orgId) : { week: null };
    if (!week) return { organizationId: orgId, on, links: [] };
    const links = await this._repository.ofWeek(orgId, week.id);
    if (!links.length) return { organizationId: orgId, on, links: [] };
    const [posts, { channels }] = await Promise.all([
      this._repository.postsOf(orgId, links.map((link) => link.id)),
      this._captionService.getChannels(orgId),
    ]);
    // a link stops when its maker leaves or stops being an admin
    const makers = new Map<string, boolean>();
    for (const { userId: maker } of links) {
      if (!makers.has(maker)) makers.set(maker, !!(await this._repository.maker(orgId, maker)));
    }
    const captions = new Map(week.captions.map((caption) => [caption.id, caption]));
    return {
      organizationId: orgId,
      on,
      links: links.map((link) => ({
        id: link.id,
        name: link.name,
        expiresAt: link.expiresAt,
        openedAt: link.openedAt,
        state: stateOf(link) === 'working' && !makers.get(link.userId) ? ('left' as const) : stateOf(link),
        // only whoever made it can share a new version on it
        mine: link.userId === userId,
        posts: posts
          .filter((post) => post.linkId === link.id && captions.has(post.draftId))
          .map((post) => {
            const caption = captions.get(post.draftId)!;
            const { channel, place } = this.placeOf(channels, caption, post);
            return {
              id: post.draftId,
              place,
              real: !!channel?.platform,
              closed: caption.status === OursCaptionStatus.PENDING_APPROVAL && (!channel || !waiting(caption, week.minLeadMs)),
              // it waits for the owner to share it again
              changed: !!channel && waiting(caption, week.minLeadMs) && unshared(caption, post),
              // the same words, on a picture drawn or touched up since
              pictureOnly: textVersion(caption.version) === textVersion(post.sharedVersion),
              answer: this.answerOf(post, caption),
            };
          }),
      })),
    };
  }

  // The token and code are shown this once: only their hashes are kept.
  async create(orgId: string, canManage: boolean, userId: string, body: CreateApprovalLinkDto) {
    this.assertOwner(orgId, canManage, body.organizationId);
    const [{ week, captions }, { channels }] = await Promise.all([
      this.seenNow(orgId, body.posts),
      this._captionService.getChannels(orgId),
    ]);
    const posts = body.posts.map((post, index): SharedAs => {
      const { platform } = captions[index];
      const channel = channels.find((c) => c.id === post.integrationId);
      // the name too: it's what the person is told they are saying yes to
      const unnamed = channel?.choose && !(post.choice?.trim() && post.choiceName?.trim());
      if (!channel || (channel.platform && channel.platform !== platform) || unnamed) {
        throw new BadRequestException(`Choose a channel for your ${platformLabel(platform)} posts first.`);
      }
      return {
        draftId: post.id,
        integrationId: channel.id,
        choice: (channel.choose && post.choice?.trim()) || null,
        choiceName: (channel.choose && post.choiceName?.trim()) || null,
        sharedVersion: post.version,
        sharedPhoto: keptPhoto(post.photoVersion),
      };
    });
    const token = makeSecureId(43);
    const code = makeCode();
    const made = await this._repository.create(
      orgId,
      {
        id: randomUUID(),
        weekId: week.id,
        userId,
        name: body.name,
        tokenHash: hash(token),
        codeHash: codeHash(token, code),
        expiresAt: new Date(Math.max(...captions.map((caption) => new Date(caption.scheduledFor).getTime()))),
      },
      posts
    );
    if (made === 'full') throw new BadRequestException(`You have ${MAX_LINKS} links on already. Switch one off first.`);
    if (made === 'closed') throw new NotFoundException();
    // after the "#", so the token stays in the browser: it is never in a
    // web server's log or passed on to another site
    return {
      url: `${process.env.FRONTEND_URL}/p/approve#${token}`,
      code: `${code.slice(0, CODE_LENGTH / 2)}-${code.slice(CODE_LENGTH / 2)}`,
      ...(await this.overview(orgId, canManage, userId)),
    };
  }

  // A post changed since it was shared, and the owner has looked at it again.
  // Only whoever made the link: it stops when they leave, and so does this.
  async shareAgain(orgId: string, canManage: boolean, userId: string, id: string, body: ShareAgainDto) {
    this.assertOwner(orgId, canManage, body.organizationId);
    const { week } = await this.seenNow(orgId, body.posts);
    const link = (await this._repository.ofWeek(orgId, week.id)).find((made) => made.id === id);
    if (!link || stateOf(link) !== 'working') {
      throw new BadRequestException('This link has stopped working. Make a new one to share these posts.');
    }
    if (link.userId !== userId) {
      throw new ForbiddenException('Only the person who made this link can share a new version on it. You can make your own link.');
    }
    const onLink = new Set((await this._repository.postsOf(orgId, [id])).map((post) => post.draftId));
    if (body.posts.some((post) => !onLink.has(post.id))) throw changedSinceSeen(CHANGED_SINCE_SEEN);
    await this._repository.shareAgain(
      orgId,
      id,
      body.posts.map((post) => ({ draftId: post.id, sharedVersion: post.version, sharedPhoto: keptPhoto(post.photoVersion) }))
    );
    return this.overview(orgId, canManage, userId);
  }

  async stop(orgId: string, canManage: boolean, userId: string, id: string, shownOrgId: string) {
    this.assertOwner(orgId, canManage, shownOrgId);
    await this._repository.stop(orgId, id);
    return this.overview(orgId, canManage, userId);
  }

  // The visitor's side. Which link this is, and the business as the person
  // who made it would be signed in to it. Every request brings the token and
  // the code, so there is no session to steal or to leave open.
  async enter(token: unknown, typedCode: unknown) {
    if (!approvalLinksOn() || typeof token !== 'string' || !token || token.length > 100) {
      throw new NotFoundException(ENDED);
    }
    const link = await this._repository.byToken(hash(token));
    const org = link && (await this._repository.maker(link.organizationId, link.userId));
    if (!link || !org) throw new NotFoundException(ENDED);
    const code = typeof typedCode === 'string' && typedCode.length <= 50 ? cleanCode(typedCode) : '';
    if (!timingSafeEqual(Buffer.from(codeHash(token, code)), Buffer.from(link.codeHash))) {
      // nothing typed, or too short to be a code, isn't a guess
      if (code.length === CODE_LENGTH) await this._repository.wrongCode(link.organizationId, link.id);
      throw new ForbiddenException('That code isn’t right. Check it with the person who sent you the link.');
    }
    return { link, org };
  }

  // What the link shows: its own posts, never the rest of the week. Reading
  // it changes nothing but when it was first opened.
  async view(link: OursApprovalLink, businessName: string) {
    await this._repository.opened(link.organizationId, link.id);
    const { week, shared } = await this.shared(link);
    const { channels } = await this._captionService.getChannels(link.organizationId);
    return {
      businessName,
      timezone: week?.timezone ?? null,
      // labelled as on the owner's own screen (caption.card.tsx)
      writtenByAi: !!week && !week.demo,
      posts: shared.map(({ caption, post }) => {
        const { calendar } = caption;
        const { channel, place } = this.placeOf(channels, caption, post);
        // approved, then deleted, put back to a draft or failed in the calendar
        const pulled = !!calendar && (calendar.deleted || calendar.state === 'DRAFT' || calendar.state === 'ERROR');
        const state =
          caption.status === OursCaptionStatus.APPROVED
            ? pulled ? ('closed' as const) : ('approved' as const)
            : !waiting(caption, week!.minLeadMs) || !channel
            ? ('closed' as const)
            : asShared(caption, post) ? ('waiting' as const) : ('changed' as const);
        // what the owner writes once it's pulled back is theirs again too
        const hidden = pulled || unshared(caption, post);
        const { path, photo, layout } = caption.graphic;
        // the picture itself comes from picture() until the post has its own
        const drawn = caption.status === OursCaptionStatus.PENDING_APPROVAL && !!(photo || layout);
        return {
          id: caption.id,
          version: caption.version,
          platform: platformLabel(caption.platform),
          channel: place,
          // a Sandbox channel: nothing is published
          test: calendar?.sandbox ?? (channel ? !channel.platform : false),
          sent: calendar?.state === 'PUBLISHED',
          when: this.when(calendar?.publishDate ?? caption.scheduledFor, week!.timezone),
          text: hidden ? null : calendar?.edited ? calendar.text : caption.text,
          // the owner changed the words in the calendar after it was approved
          edited: !!calendar?.edited,
          picture: !hidden && (path || drawn),
          photoVersion: photoOf(caption),
          checkFirst: hidden ? [] : caption.notInProfile,
          state,
          answer: this.answerOf(post, caption),
        };
      }),
    };
  }

  async picture(link: OursApprovalLink, id: string) {
    const { caption, post } = await this.sharedPost(link, id);
    // drawn as it is now, so never for an approved post: that has its own
    if (caption.status !== OursCaptionStatus.PENDING_APPROVAL || !asShared(caption, post)) throw changedSinceSeen(CHANGED);
    return this._captionService.getGraphic(link.organizationId, id);
  }

  async approve(link: OursApprovalLink, businessName: string, body: ApproveSharedDto) {
    const { caption, post, week } = await this.sharedPost(link, body.id);
    // The version the owner shared, the one this person saw and (checked again
    // as it is approved) the post as it is now are all the same one.
    if (caption.status === OursCaptionStatus.PENDING_APPROVAL && !asShared(caption, post)) throw changedSinceSeen(CHANGED);
    if (body.version !== post.sharedVersion || keptPhoto(body.photoVersion) !== post.sharedPhoto) throw changedSinceSeen(CHANGED);
    // switched off, or its maker has left, since this request came in
    if (
      !(await this._repository.byToken(link.tokenHash)) ||
      !(await this._repository.maker(link.organizationId, link.userId))
    ) {
      throw new NotFoundException(ENDED);
    }
    // approved already, by them (a second press) or by the owner
    if (caption.status === OursCaptionStatus.APPROVED) return this.view(link, businessName);
    try {
      await this._captionService.approve(
        link.organizationId,
        post.draftId,
        post.integrationId,
        post.choice ?? undefined,
        body.version,
        null,
        body.photoVersion
      );
    } catch (error) {
      // changed since they saw it, or answered elsewhere: they look again
      if (error instanceof HttpException && error.getStatus() === 409) throw error;
      this._logger.error(`Approving draft=${post.draftId} by link=${link.id} failed: ${(error as Error)?.message}`);
      // A refusal (the plan, the channel) schedules nothing. Anything else can
      // fail after the post is scheduled, so look before saying no.
      const refused = error instanceof HttpException;
      const now = refused ? null : (await this.sharedPost(link, body.id).catch(() => null))?.caption;
      const scheduled = now?.status === OursCaptionStatus.APPROVED && !!now.postId;
      if (!refused && !scheduled && now?.status !== OursCaptionStatus.PENDING_APPROVAL) {
        await this.tell(link, `${body.name} tried to approve ${this.named(caption, week)}, and we couldn’t check whether it was scheduled. Open your weekly posts to see.`);
        throw new ServiceUnavailableException(UNSURE);
      }
      if (!scheduled) {
        // for the owner to sort out
        await this.tell(link, `${body.name} tried to approve ${this.named(caption, week)}, but we couldn’t schedule it. Open your weekly posts to approve it yourself.`);
        throw new BadRequestException(NOT_SCHEDULED);
      }
    }
    await this.recordApproval(link, post, body);
    await this.tell(link, `${body.name} approved ${this.named(caption, week)}. It’s scheduled.`);
    return this.view(link, businessName);
  }

  async askForChange(link: OursApprovalLink, businessName: string, body: AskForChangeDto) {
    const { caption, post, week } = await this.sharedPost(link, body.id);
    if (
      !waiting(caption, week.minLeadMs) || !asShared(caption, post) || body.version !== post.sharedVersion ||
      keptPhoto(body.photoVersion) !== post.sharedPhoto
    ) {
      throw changedSinceSeen(CHANGED);
    }
    // One more thing to change joins what is still to do, so the owner gets
    // both. The same note again (a second press) is one note.
    const earlier = this.answerOf(post, caption);
    const stands = earlier?.kind === OursApprovalAnswer.CHANGE && !earlier.changedSince ? earlier : null;
    const notes = stands?.note?.split(NEXT_NOTE) ?? [];
    const note = stands && stands.by !== body.name ? `${body.name}: ${body.note}` : body.note;
    if (notes.includes(note)) return this.view(link, businessName);
    const all = [...notes, note].join(NEXT_NOTE);
    if (all.length > MAX_NOTES_LENGTH) {
      throw new BadRequestException('That’s a lot of changes to one post. Please talk to the person who sent you the link.');
    }
    const saved = await this._repository.askForChange(link.organizationId, link.id, post.draftId, post.answeredAt, {
      answeredBy: stands?.by ?? body.name,
      version: body.version,
      photo: post.sharedPhoto,
      note: all,
    });
    // approved, or another note came in, in the meantime
    if (!saved) throw changedSinceSeen(CHANGED);
    await this.tell(link, `${body.name} asked for a change to ${this.named(caption, week)}. Open your weekly posts to read it.`);
    return this.view(link, businessName);
  }

  private assertOwner(orgId: string, canManage: boolean, shownOrgId: string) {
    if (!approvalLinksOn()) throw new NotFoundException();
    if (shownOrgId !== orgId) {
      throw new ConflictException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true });
    }
    if (!canManage) throw new ForbiddenException('Only the owner or an admin can share posts for approval.');
  }

  // The posts the owner chose, exactly as they are on their screen, and only
  // ones they could approve themselves now.
  private async seenNow(orgId: string, seen: SeenCaption[]) {
    const { week } = await this._captionService.getWeek(orgId);
    if (!week || new Set(seen.map((post) => post.id)).size !== seen.length) throw changedSinceSeen(CHANGED_SINCE_SEEN);
    const captions = seen.map((post) => {
      const caption = week.captions.find((c) => c.id === post.id);
      if (
        !caption || !waiting(caption, week.minLeadMs) || caption.version !== post.version ||
        photoOf(caption) !== (post.photoVersion ?? null)
      ) {
        throw changedSinceSeen(CHANGED_SINCE_SEEN);
      }
      return caption;
    });
    return { week, captions };
  }

  // Where a post on a link goes. Once approved, wherever it went: the owner
  // can approve it in the app too, on another channel than the link's.
  private placeOf(channels: Channels, caption: Caption, post: OursApprovalLinkPost) {
    const channelId = (caption.status === OursCaptionStatus.APPROVED && caption.channelId) || post.integrationId;
    const channel = channels.find((c) => c.id === channelId);
    // approved in the app, it may have gone to another board or Discord channel
    const byLink = caption.status !== OursCaptionStatus.APPROVED || post.answer === OursApprovalAnswer.APPROVED;
    const choiceName = byLink && channelId === post.integrationId && post.choiceName;
    return {
      channel,
      place: channel ? [labelText(channel.name, channel.suffix), choiceName].filter(Boolean).join(', ') : null,
    };
  }

  // The link's posts that the weekly screen still has. A week written since
  // replaces them, and a rejected post isn't going out.
  private async shared(link: OursApprovalLink) {
    const { week } = await this._captionService.getWeek(link.organizationId);
    if (!week || week.id !== link.weekId) return { week: null, shared: [] };
    const posts = new Map(
      (await this._repository.postsOf(link.organizationId, [link.id])).map((post) => [post.draftId, post])
    );
    return {
      week,
      shared: week.captions
        .filter((caption) => posts.has(caption.id) && caption.status !== OursCaptionStatus.REJECTED)
        .map((caption) => ({ caption, post: posts.get(caption.id)! })),
    };
  }

  private async sharedPost(link: OursApprovalLink, id: string) {
    const { week, shared } = await this.shared(link);
    const found = shared.find(({ caption }) => caption.id === id);
    if (!week || !found) throw new NotFoundException('This post isn’t on this link any more.');
    return { week, ...found };
  }

  // The post is scheduled by now, so a failure here is logged, not thrown.
  private async recordApproval(link: OursApprovalLink, post: OursApprovalLinkPost, body: ApproveSharedDto) {
    try {
      await this._repository.approved(link.organizationId, link.id, post.draftId, {
        answeredBy: body.name, version: body.version, photo: post.sharedPhoto,
      });
    } catch (error) {
      this._logger.error(`Could not save who approved draft=${post.draftId} by link=${link.id}: ${(error as Error)?.message}`);
    }
  }

  // In the app only, no email. Never the reason an answer fails.
  private async tell(link: OursApprovalLink, message: string) {
    try {
      await this._notificationService.inAppNotification(link.organizationId, 'Your weekly posts', message);
    } catch (error) {
      this._logger.error(`Could not notify org=${link.organizationId} about link=${link.id}: ${(error as Error)?.message}`);
    }
  }

  private named(caption: Caption, week: Week) {
    return `your ${platformLabel(caption.platform)} post for ${this.when(caption.scheduledFor, week.timezone)}`;
  }

  private when(at: Date | string, tz: string) {
    return dayjs(at).tz(tz).format('dddd DD/MM/YYYY [at] HH:mm');
  }

  private answerOf(post: OursApprovalLinkPost, caption: Caption) {
    if (!post.answer) return null;
    return {
      kind: post.answer,
      by: post.answeredBy,
      note: post.note,
      // the owner has changed the words or the photo since they were asked to
      // (a new brand colour gives the post a new version too, but isn't an answer)
      changedSince:
        post.answer === OursApprovalAnswer.CHANGE &&
        caption.status === OursCaptionStatus.PENDING_APPROVAL &&
        (textVersion(post.version ?? '') !== textVersion(caption.version) || post.photo !== keptPhoto(photoOf(caption))),
    };
  }
}
