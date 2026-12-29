// OURS (2026-12-29): what is left of a disconnected channel once it is erased,
// shown on a real PostgreSQL.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { connectAgain } from '../channels/connect.again';
import { ErasureRepository } from './erasure.repository';
import { ErasureService } from './erasure.service';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('a disconnected channel, on PostgreSQL', () => {
  const orgs: string[] = [];
  let db: PrismaClient;
  let service: ErasureService;

  const business = async () => {
    const id = randomUUID();
    orgs.push(id);
    await db.organization.create({ data: { id, name: 'Notices' } });
    return id;
  };
  const channel = (organizationId: string, providerIdentifier: string, name: string, disconnected = false) =>
    db.integration.create({
      data: {
        organizationId, providerIdentifier, name, internalId: randomUUID(), type: 'social', token: 'secret-token',
        ...(disconnected ? { deletedAt: new Date() } : {}),
      },
    });
  const post = (organizationId: string, integrationId: string, releaseURL: string | null, error: string | null = null) =>
    db.post.create({
      data: { organizationId, integrationId, publishDate: new Date(), content: 'x', group: randomUUID(), state: error ? 'ERROR' : 'PUBLISHED', releaseURL, releaseId: releaseURL && '1', error },
    });
  const sent = (organizationId: string, postId: string, releaseURL: string) =>
    db.oursPostSend.create({
      data: { organizationId, rootId: postId, postId, workflowId: randomUUID(), runId: randomUUID(), state: 'SENT', releaseURL },
    });
  const notice = (organizationId: string, ...contents: string[]) =>
    db.notifications.createMany({ data: contents.map((content) => ({ organizationId, content })) });
  const notices = async (organizationId: string) =>
    (await db.notifications.findMany({ where: { organizationId } })).map(({ content }) => content).sort();
  const published = (platform: string, link: string) => `Your post has been published on ${platform} at ${link}`;

  const unconfirmed = (platform: string, name: string) =>
    `We couldn’t confirm whether it went out, so it may already be live. Check ${platform} (${name}) first, and only post it again if it isn’t there.`;

  beforeAll(() => {
    db = new PrismaClient({ datasourceUrl: url });
    const model = { model: db } as never;
    service = new ErasureService(new ErasureRepository(model, model, model));
  });

  afterAll(async () => {
    const all = { organizationId: { in: orgs } };
    await db.notifications.deleteMany({ where: all });
    await db.errors.deleteMany({ where: all });
    await db.oursPostSend.deleteMany({ where: all });
    await db.post.deleteMany({ where: all });
    await db.integration.deleteMany({ where: all });
    await db.oursErasure.deleteMany({ where: all });
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.$disconnect();
  });

  it('takes the notices with its links and its name along, and leaves every other notice', async () => {
    const org = await business();
    const other = await business();
    const gone = await channel(org, 'tiktok', 'Joe_1', true);
    const stays = await channel(org, 'tiktok', 'Joe & Sons');
    const link = (n: number) => `https://www.tiktok.com/@joe/video/${n}`;
    const old = await post(org, gone.id, link(1));
    // a repeating post keeps only its last link
    await sent(org, old.id, link(2));
    await post(org, stays.id, link(3));

    const kept = [
      published('Tiktok', link(3)),
      // the link of an earlier time that nothing knows any more, and a name from before
      published('Tiktok', link(30)),
      connectAgain({ name: 'Joe', providerIdentifier: 'tiktok' }).message,
      published('Facebook', 'https://www.facebook.com/joe/posts/1'),
      'Your post has been published on Tiktok',
      unconfirmed('Tiktok', 'Joe & Sons'),
      unconfirmed('Tiktok', 'Joe11'),
      unconfirmed('Facebook', 'Joe_1'),
      connectAgain({ name: 'Joe & Sons', providerIdentifier: 'tiktok' }).message,
      // the owner's own words
      'Facebook refused it without saying why. The post: “Follow us on Tiktok (Joe_1)”',
    ];
    await notice(
      org,
      ...kept,
      published('Tiktok', link(1)),
      published('Tiktok', link(2)),
      unconfirmed('Tiktok', 'Joe_1'),
      connectAgain({ name: 'Joe_1', providerIdentifier: 'tiktok' }).message,
      "We couldn't post to tiktok for Joe_1 because it's disabled. Please enable it and try again.",
      "Your post was sent to Tiktok, but we couldn't confirm it was published. Please check your Joe_1 account before posting again to avoid duplicates."
    );
    await notice(other, published('Tiktok', link(1)));

    await service.sweep(org);
    expect(await notices(org)).toEqual([...kept].sort());
    expect(await notices(other)).toEqual([published('Tiktok', link(1))]);

    await service.sweep(org);
    expect(await notices(org)).toEqual([...kept].sort());
  });

  it('keeps the notices with a link that a connected channel has too', async () => {
    const org = await business();
    const gone = await channel(org, 'x', 'Joe', true);
    const stays = await channel(org, 'x', 'Ann');
    // not a post's own address: the platform gave none
    const [drafts, earlier] = ['https://x.com/i/articles', 'https://x.com/i/earlier'];
    await post(org, gone.id, drafts);
    await sent(org, (await post(org, gone.id, null)).id, earlier);
    await post(org, stays.id, drafts);
    await sent(org, (await post(org, stays.id, null)).id, earlier);
    await notice(org, published('X', drafts), published('X', earlier));

    await service.sweep(org);
    expect(await notices(org)).toEqual([published('X', drafts), published('X', earlier)].sort());
  });

  it('keeps the notices with its name when a connected channel is called the same', async () => {
    const org = await business();
    await channel(org, 'instagram', 'Joe', true);
    await channel(org, 'instagram-standalone', 'Joe');
    await notice(org, unconfirmed('Instagram', 'Joe'));

    await service.sweep(org);
    expect(await notices(org)).toEqual([unconfirmed('Instagram', 'Joe')]);
  });

  it('keeps the notices of a connected channel whose name goes on after its name', async () => {
    const org = await business();
    const again = (name: string) =>
      `Your Tiktok channel ${name} needs connecting again. Posts to it may not go out until you do.`;
    const longer = 'Joe needs connecting again. Support';
    await channel(org, 'tiktok', 'Joe', true);
    await channel(org, 'tiktok', longer);
    await notice(org, again('Joe'), again(longer));

    await service.sweep(org);
    expect(await notices(org)).toEqual([again(longer)]);
  });

  it('takes the notices of a channel erased before, once no channel of its platform is connected', async () => {
    const org = await business();
    await channel(org, 'x', 'Joe', true);
    await channel(org, 'linkedin-page', 'Joe', true);
    const connected = await channel(org, 'linkedin', 'Ann');
    await service.sweep(org);
    const facebook = [unconfirmed('Facebook', 'Joe Max (UK)'), published('Facebook', 'https://www.facebook.com/1')];
    const linkedin = [published('Linkedin', 'https://www.linkedin.com/1'), published('Linkedin-page', 'https://www.linkedin.com/2'), unconfirmed('Linkedin', 'Joe')];
    await notice(org, ...facebook, ...linkedin, published('X', 'https://x.com/joe/status/1'), unconfirmed('X', 'Joe'));

    await service.sweep(org);
    expect(await notices(org)).toEqual([...facebook, ...linkedin].sort());

    await db.integration.update({ where: { id: connected.id }, data: { deletedAt: new Date() } });
    await service.sweep(org);
    expect(await notices(org)).toEqual([...facebook].sort());
  });

  it('finds a post that was still being sent when its channel was erased', async () => {
    const org = await business();
    const gone = await channel(org, 'tiktok', 'Joe', true);
    await channel(org, 'tiktok', 'Ann');
    await service.sweep(org);
    const link = 'https://www.tiktok.com/@joe/video/1';
    const late = await post(org, gone.id, link);
    await sent(org, late.id, link);
    await notice(org, published('Tiktok', link));

    await service.sweep(org);
    expect(await notices(org)).toEqual([]);
    expect(await db.oursPostSend.count({ where: { organizationId: org } })).toBe(0);
    expect(await db.post.findUnique({ where: { id: late.id } })).toMatchObject({ releaseURL: null, releaseId: null, content: 'x' });
  });

  it('takes the log of its failed posts along, not that of a connected channel', async () => {
    const org = await business();
    const gone = await post(org, (await channel(org, 'tiktok', 'Joe', true)).id, null, 'TikTok said no to @joe');
    const stays = await post(org, (await channel(org, 'facebook', 'Joe')).id, null, 'Facebook said no');
    for (const { id } of [gone, stays]) {
      await db.errors.create({ data: { organizationId: org, postId: id, platform: 'x', message: 'no' } });
    }

    await service.sweep(org);
    expect((await db.errors.findMany({ where: { organizationId: org } })).map((row) => row.postId)).toEqual([stays.id]);
    expect((await db.post.findUnique({ where: { id: gone.id } }))?.error).toBeNull();
    expect((await db.post.findUnique({ where: { id: stays.id } }))?.error).toBe('Facebook said no');
  });

  it('takes them all when there are many', async () => {
    const org = await business();
    const gone = await channel(org, 'tiktok', 'Joe', true);
    await channel(org, 'tiktok', 'Ann');
    const link = (n: number) => `https://www.tiktok.com/@joe/video/${n}`;
    for (let n = 0; n < 450; n++) await post(org, gone.id, link(n));
    await notice(org, ...Array.from({ length: 451 }, (_, n) => published('Tiktok', link(n))));

    await service.sweep(org);
    expect(await notices(org)).toEqual([published('Tiktok', link(450))]);
  });
});
