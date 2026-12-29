// OURS (2026-12-22): the guided first week (ours/docs/guided-first-week.md):
// where a new owner has got to between sign-up and a full first week. Every
// step comes from what has really happened in the workspace, never from a
// click on "done".
import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { OursFirstWeek, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { channelLabels } from '@gitroom/helpers/ours/channel.label';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { STANDARD_TRIAL_DAYS } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { platformName } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { FirstWeekAnswerDto, RemindersDto } from './dtos/first.week.dto';
import {
  DAY, firstWeekFrom, heardOn, NOTE_LENGTH, QUESTIONS, questionsOn, QUIET_BEFORE_TRIAL_END, REMINDER_DAYS, REMINDER_HOURS, REMINDER_WORDING,
  reminderProvider,
  STILL_STARTING, VISIT_EVERY, WEEK_DAYS,
} from './first.week.config';
import { FirstWeekRepository } from './first.week.repository';

dayjs.extend(utc);
dayjs.extend(timezone);

type Channel = Awaited<ReturnType<FirstWeekRepository['channels']>>[number];
type Post = Awaited<ReturnType<FirstWeekRepository['posts']>>[number];

// A first charge that is declined shows within a day or so of the trial's
// end; until then "active" doesn't mean anyone has paid.
const PAID_AFTER = 2 * DAY;

// Each channel's label, with its platform where another has the same name: a
// business's Page and its Instagram usually do, and no icon says which here.
const spokenLabels = (channels: Channel[]) => {
  const own = channelLabels(channels.map((c) => ({ id: c.id, name: c.customName || c.name, identifier: c.providerIdentifier, display: c.profile })));
  const names = [...own.values()];
  return new Map(channels.map(({ id, providerIdentifier }) => {
    const label = own.get(id)!;
    return [id, names.indexOf(label) === names.lastIndexOf(label) ? label : `${label} (${platformName(providerIdentifier)})`];
  }));
};
const andList = (names: string[]) => [names.slice(0, -1).join(', '), ...names.slice(-1)].filter(Boolean).join(' and ');

// The post to show: one that is out, else the next one due, else one that
// didn't go out.
const pickPost = (posts: Post[]) =>
  posts.find((p) => p.state === 'PUBLISHED') ?? posts.find((p) => p.state === 'QUEUE') ?? posts[posts.length - 1];

// channel: every channel it is on, or will go to. channelReady: whether they
// could all take it now; if not, channel names the ones that can't. refused:
// the ones it didn't reach, when it is out on others.
const shownPost = (
  post: Post | undefined, copies: Awaited<ReturnType<FirstWeekRepository['sentTogether']>>, ready: Set<string>, labels: Map<string, string>
) => {
  if (!post) return null;
  const on = (state: string) => copies.filter((c) => c.state === state && labels.has(c.integrationId)).map((c) => c.integrationId);
  const names = (ids: string[]) => andList(ids.map((id) => labels.get(id)!));
  const together = on(post.state);
  const refused = post.state === 'PUBLISHED' ? on('ERROR').filter((id) => !together.includes(id)) : [];
  const stuck = together.filter((id) => !ready.has(id));
  return {
    state: post.state === 'PUBLISHED' ? 'published' as const : post.state === 'QUEUE' ? 'waiting' as const : 'failed' as const,
    at: (post.state === 'PUBLISHED' ? post.publishedAt ?? post.publishDate : post.publishDate).toISOString(),
    url: post.state === 'PUBLISHED' && /^https:\/\//.test(post.releaseURL ?? '') ? post.releaseURL : null,
    channel: names(post.state === 'QUEUE' && stuck.length ? stuck : together) || post.integration.customName || post.integration.name,
    channelReady: together.length ? !stuck.length : ready.has(post.integration.id),
    refused: refused.length
      ? { channel: names(refused), at: copies.find((c) => c.state === 'ERROR' && c.integrationId === refused[0])!.publishDate.toISOString() }
      : null,
  };
};

// What the owner still has to do before their first post is out.
const nextStep = (connected: boolean, ready: boolean, post: ReturnType<typeof shownPost>) =>
  post?.state === 'published' ? null
    : post?.state === 'waiting' ? (post.channelReady ? 'wait' as const : 'reconnect' as const)
    : post?.state === 'failed' ? 'failed' as const
    : ready ? 'post' as const
    : connected ? 'reconnect' as const
    : 'channel' as const;

// The stop link in a reminder carries the row's id with our signature, so it
// works without signing in and says nothing about the owner.
const stopSignature = (id: string) => {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error('JWT_SECRET is not set');
  return createHmac('sha256', secret).update('first-week-stop:' + id).digest('hex');
};
export const stopToken = (id: string) => `${id}.${stopSignature(id)}`;

@Injectable()
export class FirstWeekService {
  constructor(
    private _repository: FirstWeekRepository,
    private _integrationService: IntegrationService,
    private _integrationManager: IntegrationManager
  ) {}

  // Where the workspace is now, with any new milestone saved. Null when it
  // isn't part of the guided week.
  async current(orgId: string, now = new Date()) {
    const from = firstWeekFrom();
    if (!from) return null;
    let row = await this._repository.find(orgId);
    if (!row) {
      const signedUpAt = await this._repository.signedUpAt(orgId);
      if (!signedUpAt || signedUpAt < from) return null;
      row = await this._repository.enrol(orgId);
      if (!row) return null;
    }
    const [plan, found, posts, days] = await Promise.all([
      this._repository.plan(orgId), this._repository.channels(orgId), this._repository.posts(orgId), this.daysPlanned(orgId),
    ]);
    if (!plan || plan.carriedTrialEndsAt) return null;
    const labels = spokenLabels(found);
    const channels = found.map((channel) => ({
      id: channel.id, name: channel.customName || channel.name, label: labels.get(channel.id)!, identifier: channel.providerIdentifier,
      state: this.channelState(channel),
    }));
    const ready = new Set(channels.filter((c) => c.state === 'ready').map((c) => c.id));

    const hasPlan = plan.status !== 'none';
    const trialEndsAt = plan.trialEndsAt ?? row.trialEndsAt;
    // "canceling" once the trial or the period is over is no plan any more
    const stops = plan.periodEnd ?? plan.trialEndsAt;
    const over = plan.status === 'none' || (plan.status === 'canceling' && !!stops && stops <= now);
    const published = posts.find((p) => p.state === 'PUBLISHED');
    const seen: Partial<OursFirstWeek> = {
      // OURS (2026-12-25): the plan's own start: not every trial is as long as today's
      startedAt: row.startedAt ?? (!hasPlan ? null : trialEndsAt ? plan.planStartedAt ?? new Date(+trialEndsAt - STANDARD_TRIAL_DAYS * DAY) : now),
      trialEndsAt,
      channelAt: row.channelAt ?? found.find((c) => ready.has(c.id))?.createdAt ?? null,
      scheduledAt: row.scheduledAt ?? posts[0]?.createdAt ?? null,
      publishedAt: row.publishedAt ?? (published ? published.publishedAt ?? published.publishDate : null),
      weekAt: row.weekAt ?? (days >= WEEK_DAYS ? now : null),
      // no trial, no waiting: that plan was paid for at the checkout
      paidAt: row.paidAt ?? (plan.status === 'active' && (!trialEndsAt || +now >= +trialEndsAt + PAID_AFTER) ? now : null),
    };
    // The one step that can be taken back: an owner who carries on after all.
    seen.leftAt = seen.startedAt && (over || plan.status === 'canceling') ? row.leftAt ?? now : null;
    const data = Object.fromEntries(
      Object.entries(seen).filter(([key, value]) => +(value ?? 0) !== +((row as OursFirstWeek)[key as keyof OursFirstWeek] ?? 0))
    ) as Prisma.OursFirstWeekUpdateManyMutationInput;
    // a plan that starts is looked at now, for a prompt welcome, and so is one
    // that carries on after the sweep had finished with it
    if (data.startedAt || (!row.checkAt && row.leftAt && !seen.leftAt)) data.checkAt = now;
    if (Object.keys(data).length) await this._repository.update(orgId, data);

    const picked = pickPost(posts);
    const post = shownPost(picked, picked ? await this._repository.sentTogether(orgId, picked) : [], ready, labels);
    return {
      row: { ...row, ...seen } as OursFirstWeek, over, unpaid: plan.status === 'past_due', channels, post,
      // the plan's currency while its free trial runs and will charge at the end, for the welcome email
      trial: plan.status === 'trialing' ? { currency: plan.currency, planId: plan.planId } : null,
      days, next: nextStep(!!seen.channelAt, ready.size > 0, post),
    };
  }

  // The owner's screen. Everyone else, and every workspace that isn't part of
  // the guided week, gets "off" and sees the app as it always was.
  async overview(orgId: string, isOwner: boolean, now = new Date()) {
    const week = isOwner ? await this.current(orgId, now) : null;
    if (!week) return { on: false as const };
    const { row } = week;
    const plan = !row.startedAt ? 'none' as const : week.over ? 'over' as const : week.unpaid ? 'unpaid' as const : 'on' as const;
    return {
      on: true as const,
      organizationId: orgId,
      // shown in the menu and under other screens until it's done or put away
      active: !row.dismissedAt && !(row.publishedAt && row.weekAt),
      dismissed: !!row.dismissedAt,
      plan,
      steps: {
        trial: plan === 'on', channel: !!row.channelAt, post: !!row.scheduledAt, published: !!row.publishedAt, week: !!row.weekAt,
      },
      channels: week.channels,
      post: week.post,
      days: week.days,
      daysNeeded: WEEK_DAYS,
      reminders: {
        on: !!reminderProvider() && !!row.reminders && !row.remindersStoppedAt && !row.publishedAt,
        ask: this.asksAboutReminders(row, now),
        wording: REMINDER_WORDING,
      },
      question: await this.question(row, now),
    };
  }

  // Someone who puts the guide away doesn't want emails about it either.
  async dismiss(orgId: string, isOwner: boolean, shownOrgId: string) {
    const { row } = await this.ownWeek(orgId, isOwner, shownOrgId);
    const now = new Date();
    await this._repository.update(orgId, {
      dismissedAt: now, ...(row.reminders ? { remindersStoppedAt: row.remindersStoppedAt ?? now } : {}),
    });
    return this.overview(orgId, isOwner);
  }

  // Keeps who answered, when and the words they saw. A "yes" that is taken
  // back later keeps that record, with the time it stopped.
  async setReminders(orgId: string, isOwner: boolean, userId: string, { on, organizationId }: RemindersDto) {
    const { row } = await this.ownWeek(orgId, isOwner, organizationId);
    if (on && !reminderProvider()) throw new NotFoundException();
    const now = new Date();
    await this._repository.update(orgId, !on && row.reminders
      ? { remindersStoppedAt: row.remindersStoppedAt ?? now }
      : { reminders: on, remindersUserId: userId, remindersAt: now, remindersWording: REMINDER_WORDING, remindersStoppedAt: null });
    return this.overview(orgId, isOwner);
  }

  async answer(orgId: string, isOwner: boolean, body: FirstWeekAnswerDto) {
    await this.ownWeek(orgId, isOwner, body.organizationId);
    if (!(body.question === 'heard' ? heardOn() : questionsOn())) throw new NotFoundException();
    if (body.choice && !QUESTIONS[body.question].choices.some((c) => c.key === body.choice)) throw new BadRequestException();
    await this._repository.answer(orgId, {
      question: body.question, choice: body.choice || null, note: body.note?.trim() || null,
    });
    return this.overview(orgId, isOwner);
  }

  // From the link in a reminder: no sign-in, and the same answer whether or
  // not the workspace still exists.
  async stopReminders(token: unknown) {
    const [id, signature, ...rest] = typeof token === 'string' ? token.split('.') : [];
    const given = Buffer.from(signature || '');
    const expected = Buffer.from(id ? stopSignature(id) : '');
    if (!id || rest.length || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new BadRequestException();
    }
    await this._repository.stopReminders(id);
    return { stopped: true };
  }

  // Nothing is saved for a business the screen wasn't showing.
  private async ownWeek(orgId: string, isOwner: boolean, shownOrgId: string) {
    if (!isOwner) throw new ForbiddenException();
    if (shownOrgId !== orgId) throw new ConflictException();
    const week = await this.current(orgId);
    if (!week) throw new NotFoundException();
    return week;
  }

  // Different days with a post, as far as the week needs. One look for each
  // day, so a day with hundreds of posts counts the same as any other.
  private async daysPlanned(orgId: string) {
    const zone = captionTimezone();
    let from: Date | undefined;
    for (let days = 0; days < WEEK_DAYS; days++) {
      const next = await this._repository.nextPlanned(orgId, from);
      if (!next) return days;
      from = dayjs.tz(dayjs(next).tz(zone).add(1, 'day').format('YYYY-MM-DD'), zone).toDate();
    }
    return WEEK_DAYS;
  }

  private channelState(channel: Channel) {
    const provider = this._integrationManager.getSocialIntegration(channel.providerIdentifier);
    return this._integrationService.needsPageSelection(channel, provider) || channel.inBetweenSteps ? 'unfinished' as const
      : channel.refreshNeeded ? 'reconnect' as const
      : channel.disabled ? 'off' as const
      : 'ready' as const;
  }

  // Asked once, while a reminder could still be sent.
  private asksAboutReminders(row: OursFirstWeek, now: Date) {
    return !!reminderProvider() && row.reminders === null && !!row.startedAt && !row.leftAt && !row.publishedAt && !row.dismissedAt &&
      +now < +row.startedAt + (REMINDER_DAYS[REMINDER_DAYS.length - 1] - 1) * DAY &&
      !!row.trialEndsAt && +this.firstReminder(now) < +row.trialEndsAt - QUIET_BEFORE_TRIAL_END;
  }

  // When a reminder has surely gone after a yes now: a day later, in the hours
  // they are sent (remindersDue in first.week.emails.ts), with time for two
  // visits, because one may come just before they can.
  private firstReminder(now: Date) {
    const zone = captionTimezone();
    const next = dayjs(+now + DAY).tz(zone);
    const done = next.add(2 * VISIT_EVERY, 'millisecond');
    if (next.hour() >= REMINDER_HOURS.from && done.hour() < REMINDER_HOURS.until && done.isSame(next, 'day')) return done.toDate();
    const day = next.hour() < REMINDER_HOURS.from ? next : next.add(1, 'day');
    const opens = dayjs.tz(`${day.format('YYYY-MM-DD')} ${String(REMINDER_HOURS.from).padStart(2, '0')}:00`, zone);
    return new Date(+opens + 2 * VISIT_EVERY);
  }

  // The question to ask now, if any: how they heard of us, until day 3 and
  // not while they are still setting up on the first day; one on day 3; one
  // when they have paid or cancelled. Each is asked for a while, not for
  // ever. Without a free trial there was no staying to decide.
  private async question(row: OursFirstWeek, now: Date) {
    if (!questionsOn() || !row.startedAt) return null;
    const ended = row.leftAt ?? row.paidAt;
    const early = +now < +row.startedAt + 3 * DAY;
    const key = row.leftAt ? 'leave' as const : ended ? 'stay' as const : early ? 'heard' as const : 'start' as const;
    const asks = ended ? +now < +ended + 30 * DAY && !!(row.leftAt || row.trialEndsAt)
      : !early || (heardOn() && (!!row.scheduledAt || +now >= +row.startedAt + DAY));
    if (!asks) return null;
    const answered = await this._repository.answered(row.organizationId);
    if (answered.includes(key) || (ended && answered.some((a) => a === 'stay' || a === 'leave'))) return null;
    const { title, noteLabel, choices } = QUESTIONS[key];
    return { key, title: key === 'start' && !row.publishedAt ? STILL_STARTING : title, choices, noteLabel, noteLength: NOTE_LENGTH };
  }
}
