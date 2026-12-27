// OURS (2026-12-27): the owner's list of posts waiting for their yes, the
// notes on them, and the emails about both. What keeps a waiting post from
// going out is sign.off.ts; approving one here is a calendar save by the
// owner, so it passes the same checks as Schedule in the editor.
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy,
} from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { oursEmailLayout } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { mediaOf } from '@gitroom/nestjs-libraries/ours/connector/connector.service';
import type { CalendarSession } from '@gitroom/nestjs-libraries/ours/plans/calendar.editor';
import { CalendarService, isPast } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { calendarStale } from '@gitroom/nestjs-libraries/ours/plans/calendar.version';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { NOT_INCLUDED } from '@gitroom/nestjs-libraries/ours/team/team.invite.service';
import { inOrder, parsed, settingsSet, signOffOn } from './sign.off';
import type { SignOffApproveDto, SignOffNoteDto, SignOffPersonDto } from './sign.off.dto';
import { dueSoonEmail, noteEmail, waitingEmail } from './sign.off.email';
import { SignOffRepository } from './sign.off.repository';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// long enough for someone sending several posts to end up in one email
const QUIET = 5 * MINUTE;
const DUE_SOON = 3 * HOUR;
const SEND_TIMEOUT = 10_000;

const NOT_WAITING = 'This post isn’t waiting for a yes any more. Refresh the page to see where it is now.';

type Open = Awaited<ReturnType<SignOffRepository['open']>>[number];

// The words as they will be published. Where the platform takes links or
// headings with their own words, the address shows as well.
const published = (editor: 'none' | 'normal' | 'markdown' | 'html' | undefined, content: string) =>
  stripHtmlValidation(editor === 'html' ? 'markdown' : editor || 'normal', content, true, false, !/<\/?[a-z][\s\S]*>/i.test(content)).trim();

// Settings can say things in public too (a first comment under another
// account), or change where a post shows (a story). The list has the title,
// the pictures and the words, and says when there is more to look at.
const USUAL: Record<string, unknown[]> = { post_type: ['post'], who_can_reply_post: ['everyone'] };
const moreToSee = (settings: Record<string, unknown>, automationId: string | null, parts: Pick<Open['parts'][number], 'content' | 'image' | 'delay'>[]) =>
  !!automationId ||
  settingsSet(settings).some(([key, value]) => key !== 'title' && !USUAL[key]?.includes(value)) ||
  parts.some((part) => !!part.delay || /<img\b/i.test(part.content || '') ||
    parsed<{ alt?: string; thumbnail?: string }[]>(part.image, []).some?.((media) => media?.alt || media?.thumbnail));

@Injectable()
export class SignOffService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly _logger = new Logger('SignOff');
  private _timer?: NodeJS.Timeout;
  private _running?: Promise<void>;

  constructor(
    private _repository: SignOffRepository,
    private _calendar: CalendarService,
    private _posts: PostsService,
    private _plans: PlanService,
    private _mail: EmailService,
    private _integrations: IntegrationManager
  ) {}

  onApplicationBootstrap() {
    if (!signOffOn()) return;
    this._timer = setInterval(() => void this.sweep(), MINUTE);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
  }

  private async included(orgId: string) {
    const { plan, status } = await this._plans.current(orgId);
    return status !== 'ended' && status !== 'trial-ended' && plan.teamMembers === true;
  }

  private async me(orgId: string, userId: string) {
    if (!signOffOn()) throw new NotFoundException();
    const me = await this._repository.member(orgId, userId);
    if (!me) throw new ForbiddenException();
    return me;
  }

  // What the menu, the calendar, the editor and Settings need to know. The
  // posts themselves are read only by the approvals page.
  async overview(orgId: string, userId: string) {
    const off = { on: false as const, owner: false, waits: false, included: false, people: [] as never[], marks: [] as never[] };
    if (!signOffOn()) return off;
    const me = await this._repository.member(orgId, userId);
    if (!me) return off;
    const [open, people, included] = await Promise.all([
      this._repository.marks(orgId),
      me.owner ? this._repository.people(orgId) : [],
      me.owner ? this.included(orgId) : false,
    ]);
    const drafts = await this._repository.stillDrafts(open.map((mark) => mark.postId), orgId);
    return { on: true as const, ...me, included, people, marks: open.flatMap(({ postId, status, askedBy }) =>
      drafts.has(postId) ? [{ postId, status, batch: drafts.get(postId)!, mine: askedBy === userId }] : []) };
  }

  async choose(orgId: string, me: string, userId: string, { waits, organizationId }: SignOffPersonDto) {
    if (organizationId !== orgId) throw new ConflictException('You’ve switched to another business. Refresh this page and try again.');
    const { owner } = await this.me(orgId, me);
    if (!owner) throw new ForbiddenException('Only the owner can choose whose posts they check.');
    // letting someone go ahead never needs a plan
    if (waits && !(await this.included(orgId))) throw new ForbiddenException(NOT_INCLUDED);
    if (!(await this._repository.choose(orgId, userId, waits))) throw new NotFoundException('They’re not in your team any more.');
    return { waits };
  }

  // The owner sees every post waiting for them; everyone else the ones they sent.
  async list(orgId: string, userId: string) {
    const { owner } = await this.me(orgId, userId);
    const open = await this._repository.open(orgId, owner ? {} : { askedBy: userId });
    const notes = await this._repository.notes(orgId, open.map((post) => post.id));
    const people = new Map(
      (await this._repository.users([...open.map((post) => post.request.askedBy), ...notes.map((note) => note.userId)])).map((p) => [p.id, p])
    );
    const nameOf = (id: string) => people.get(id)?.name || people.get(id)?.email || '';
    return open.map((post) => {
      const settings = parsed<Record<string, unknown>>(post.settings, {});
      const editor = this._integrations.getSocialIntegration(post.integration.providerIdentifier)?.editor;
      const { refreshNeeded, customName, ...channel } = post.integration;
      return {
        id: post.id,
        batch: post.batchId || post.group,
        status: post.request.status,
        askedAt: post.request.askedAt,
        askedBy: nameOf(post.request.askedBy),
        mine: post.request.askedBy === userId,
        asap: post.request.asap,
        date: post.publishDate,
        past: !post.request.asap && isPast(post.publishDate.toISOString()),
        repeats: post.intervalInDays,
        channel: { ...channel, name: customName || channel.name, disabled: channel.disabled || refreshNeeded },
        title: typeof settings.title === 'string' ? settings.title : '',
        more: moreToSee(settings, post.automationId, post.parts),
        version: this.version(post),
        parts: inOrder(post.id, post.parts).map((part) => ({
          id: part.id,
          text: published(editor, part.content || ''),
          images: mediaOf(part.image),
        })),
        notes: notes.filter((note) => note.postId === post.id).map((note) => ({
          id: note.id, text: note.text, at: note.createdAt, by: nameOf(note.userId), mine: note.userId === userId,
        })),
      };
    });
  }

  // The newest change of any part, which the calendar compares as it saves.
  private version(post: Open) {
    return new Date(Math.max(...post.parts.map((part) => +part.updatedAt)));
  }

  // The owner's yes to one post, exactly as they saw it.
  async approve(orgId: string, session: CalendarSession, postId: string, { version, now }: SignOffApproveDto) {
    const { owner } = await this.me(orgId, session.userId);
    if (!owner) throw new ForbiddenException('Only the owner can approve a post.');
    const [post] = await this._repository.open(orgId, { postId });
    if (!post) throw new ConflictException(NOT_WAITING);
    const asap = now || post.request.asap;
    const ordered = await this._posts.getPostsRecursively(postId, true, orgId, true);
    const [root] = ordered;
    if (!root || ordered.length !== post.parts.length) throw calendarStale(true);
    const calendarCheck = await this._calendar.openedCheck(orgId, root, session);
    const raw = {
      type: asap ? 'now' : 'schedule',
      shortLink: false,
      date: dayjs.utc(root.publishDate).format('YYYY-MM-DDTHH:mm:ss'),
      tags: ((root as { tags?: { tag: { id: string; name: string } }[] }).tags || []).map(({ tag }) => ({ value: tag.id, label: tag.name })),
      ...(root.intervalInDays ? { inter: root.intervalInDays } : {}),
      posts: [{
        integration: { id: root.integrationId },
        group: root.group,
        calendarVersion: new Date(version).toISOString(),
        ...(calendarCheck ? { calendarCheck } : {}),
        automationId: root.automationId || '',
        settings: parsed<Record<string, unknown>>(root.settings, {}),
        value: ordered.map((part) => ({
          id: part.id, content: part.content, delay: part.delay || 0, image: parsed<unknown[]>(part.image, []),
        })),
      }],
    };
    const [check] = await this._posts.validatePosts(orgId, raw.posts as Parameters<PostsService['validatePosts']>[1]);
    const wrong = check?.emptyContent ? 'Your post should have at least one character or one image.'
      : !check?.valid ? check?.settingsError || 'Please fix your settings'
      : check.errors !== true ? String(check.errors)
      : check.tooLong ? 'post is too long, please fix it' : '';
    if (wrong) throw new BadRequestException(`${check?.name || post.integration.name}: ${wrong}`);
    const body = await this._posts.mapTypeToPost(raw as unknown as CreatePostDto, orgId);
    const [saved] = await this._calendar.createPost(orgId, body, session, raw as unknown as CreatePostDto);
    if (!saved) throw calendarStale(true);
    return { postId: saved.postId, now: !!asap };
  }

  async note(orgId: string, userId: string, postId: string, { text, sendBack }: SignOffNoteDto) {
    const { owner } = await this.me(orgId, userId);
    const request = await this._repository.request(orgId, postId);
    // someone else's post is no different from one that isn't there
    if (!request || (!owner && request.askedBy !== userId)) throw new NotFoundException(NOT_WAITING);
    if (sendBack && !owner) throw new ForbiddenException('Only the owner can ask for a change.');
    if (!(await this._repository.note(orgId, postId, userId, text, !!sendBack))) throw new ConflictException(NOT_WAITING);
    return { saved: true };
  }

  // Their own post back to an ordinary draft.
  async takeBack(orgId: string, userId: string, postId: string) {
    await this.me(orgId, userId);
    if (!(await this._repository.takeBack(orgId, postId, userId))) throw new ConflictException(NOT_WAITING);
    return { takenBack: true };
  }

  // Never throws. One sweep at a time in this process.
  sweep(now = Date.now()): Promise<void> {
    if (!this._running) {
      this._running = this.run(now)
        .catch(() => this._logger.warn('Could not send the emails about waiting posts.'))
        .finally(() => (this._running = undefined));
    }
    return this._running;
  }

  private async run(now: number) {
    if (!signOffOn() || !this._mail.hasProvider()) return;
    // nothing older than a day: by then it is approved, deleted or known about
    const from = new Date(now - 24 * HOUR);
    const quiet = new Date(now - QUIET);
    const soon = await this._repository.dueDrafts(new Date(now), new Date(now + DUE_SOON));
    const [asked, due, notes] = await Promise.all([
      this._repository.untoldRequests(from, quiet), this._repository.unremindedRequests([...soon.keys()]),
      this._repository.untoldNotes(from, quiet),
    ]);
    const drafts = await this._repository.stillDrafts([...asked, ...notes].map((row) => row.postId));
    await this.tellOwners('toldAt', asked.filter((row) => drafts.has(row.postId)), drafts, now);
    await this.tellOwners('remindedAt', due, soon, now);
    await this.tellNotes(notes.filter((row) => drafts.has(row.postId)), now);
  }

  private async tellOwners(
    what: 'toldAt' | 'remindedAt', rows: { id: string; organizationId: string; postId: string; askedBy: string; askedAt: Date }[],
    batches: Map<string, string>, now: number
  ) {
    for (const orgId of new Set(rows.map((row) => row.organizationId))) {
      const mine = rows.filter((row) => row.organizationId === orgId);
      const ids = mine.map((row) => row.id);
      const count = new Set(mine.map((row) => batches.get(row.postId))).size;
      const at = new Date(now);
      const owner = await this._repository.owner(orgId);
      if (!owner || !(await this._repository.claim(what, ids, at))) continue;
      const from = (await this._repository.users(mine.map((row) => row.askedBy))).map((person) => person.email);
      const email = what === 'toldAt'
        ? waitingEmail({ business: owner.business, from, count })
        : dueSoonEmail({ business: owner.business, count });
      // a reminder is tried once, and the first email for an hour
      const failed = !(await this.send(owner.email, email));
      if (failed && what === 'toldAt') {
        await this._repository.release(mine.filter((row) => +row.askedAt > now - HOUR).map((row) => row.id), at);
      }
    }
  }

  // The owner's notes go to whoever sent the post, and theirs to the owner.
  private async tellNotes(
    rows: { id: string; organizationId: string; postId: string; userId: string; text: string; createdAt: Date }[], now: number
  ) {
    const mails = new Map<string, { orgId: string; from: string; to: string; ids: string[]; texts: string[] }>();
    for (const row of rows) {
      const [request, author, owner] = await Promise.all([
        this._repository.request(row.organizationId, row.postId),
        this._repository.member(row.organizationId, row.userId),
        this._repository.owner(row.organizationId),
      ]);
      const to = author?.owner ? request?.askedBy : owner?.id;
      if (!to || to === row.userId || !(await this._repository.member(row.organizationId, to))) continue;
      const key = [row.organizationId, row.userId, to].join(' ');
      const mail = mails.get(key) || { orgId: row.organizationId, from: row.userId, to, ids: [], texts: [] };
      mail.ids.push(row.id);
      // one note about a post for three channels is kept on each of them
      if (!mail.texts.includes(row.text)) mail.texts.push(row.text);
      mails.set(key, mail);
    }
    for (const { orgId, from, to, ids, texts } of mails.values()) {
      const at = new Date(now);
      const [people, owner] = await Promise.all([this._repository.users([from, to]), this._repository.owner(orgId)]);
      const writer = people.find((person) => person.id === from);
      const reader = people.find((person) => person.id === to);
      if (!writer || !reader || !owner || !(await this._repository.claimNotes(ids, at))) continue;
      if (!(await this.send(reader.email, noteEmail({ business: owner.business, from: writer.email, notes: texts })))) {
        const recent = rows.filter((row) => ids.includes(row.id) && +row.createdAt > now - HOUR);
        await this._repository.releaseNotes(recent.map((row) => row.id), at);
      }
    }
  }

  // One attempt with a time limit, as an invitation is sent. False only when
  // it certainly didn't go: one without an answer in time may still arrive, so
  // it isn't sent again. Provider errors can include the address.
  private async send(to: string, email: { subject: string; html: string; footer: string }) {
    const { FRONTEND_URL, EMAIL_FROM_NAME, EMAIL_FROM_ADDRESS } = process.env;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this._mail.emailService.sendEmail(
          to, email.subject, oursEmailLayout({ ...email, settingsUrl: `${FRONTEND_URL}/settings` }) ?? email.html + `<p>${email.footer}</p>`,
          EMAIL_FROM_NAME!, EMAIL_FROM_ADDRESS!
        ),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, SEND_TIMEOUT); }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
