// OURS (2026-12-27): the free "three posts" page's rows, one per preview, and
// its attempt limits. The database keeps only a digest of the visitor's token,
// so a copy of it opens nobody's posts. Redis only sees keyed digests.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TRIAL_ATTEMPT, trialSource } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { NotUsed, THREE_POSTS_DAYS, ThreePost, ThreePostsFrom, ThreePostsProblem } from '@gitroom/helpers/ours/three.posts';

const PREFIX = 'ours:three-posts:v1';
const HOUR = 60 * 60;
const DAY = 24 * HOUR;

interface Limit {
  key: string;
  limit: number;
  seconds: number;
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

const digest = (purpose: string, value: string) => {
  if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
  return createHmac('sha256', process.env.JWT_SECRET!).update(`kanosena-three-posts-${purpose}-v1\0${value}`).digest('hex');
};

const json = (value?: object[]) => value as unknown as Prisma.InputJsonValue | undefined;

const PREVIEW = {
  id: true,
  state: true,
  problem: true,
  website: true,
  about: true,
  businessName: true,
  demo: true,
  posts: true,
  notUsed: true,
  createdAt: true,
} satisfies Prisma.OursThreePostsSelect;

@Injectable()
export class ThreePostsRepository {
  constructor(private _previews: PrismaRepository<'oursThreePosts'>) {}

  // Every try counts here. Room for several people, as many phones on mobile
  // data share one address, but never for all of a day's previews.
  fromNetwork(ip: string) {
    return this.attempt([{ key: `network:${digest('network', trialSource(ip))}`, limit: 10, seconds: DAY }]);
  }

  // Limits visitors share, so only for a person: a script could otherwise use
  // them up for everyone. Photos have no website to count.
  forPerson(host?: string) {
    return this.attempt([
      ...(host ? [{ key: `website:${digest('website', host)}`, limit: 3, seconds: DAY }] : []),
      { key: 'all', limit: 30, seconds: HOUR },
    ]);
  }

  // True when the attempt may go ahead. Fails closed without Redis.
  private async attempt(limits: Limit[]) {
    return (await strictRedis(() => ioRedis.eval(
      TRIAL_ATTEMPT, limits.length, ...limits.map((l) => `${PREFIX}:${l.key}`),
      ...limits.map((l) => l.limit), ...limits.map((l) => l.seconds)
    ))) === 1;
  }

  async create({ website, about }: ThreePostsFrom, demo: boolean) {
    const token = randomBytes(32).toString('base64url');
    const { id } = await this._previews.model.oursThreePosts.create({
      data: {
        tokenHash: tokenHash(token), website, about, demo,
        expiresAt: new Date(Date.now() + THREE_POSTS_DAYS * DAY * 1000),
      },
      select: { id: true },
    });
    return { id, token };
  }

  writing(id: string) {
    return this.update(id, { state: 'WRITING' });
  }

  ready(id: string, businessName: string | null, posts: ThreePost[], notUsed?: NotUsed[]) {
    return this.update(id, { state: 'READY', businessName, posts: json(posts), notUsed: json(notUsed) });
  }

  failed(id: string, problem: ThreePostsProblem, notUsed?: NotUsed[]) {
    return this.update(id, { state: 'FAILED', problem, notUsed: json(notUsed) });
  }

  // updateMany, so one that ran out while it was being written is no error
  private update(id: string, data: Prisma.OursThreePostsUpdateManyMutationInput) {
    return this._previews.model.oursThreePosts.updateMany({ where: { id }, data });
  }

  byToken(token: string) {
    return this._previews.model.oursThreePosts.findFirst({
      where: { tokenHash: tokenHash(token), organizationId: null, expiresAt: { gt: new Date() } },
      select: PREVIEW,
    });
  }

  // Someone signed up from their preview: it is theirs from now on, no longer
  // runs out, and is erased with their business. Only once, and only while it
  // was still waiting.
  async claim(token: string, orgId: string) {
    await this._previews.model.oursThreePosts.updateMany({
      where: { tokenHash: tokenHash(token), organizationId: null, state: 'READY', expiresAt: { gt: new Date() } },
      data: { organizationId: orgId, expiresAt: null },
    });
  }

  ofBusiness(orgId: string) {
    return this._previews.model.oursThreePosts.findFirst({
      where: { organizationId: orgId, state: 'READY' },
      orderBy: { createdAt: 'desc' },
      select: PREVIEW,
    });
  }

  // Only while they are still as they were read.
  saved(id: string, orgId: string, before: ThreePost[], posts: ThreePost[]) {
    return this._previews.model.oursThreePosts.updateMany({
      where: { id, organizationId: orgId, posts: { equals: json(before) } }, data: { posts: json(posts) },
    });
  }

  // Nobody signed up from these within the week.
  async forgetExpired() {
    await this._previews.model.oursThreePosts.deleteMany({
      where: { organizationId: null, expiresAt: { lt: new Date() } },
    });
  }
}
