// OURS (2026-12-23): lets an assistant schedule a draft once the owner has said
// yes to it in the chat. Off unless the business is named in
// OURS_MCP_CONNECTOR_SCHEDULE, and only for a connection whose owner ticked it.
//
// The server never sees the chat, so it can't prove that anyone said yes. This
// is a standing permission, held in by what the server can check:
// - the assistant must first read the whole draft back (show), and the code it
//   gets works only for that version, that connection and one day;
// - the scheduling call repeats the channel, time and opening words, so an app
//   that asks before a tool runs shows its owner something they can check;
// - only drafts this connection saved, once each, on the platforms named, at
//   least 15 minutes ahead and up to a daily limit;
// - pictures and videos must be settled files from the media library, because a
//   file elsewhere could change after it was shown;
// - the owner hears at once, by email and in the app, with how to stop it.
// The save is the calendar editor's own (CalendarService), so plan limits, Page
// holds, locks and stale checks all apply.
import { ConflictException, HttpException, Injectable, Logger } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import type { SocialProvider } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { calendarSession, type CalendarRequest } from '@gitroom/nestjs-libraries/ours/plans/calendar.editor';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { channelLabel } from '@gitroom/nestjs-libraries/ours/publishing/channel.availability';
import type { ConnectorCaller } from './connector.caller';
import { connectorName, frontendUrl, reviewUrl, SCHEDULING_LIMITS, schedulingAllowed, schedulingPlatforms } from './connector.config';
import { ConnectorScheduleRepository } from './connector.schedule.repository';
import { ConnectorService } from './connector.service';
import { draftWarnings } from './connector.tools';

dayjs.extend(utc);
dayjs.extend(timezone);

const { leastNoticeMinutes, postsADay } = SCHEDULING_LIMITS;
const DAY = 24 * 60 * 60 * 1000;
const NOTICE_TIMEOUT = 5000;

const IN_CALENDAR = 'The owner can schedule it in the calendar editor.';
export const SCHEDULING_OFF = `Scheduling from an assistant is not switched on for this business. ${IN_CALENDAR}`;
export const OTHER_CONNECTION =
  `This connection can schedule only the drafts it saved itself. ${IN_CALENDAR} Or delete the draft and save it again from here.`;
export const ONCE_ONLY =
  'This connection has already scheduled this post, or tried to, and gets one go at each. If it is still a draft, the owner can schedule it in the calendar editor.';
export const CHANGED =
  'Nothing was scheduled. The draft, or what this connection may do, has changed since the owner saw it. Show the owner the draft again and wait for a new yes.';
export const NOT_CONFIRMED = 'We could not confirm whether this post was scheduled. Check the calendar before trying again.';

const refused = (message: string) => new HttpException(message, 409);

export type ShownDraft = {
  id: string; approvalCode: string; channel: string; publishesAt: string; openingWords: string;
};

// The words as the platform will receive them: the same call as the workflow's
// activity (apps/orchestrator/src/activities/post.activity.ts).
const isPlain = (content: string) => !/<\/?[a-z][\s\S]*>/i.test(content);
const wordsSent = (provider: SocialProvider, content: string, settings: unknown) =>
  stripHtmlValidation(provider.editor, content, true, false, isPlain(content), provider.mentionFormat, !!provider.inlineImages?.(settings));

// What a chat would show differently from what is posted. HTML outside a <p> is
// sent with its codes showing, and a chat may tidy them away again.
const showsCodes = (text: string) => /&(?:[a-z][a-z\d]*|#\d+|#x[\da-f]+);|<\/?[a-z][^>]*>/i.test(text);
// The same for **bold**, _italics_, [a link](address) and # a heading, except
// where the platform turns them into the real thing too.
const showsMarkdown = (text: string) =>
  /(?<![\w*/@#])(\*{1,3}|_{1,3}|~~|`)(?!\s|\1).{0,500}?\S\1(?!\w)|\[[^\]\n]{1,500}\]\([^)\s]{1,500}\)|^#{1,6} /m.test(text);
// Swapped for another post's live link as this one is sent (updateTags).
const linksToPost = (part: unknown) => JSON.stringify(part).includes('(post:');

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const openingOf = (text: string) => Array.from(oneLine(text)).slice(0, 80).join('') || '(no words)';

// An app names itself when it registers, so keep its name to one short line.
const appName = (name?: string | null) => oneLine(name || '').slice(0, 60) || 'An assistant';

@Injectable()
export class ConnectorScheduleService {
  private readonly logger = new Logger('Connector');

  constructor(
    private _repository: ConnectorScheduleRepository,
    private _connector: ConnectorService,
    private _calendar: CalendarService,
    private _calendarRows: CalendarRepository,
    private _posts: PostsService,
    private _integrations: IntegrationService,
    private _providers: IntegrationManager,
    private _notifications: NotificationService
  ) {}

  // Remember which connection saved these drafts. Without it a draft can only
  // be scheduled in the calendar.
  async saved(orgId: string, caller: ConnectorCaller, postIds: string[]) {
    if (!schedulingAllowed(orgId)) return;
    const connection = await this._repository.connection(orgId, caller);
    if (connection) await this._repository.saved(orgId, caller, appName(connection.oauthApp?.name), postIds);
  }

  // Everything the owner has to see before saying yes, and the code that lets
  // this connection schedule exactly that. No code while something is wrong.
  async show(orgId: string, caller: ConnectorCaller, id: string) {
    const { shown, problems, sign } = await this.open(orgId, caller, id);
    if (problems.length) return { ...shown, problems };
    const at = String(Date.now());
    return { ...shown, approvalCode: `${at}.${sign(at)}` };
  }

  async schedule(orgId: string, caller: ConnectorCaller, given: ShownDraft) {
    const { id } = given;
    const draft = await this.open(orgId, caller, id);
    if (draft.problems.length) throw refused(`Nothing was scheduled. ${draft.problems.join(' ')}`);
    const { shown, body, session, app } = draft;

    const [, at, code] = /^(\d{13})\.([a-f0-9]{64})$/.exec(given.approvalCode) || [];
    const age = Date.now() - Number(at);
    if (!code || !(age >= 0 && age <= DAY) || !timingSafeEqual(Buffer.from(code), Buffer.from(draft.sign(at)))) {
      throw refused(CHANGED);
    }
    const same = (['channel', 'publishesAt', 'openingWords'] as const).every((key) => oneLine(given[key]) === oneLine(shown[key]));
    if (!same) {
      throw refused('Nothing was scheduled. The channel, time or opening words are not the ones showDraftForApproval returned. Repeat them exactly, as the owner saw them.');
    }

    const scheduledAt = new Date();
    const claimed = await this._repository.claim(orgId, id, caller.connectionId, {
      scheduledAt, publishDate: new Date(shown.publishesAtUtc), shownAt: new Date(Number(at)),
      shownHash: createHash('sha256').update(JSON.stringify(shown)).digest('hex'),
    });
    if (!claimed) throw refused(ONCE_ONLY);
    const release = () => this._repository.release(orgId, id, caller.connectionId, scheduledAt);
    const today = await this._repository.scheduledSince(orgId, new Date(+scheduledAt - DAY)).catch(async (e) => {
      await release();
      throw e;
    });
    if (today > postsADay) {
      await release();
      throw refused(`Nothing was scheduled. Assistants can schedule up to ${postsADay} posts a day for this business. ${IN_CALENDAR}`);
    }

    try {
      await this._calendar.createPost(orgId, body, session);
    } catch (e) {
      // Every conflict is raised before the save commits. After anything else,
      // the post itself says whether it was saved.
      if (e instanceof ConflictException) {
        await release();
        throw refused(CHANGED);
      }
      const [post] = await this._posts.getPostsRecursively(id, false, orgId, true).catch((): undefined[] => []);
      if (post?.state === 'DRAFT') {
        await release();
        throw e;
      }
      if (post?.state !== 'QUEUE') throw refused(NOT_CONFIRMED);
    }
    this.logger.log(`Assistant connection ${caller.connectionId} scheduled post ${id} for ${orgId}`);
    await this.tell(orgId, caller, { app, givenBy: draft.givenBy, shown });
    return { id, status: 'scheduled' as const, channel: shown.channel, publishesAt: shown.publishesAt, calendar: this.day(shown.publishesAtUtc) };
  }

  private async open(orgId: string, caller: ConnectorCaller, id: string) {
    if (!schedulingAllowed(orgId)) throw refused(SCHEDULING_OFF);
    const connection = await this._repository.connection(orgId, caller);
    if (!connection) throw refused('This connection has ended. The owner can connect it again.');
    const [root] = await this._posts.getPostsRecursively(id, false, orgId, true);
    if (!root) throw refused('Post not found');
    if (root.parentPostId) throw refused('This id belongs to a comment, pass the id of the main post');
    if (root.state !== 'DRAFT') {
      throw refused(root.state === 'QUEUE'
        ? `This post is already scheduled for ${this.localTime(root.publishDate)}. Nothing was changed.`
        : 'This post is not a waiting draft. Nothing was changed.');
    }
    const saved = await this._repository.post(orgId, id);
    if (root.creationMethod !== 'MCP' || saved?.connectionId !== caller.connectionId) throw refused(OTHER_CONNECTION);
    if (saved.scheduledAt) throw refused(ONCE_ONLY);

    // The calendar's own check of who is editing, tied to this connection's
    // bearer in place of a browser session.
    const session = calendarSession(orgId, {
      headers: { auth: caller.token }, user: connection.user,
    } as unknown as CalendarRequest);
    const opened = await this._calendar.getPostsByGroup(orgId, root.group, session);
    const [main] = opened.posts;
    const channel = main && await this._integrations.getIntegrationById(orgId, main.integrationId);
    if (main?.id !== id || !channel) throw refused(CHANGED);
    const provider = this._providers.getSocialIntegration(channel.providerIdentifier);

    const { __type, automationId, ...settings } = opened.settings;
    // Loaded by the repository, though upstream's type leaves them out.
    const { tags = [] } = main as { tags?: { tag: { name: string } }[] };
    const value = opened.posts.map((part) => ({
      id: part.id, content: part.content, delay: part.delay,
      image: (part.image as Record<string, any>[]).map(({ id: mediaId, path, alt, thumbnail, thumbnailTimestamp }) => ({
        id: mediaId, path, alt, thumbnail, thumbnailTimestamp,
      })),
    }));
    const problems = await this.problems(orgId, {
      when: main.publishDate, platform: channel.providerIdentifier, channelId: channel.id,
      // a "plug" comments or reposts once this one is out: set on the post, or
      // on the channel for all its posts
      special: !!main.intervalInDays || !!automationId || Object.keys(settings).some((key) => key.includes('plug-')) ||
        (await this._integrations.getPlugs(orgId, channel.id)).length > 0,
      settings, value, session,
    });

    let body: CreatePostDto | undefined;
    if (!problems.length) {
      try {
        // As the calendar editor sends it (manage.modal.tsx), for this channel only.
        body = await this._posts.mapTypeToPost({
          type: 'schedule', shortLink: false, date: main.publishDate.toISOString(),
          tags: tags.map(({ tag }) => ({ label: tag.name, value: tag.name })),
          posts: [{
            integration: { id: channel.id }, group: opened.group, settings, value,
            ...('calendarCheck' in opened ? { calendarCheck: opened.calendarCheck } : {}),
            calendarVersion: new Date(Math.max(...opened.posts.map((part) => +part.updatedAt))).toISOString(),
          }],
        } as unknown as CreatePostDto, orgId);
        // The check above cleans HTML. Words without any would get "&amp;" for
        // "&" and be posted that way, so they stay as they were saved.
        body.posts[0].value.forEach((part, i) => {
          if (isPlain(value[i].content)) part.content = value[i].content;
        });
      } catch (e) {
        if (!(e instanceof HttpException)) throw e;
        problems.push(`Some of its details need checking. ${IN_CALENDAR}`);
      }
    }
    // As they will be saved: the check above also converts settings.
    const { __type: _type, ...sent } = (body?.posts[0].settings ?? settings) as Record<string, unknown>;
    const parts = body?.posts[0].value ?? value;
    const [first, ...replies] = parts.map((part) => ({
      text: wordsSent(provider, part.content, sent),
      attachments: part.image.map(({ path, alt, thumbnail }) => ({
        path, ...(alt ? { alt } : {}), ...(thumbnail ? { thumbnail } : {}),
      })),
    }));
    if ([first, ...replies].some((part) => !part.text.trim() && !part.attachments.length)) {
      problems.push('It has no words and no picture.');
    }
    if ([first, ...replies].some((part) => showsCodes(part.text) || (provider.editor !== 'markdown' && showsMarkdown(part.text)))) {
      problems.push(`Its words would be posted with formatting codes showing. Save it again as plain text, or in <p> paragraphs. ${IN_CALENDAR}`);
    }
    if (linksToPost([parts.map((part) => part.content), sent])) {
      problems.push(`It links to another post, and that link is only filled in when it is sent. ${IN_CALENDAR}`);
    }
    const shown = {
      id, channel: `${channelLabel(channel)} (${oneLine(provider.name)})`,
      publishesAt: this.localTime(main.publishDate), publishesAtUtc: main.publishDate.toISOString(),
      openingWords: openingOf(first.text), ...first,
      replies: replies.map((reply, i) => ({ ...reply, delayMinutes: value[i + 1].delay || 0 })),
      settings: sent,
    };
    // Every change in the calendar moves updatedAt, and internalId is the
    // account itself, whatever the channel is called.
    const version = JSON.stringify([
      opened.group, channel.id, channel.internalId, shown, parts, opened.posts.map((part) => part.updatedAt),
    ]);
    return {
      body: body!, session, problems, shown, version,
      app: appName(connection.oauthApp?.name), givenBy: connection.user.email,
      sign: (at: string) => createHmac('sha256', caller.token)
        .update(JSON.stringify(['connector-schedule', orgId, caller.connectionId, id, at, version])).digest('hex'),
    };
  }

  private async problems(orgId: string, draft: {
    when: Date; platform: string; channelId: string; special: boolean; settings: Record<string, unknown>;
    value: { content: string; image: { path: string; alt?: string; thumbnail?: string }[] }[];
    session: ReturnType<typeof calendarSession>;
  }) {
    const { when, platform, channelId, special, settings, value, session } = draft;
    const files = value.flatMap((part) => part.image.flatMap(({ path, thumbnail }) => thumbnail ? [path, thumbnail] : [path]));
    const [availability, held, settled, warnings, plan] = await Promise.all([
      this._connector.channelAvailability(orgId),
      this._calendarRows.pages(orgId, [channelId], session),
      this._repository.settledMedia(orgId, files),
      draftWarnings(this._posts, orgId, [{
        integrationId: channelId, date: when.toISOString(),
        settings: Object.entries(settings).map(([key, v]) => ({ key, value: v })),
        postsAndComments: value.map(({ content, image }) => ({ content, attachments: image })),
      }]),
      this._connector.savingAllowed(orgId),
    ]);
    const channel = availability.channels[channelId];
    return [
      +when < Date.now() + leastNoticeMinutes * 60 * 1000 &&
        `Its time has passed or is less than ${leastNoticeMinutes} minutes away. Agree a later time with the owner and save a new draft.`,
      !schedulingPlatforms().includes(platform) && `Assistants cannot schedule on this platform. ${IN_CALENDAR}`,
      channel?.status !== 'ready' && 'The channel is not ready. The owner can check it in the calendar.',
      channel?.restriction,
      held.size > 0 && 'Publishing to this channel is on hold. The owner can check it in the calendar.',
      special && `It repeats or has an automation. ${IN_CALENDAR}`,
      (files.some((path) => !settled.has(path)) || value.some(({ content }) => /<img\b/i.test(content))) &&
        `A picture or video is not in the media library, or is still being processed. ${IN_CALENDAR}`,
      ...warnings,
      !plan.allowed && plan.reason,
    ].filter((problem): problem is string => !!problem);
  }

  // Never throws: the post is already scheduled. Everyone in the business sees
  // the note in the app. Whoever connected the assistant, and the owner, also
  // get an email, whatever their email settings say, because it is their chance
  // to stop the post. Only the email names the member's address.
  private async tell(orgId: string, caller: ConnectorCaller, { app, givenBy, shown }: {
    app: string; givenBy: string; shown: { channel: string; publishesAt: string; publishesAtUtc: string; openingWords: string };
  }) {
    const subject = `${app} scheduled a post on ${shown.channel}`;
    const day = this.day(shown.publishesAtUtc);
    const lines = (member: string) => [
      `${app} scheduled a post using the access given by ${member}.`,
      `It goes out on ${shown.channel} on ${shown.publishesAt}.`,
      `It starts: “${shown.openingWords}”.`,
    ];
    const actions = (member: string) => [
      ['To stop it, open the post in the calendar and delete it or save it as a draft:', day],
      // each member sees and disconnects only their own apps
      [`To stop ${app} scheduling, ${member} can disconnect it under AI assistants in ${connectorName()}:`, reviewUrl()],
    ];
    const attempt = async (what: string, run: () => Promise<unknown>) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          run(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), NOTICE_TIMEOUT); }),
        ]);
      } catch {
        this.logger.warn(`Assistant scheduling: ${what} for ${orgId} could not be sent.`);
      } finally {
        clearTimeout(timer);
      }
    };
    const html = [
      ...lines(givenBy).map((line) => `<p>${escapeHtml(line)}</p>`),
      ...actions(givenBy).map(([text, link]) => `<p>${escapeHtml(text)} <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`),
    ].join('');
    const member = 'the person who connected it';
    await Promise.all([
      attempt('a note', () => this._notifications.inAppNotification(orgId, subject, [...lines(member), ...actions(member).flat()].join(' '))),
      attempt('an email', async () => {
        const emails = await this._repository.emails(orgId, caller.userId);
        await Promise.all(emails.map((email) => this._notifications.sendEmail(email, subject, html)));
      }),
    ]);
  }

  private localTime(date: Date) {
    const zone = captionTimezone();
    return `${dayjs(date).tz(zone).format('dddd DD/MM/YYYY [at] HH:mm')} (${zone})`;
  }

  private day(date: string) {
    const day = dayjs(date).tz(captionTimezone()).format('YYYY-MM-DD');
    return `${frontendUrl()}/launches?display=day&startDate=${day}&endDate=${day}`;
  }
}
