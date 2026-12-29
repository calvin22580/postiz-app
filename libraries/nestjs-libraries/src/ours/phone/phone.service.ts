// OURS (2026-12-27): what our iPhone and Android apps need besides the
// calendar's own routes: which channels they can write for, and notifications
// (ours/docs/phone-apps.md). Off unless OURS_PHONE_APPS is "true".
import { createHash } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { appleKeys, googleKeys, oldestPhoneApp, phoneAppsOn } from '@gitroom/nestjs-libraries/ours/phone/phone.config';
import { PHONE_CHANNEL_NAMES, PHONE_CHANNELS } from '@gitroom/nestjs-libraries/ours/phone/phone.channels';
import { pushToPhones, type PhoneNotice } from '@gitroom/nestjs-libraries/ours/phone/phone.push';
import { PhoneNoticeType, PhoneRepository } from '@gitroom/nestjs-libraries/ours/phone/phone.repository';
import type { PhoneDto } from '@gitroom/nestjs-libraries/ours/phone/dtos/phone.dto';

const BODY_LENGTH = 180;

// Apple and Google don't let an app point to buying a plan somewhere else, so
// a phone leaves out the sentence that sends an owner to our plan page. Both
// apps do the same with the server's messages and the bell.
const PLAN_PAGE = /(^|[.!?]\s+)[^.!?]*\bPlan and usage\b[^.!?]*[.:!?]?/g;

// Notices are written for the bell and for emails: they can hold a little
// HTML and a long web address, neither of which belongs on a lock screen. Nor
// do the few words that only introduce the address.
const ADDRESS = /https?:\/\/[^\s<"]+/.source;
const ONLY_FOR_IT = new RegExp(`(^|[.!?]\\s+)(?:See them|[^.!?:]*\\bhere):\\s*${ADDRESS}`, 'g');

// The page of our own app that a notice leads to, so a tap can open the same
// thing there.
const pageIn = (message: string) => {
  const site = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  const address = new RegExp(ADDRESS, 'g');
  const own = site && (message.match(address) || []).find((x) => x.startsWith(`${site}/`));
  return own ? own.slice(site.length).replace(/[.,;:!?)]+$/, '') : '';
};

export const phoneNotice = (orgId: string, subject: string, message: string, type: PhoneNoticeType): PhoneNotice => {
  const plain = (text: string) => text
    .replace(/<[^>]*>/g, ' ').replace(ONLY_FOR_IT, '$1').replace(/:\s*https?:\/\/\S+/g, '.').replace(/\s*(?:\bat\s+)?https?:\/\/\S+/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  const title = plain(subject);
  const page = pageIn(message);
  const body = plain(plain(message).replace(PLAN_PAGE, '$1')) || title;
  // whole characters: half an emoji isn't text
  const letters = [...body];
  return {
    id: createHash('sha256').update(JSON.stringify([orgId, subject, message])).digest('hex').slice(0, 32),
    title,
    // a published post's notice says the same thing twice
    body: body === title ? 'Tap to see it.' : letters.length > BODY_LENGTH ? letters.slice(0, BODY_LENGTH).join('').trimEnd() + '…' : body,
    data: { type, organizationId: orgId, ...(page ? { page } : {}) },
  };
};

@Injectable()
export class PhoneService {
  private readonly _logger = new Logger(PhoneService.name);

  constructor(private _phoneRepository: PhoneRepository) {}

  overview() {
    if (!phoneAppsOn()) return { on: false };
    return {
      on: true,
      oldest: oldestPhoneApp(),
      timezone: captionTimezone(),
      // asking for permission makes no sense while nothing can be sent
      notifications: { iphone: !!appleKeys(), android: !!googleKeys() },
      channels: PHONE_CHANNELS,
      names: PHONE_CHANNEL_NAMES,
    };
  }

  async savePhone(userId: string, body: PhoneDto) {
    if (!phoneAppsOn()) throw new NotFoundException();
    await this._phoneRepository.save(userId, body);
    return { saved: true };
  }

  // Works while the apps are off too: signing out must always stop them.
  async removePhone(userId: string, token: string) {
    await this._phoneRepository.remove(userId, token);
    return { removed: true };
  }

  // Called for every notice the app gives a business. Never throws and never
  // waits: a push service that is slow or down must not hold up a post.
  notify(orgId: string, subject: string, message: string, type: PhoneNoticeType) {
    if (!phoneAppsOn()) return;
    this.push(orgId, subject, message, type).catch((err) =>
      this._logger.error(`Phone notifications failed for org=${orgId}: ${err?.message}`)
    );
  }

  private async push(orgId: string, subject: string, message: string, type: PhoneNoticeType) {
    const phones = await this._phoneRepository.phonesOf(orgId, type);
    if (!phones.length) return;
    const gone = await pushToPhones(phones, phoneNotice(orgId, subject, message, type));
    if (gone.length) await this._phoneRepository.forget(gone);
  }
}
