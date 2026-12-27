// OURS (2026-12-27): the phones that get notifications. A phone belongs to a
// person, not to a business: who gets a business's notices is worked out from
// its members each time, so someone who leaves stops getting them at once.
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import type { PhoneDto } from '@gitroom/nestjs-libraries/ours/phone/dtos/phone.dto';

// A lost or replaced phone stays until Apple or Google say it is gone, so one
// person keeps their latest few.
export const PHONES_EACH = 10;
// as long as a sign-in lasts (AuthService.jwt): the app tells us it is there
// each time it opens, so after this nobody is signed in on that phone
export const SIGNED_IN_MS = 365 * 24 * 60 * 60 * 1000;

const PREFERENCE = { success: 'onSuccess', fail: 'onFail', info: 'onInfo' } as const;
export type PhoneNoticeType = keyof typeof PREFERENCE;

const PHONE_SELECT = { token: true, platform: true, development: true } as const;

@Injectable()
export class PhoneRepository {
  constructor(
    private _phones: PrismaRepository<'oursPhone'>,
    private _members: PrismaRepository<'userOrganization'>
  ) {}

  // The same phone may have been signed in to another account before: it now
  // belongs to whoever is signed in.
  async save(userId: string, { token, platform, development = false, onSuccess, onFail, onInfo }: PhoneDto) {
    const data = { userId, platform, development, onSuccess, onFail, onInfo, seenAt: new Date() };
    await this._phones.model.oursPhone.upsert({
      where: { token }, create: { token, ...data }, update: data, select: { id: true },
    });
    const old = await this._phones.model.oursPhone.findMany({
      where: { userId }, orderBy: { seenAt: 'desc' }, skip: PHONES_EACH, select: { id: true },
    });
    if (old.length) await this._phones.model.oursPhone.deleteMany({ where: { userId, id: { in: old.map(({ id }) => id) } } });
  }

  remove(userId: string, token: string) {
    return this._phones.model.oursPhone.deleteMany({ where: { userId, token } });
  }

  // Apple or Google said the app is no longer on these phones.
  forget(tokens: string[]) {
    return this._phones.model.oursPhone.deleteMany({ where: { token: { in: tokens } } });
  }

  async phonesOf(orgId: string, type: PhoneNoticeType) {
    const members = await this._members.model.userOrganization.findMany({
      where: { organizationId: orgId, disabled: false, organization: { deletedAt: null }, user: { deletedAt: null } },
      select: { userId: true, user: { select: { sessionsValidAfter: true } } },
    });
    if (!members.length) return [];
    const signedIn = new Date(Date.now() - SIGNED_IN_MS);
    return this._phones.model.oursPhone.findMany({
      where: {
        [PREFERENCE[type]]: true,
        // a new password signs every phone out: it hears nothing until someone
        // signs in on it again
        OR: members.map(({ userId, user }) => ({
          userId, seenAt: { gt: user.sessionsValidAfter && user.sessionsValidAfter > signedIn ? user.sessionsValidAfter : signedIn },
        })),
      },
      select: PHONE_SELECT,
    });
  }
}
