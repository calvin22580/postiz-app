// OURS: many posts at once: free times, checks, linked pictures and undo.
import { BadRequestException, HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isManyPostsEnabled } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.config';
import { ManyPostsCheckDto, ManyPostsTimesDto } from '@gitroom/nestjs-libraries/ours/many-posts/dtos/many.posts.dto';
import { ManyPostsRepository } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.repository';
import { directLink, ManyPostsService } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.service';

const channel = (over: object = {}) => ({
  id: 'fb', name: 'Fog Blue', customName: null as string | null, providerIdentifier: 'facebook', type: 'social', picture: null as string | null,
  profile: 'fogblue', disabled: false, refreshNeeded: false, inBetweenSteps: false, token: 'secret', ...over,
});

const setUp = (over: { times?: Record<string, number[]>; used?: string[]; words?: object[]; list?: object[]; validation?: object } = {}) => {
  const repository = {
    usedTimes: vi.fn(async () => (over.used || []).map((d) => new Date(d))),
    wordsSince: vi.fn(async () => over.words || []),
    isSaved: vi.fn(async () => true),
    savedAt: vi.fn(async (): Promise<object[]> => []),
    root: vi.fn(async (_: string, id: string): Promise<object | null> => null),
    keepSent: vi.fn(async (_: string, id: string) => false),
  };
  const integrations = {
    findFreeDateTime: vi.fn(async (_: string, id: string) => (over.times || { fb: [540, 1080] })[id] || []),
    getIntegrationsList: vi.fn(async () => over.list || [channel()]),
  };
  const posts = {
    validatePosts: vi.fn(async () => [
      { valid: true, settingsError: '', errors: true, emptyContent: false, tooLong: false, maximumCharacters: 63206, ...over.validation },
    ]),
    deletePost: vi.fn(async () => ({ id: 'x' })),
  };
  const media = {
    uploadFromUrl: vi.fn(async () => ({ id: 'm1', path: 'https://files.test/a.jpg', name: 'a.jpg' })),
    deleteMedia: vi.fn(async () => ({ id: 'm1' })),
    saveFile: vi.fn(async (_: string, name: string, path: string) => ({ id: 'copy', name, path })),
  };
  const storage = { read: vi.fn(async () => Buffer.alloc(10)), store: vi.fn(async (_: Buffer) => 'https://files.test/smaller.jpg') };
  const plans = {
    assertActive: vi.fn(async () => undefined),
    giveBackUndone: vi.fn(async () => 0),
    allowance: vi.fn(async () => ({ used: 30, limit: 100, resetsOn: null as string | null })),
  };
  const service = new ManyPostsService(repository as never, integrations as never, posts as never, media as never, plans as never, storage as never);
  return { service, repository, integrations, posts, media, plans, storage };
};

const row = (over: object = {}) => ({ text: 'Hello', image: [] as never[], channels: ['fb'], ...over });
const MONDAY = new Date('2027-01-04T10:00:00Z');
const times = (over: object = {}) => ({ channels: ['fb'], timezone: 'Europe/London', every: 0, wants: [''], taken: [], ...over }) as ManyPostsTimesDto;

beforeEach(() => vi.stubEnv('OURS_MANY_POSTS', 'true'));
afterEach(() => vi.unstubAllEnvs());

describe('switched off', () => {
  it('is off unless switched on, says so, and answers nothing else', async () => {
    expect(isManyPostsEnabled({})).toBe(false);
    expect(isManyPostsEnabled({ OURS_MANY_POSTS: ' TRUE ' })).toBe(true);
    vi.stubEnv('OURS_MANY_POSTS', '');
    const { service, posts } = setUp();
    expect(await service.overview('org')).toEqual({ on: false });
    await expect(service.times('org', times())).rejects.toMatchObject({ status: 404 });
    await expect(service.check('org', { posts: [row()] })).rejects.toMatchObject({ status: 404 });
    await expect(service.picture('org', 'https://a.test/a.jpg')).rejects.toMatchObject({ status: 404 });
    await expect(service.find('org', { channel: 'fb', saveId: 's', date: '2027-01-05T09:00:00', text: 'a', pictures: [] })).rejects.toMatchObject({ status: 404 });
    await expect(service.undo('org', ['a'])).rejects.toMatchObject({ status: 404 });
    expect(posts.deletePost).not.toHaveBeenCalled();
  });
});

describe('the channels', () => {
  it('says why one can’t be used, and never sends its keys', async () => {
    const { service } = setUp({
      list: [
        channel(),
        channel({ id: 'fb2', profile: 'fogblue2' }),
        channel({ id: 'off', name: 'Off', disabled: true }),
        channel({ id: 'again', name: 'Again', refreshNeeded: true }),
        channel({ id: 'yt', name: 'Films', providerIdentifier: 'youtube' }),
        channel({ id: 'pin', name: 'Pins', providerIdentifier: 'pinterest' }),
        channel({ id: 'half', inBetweenSteps: true }),
        channel({ id: 'blog', type: 'article' }),
      ],
    });
    const overview = await service.overview('org');
    if (!overview.on) throw new Error('off');
    expect(overview.channels.map((c) => [c.id, c.suffix, c.why])).toEqual([
      ['fb', 'fogblue', null],
      ['fb2', 'fogblue2', null],
      ['off', null, 'Turned off'],
      ['again', null, 'Needs connecting again'],
      ['yt', null, 'Post to this one from the calendar'],
      ['pin', null, null],
    ]);
    expect(overview.channels[0].settings).toEqual({ __type: 'facebook', post_type: 'post' });
    expect(overview.channels[5].choose).toMatchObject({ setting: 'board' });
    expect(JSON.stringify(overview)).not.toContain('secret');
  });

  it('says what stops a business whose plan has ended, and hides no fault of ours', async () => {
    const { service, plans } = setUp();
    plans.assertActive.mockRejectedValueOnce(new HttpException('Your free trial has ended.', 403));
    expect(await service.overview('org')).toMatchObject({ on: true, stopped: 'Your free trial has ended.', room: null });
    expect(await service.overview('org')).toMatchObject({ stopped: null, room: 70 });
    plans.assertActive.mockRejectedValueOnce(new Error('database'));
    await expect(service.overview('org')).rejects.toThrow('database');
  });
});

describe('free times', () => {
  it('starts tomorrow, in the list’s order, and steps over what the calendar and the list already use', async () => {
    const { service, repository } = setUp({ used: ['2027-01-05T09:00:00Z'] });
    expect(await service.times('org', times({ wants: ['', '', ''], taken: ['2027-01-06T09:00:00'] }), MONDAY)).toEqual({
      times: ['2027-01-05T18:00:00', '2027-01-06T18:00:00', '2027-01-07T09:00:00'],
    });
    expect(repository.usedTimes).toHaveBeenCalledWith('org', MONDAY, expect.any(Date));
  });

  it('keeps to the pace, on days nothing goes out yet', async () => {
    const { service } = setUp({ used: ['2027-01-06T12:34:00Z'] });
    const daily = await service.times('org', times({ every: 1, wants: ['', '', ''] }), MONDAY);
    expect(daily.times).toEqual(['2027-01-05T09:00:00', '2027-01-07T09:00:00', '2027-01-08T09:00:00']);
    const weekly = await service.times('org', times({ every: 7, wants: ['', ''] }), MONDAY);
    expect(weekly.times).toEqual(['2027-01-05T09:00:00', '2027-01-12T09:00:00']);
  });

  it('finds a time on the day the owner wrote, and none in the past', async () => {
    const { service } = setUp({ used: ['2027-02-01T09:00:00Z', '2027-02-01T18:00:00Z'] });
    const answer = await service.times(
      'org', times({ wants: ['2027-01-04', '2027-01-20', '2027-01-20', '2027-01-20', '2027-02-01', '2027-01-03', '2027-02-30', ''] }), MONDAY
    );
    expect(answer.times).toEqual([
      '2027-01-04T18:00:00', '2027-01-20T09:00:00', '2027-01-20T18:00:00', '2027-01-20T09:30:00',
      '2027-02-01T09:30:00', null, null, '2027-01-05T09:00:00',
    ]);
  });

  it('puts posts with only a time of day on the next days that time is free', async () => {
    const { service } = setUp({ used: ['2027-01-06T11:15:00Z'] });
    const answer = await service.times('org', times({ wants: ['T11:15', '', 'T11:15', 'T11:15', 'T16:00'] }), MONDAY);
    expect(answer.times).toEqual(['2027-01-05T11:15:00', '2027-01-05T09:00:00', '2027-01-07T11:15:00', '2027-01-08T11:15:00', '2027-01-05T16:00:00']);
    const weekly = await service.times('org', times({ every: 7, wants: ['T11:15', '', 'T11:15'] }), MONDAY);
    expect(weekly.times).toEqual(['2027-01-05T11:15:00', '2027-01-12T09:00:00', '2027-01-19T11:15:00']);
    // the owner's 09:00, whichever side of the clock change
    const summer = await service.times('org', times({ wants: ['T09:00', 'T09:00'] }), new Date('2027-03-26T10:00:00Z'));
    expect(summer.times).toEqual(['2027-03-27T09:00:00', '2027-03-28T08:00:00']);
  });

  it('goes by the owner’s own day, wherever they are', async () => {
    // 1,400 minutes is 23:20 UTC: already the next day in Sydney
    const { service } = setUp({ times: { fb: [1400] } });
    expect((await service.times('org', times({ timezone: 'Australia/Sydney', wants: ['2027-01-06'] }), MONDAY)).times).toEqual(['2027-01-05T23:20:00']);
    await expect(service.times('org', times({ timezone: 'Mars/Base' }), MONDAY)).rejects.toMatchObject({ status: 400 });
  });

  it('has a time for each of 100 posts a week apart, and the usual times for a channel without any', async () => {
    const { service } = setUp({ times: {} });
    const { times: all } = await service.times('org', times({ every: 7, wants: Array(100).fill('') }), MONDAY);
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(100);
    expect(all[0]).toBe('2027-01-05T02:00:00');
  });

  it('refuses a day that isn’t one, and more posts than fit', async () => {
    const bad = async (body: object) => (await validate(plainToInstance(ManyPostsTimesDto, body))).map((e) => e.property);
    expect(await bad(times({ wants: ['', '2027-01-05'] }))).toEqual([]);
    expect(await bad(times({ wants: ['05/01/2027'] }))).toEqual(['wants']);
    expect(await bad(times({ wants: ['T09:30'] }))).toEqual([]);
    expect(await bad(times({ wants: ['T9:30'] }))).toEqual(['wants']);
    expect(await bad(times({ wants: Array(101).fill('') }))).toEqual(['wants']);
    expect(await bad(times({ every: 3 }))).toEqual(['every']);
  });
});

describe('looking through', () => {
  it('spots words that already go out, however they are spaced', async () => {
    const { service } = setUp({ words: [{ integrationId: 'fb', content: '<p>Tom &amp; Jo’s  bakery</p><p>opens at 9</p>', publishDate: new Date('2027-01-09T09:00:00Z') }] });
    const { posts } = await service.check('org', { posts: [row({ text: 'Tom & Jo’s bakery\nOpens at 9' }), row({ text: 'New' }), row({ text: ' ' }), row({ text: 'Tom & Jo’s bakery opens at 9', channels: ['ig'] })] }, MONDAY);
    expect(posts.map((p) => p.already)).toEqual(['2027-01-09T09:00:00.000Z', null, null, null]);
  });

  it('spots a picture without words that already goes out', async () => {
    const { service } = setUp({ words: [{ integrationId: 'fb', content: '<p></p>', image: '[{"id":"a","path":"p"}]', publishDate: new Date('2027-01-09T09:00:00Z') }] });
    const photo = (id: string) => row({ text: '', image: [{ id, path: 'p' }] });
    const { posts } = await service.check('org', { posts: [photo('a'), photo('b'), { ...photo('a'), text: 'New van' }] }, MONDAY);
    expect(posts.map((p) => p.already)).toEqual(['2027-01-09T09:00:00.000Z', null, null]);
  });

  it('says what is wrong in plain words, channel by channel', async () => {
    const problem = async (validation: object, over: object = {}, identifier = 'instagram', choices?: Record<string, string>) => {
      const { service } = setUp({ list: [channel({ providerIdentifier: identifier })], validation });
      return (await service.check('org', { posts: [row(over)], choices }, MONDAY)).posts[0].problems[0]?.problem;
    };
    expect(await problem({ errors: 'Should have at least one media' })).toBe('Instagram needs a picture.');
    expect(await problem({ emptyContent: true })).toBe('It has no words and no picture.');
    expect(await problem({ tooLong: true, maximumCharacters: 1000 }, { text: 'a'.repeat(1234) }, 'facebook')).toBe(
      'Too long: 1,234 characters, and Facebook takes 1,000.'
    );
    expect(await problem({}, {}, 'pinterest')).toBe('Choose its board.');
    expect(await problem({ valid: false, settingsError: 'Bad board' }, { image: [{ id: 'm', path: 'p' }] }, 'pinterest', { fb: '12' })).toBe('Bad board');
    expect(await problem({}, {}, 'facebook')).toBeUndefined();
    expect(await problem({}, {}, 'youtube')).toBe('Post to this one from the calendar.');
    expect(await problem({}, { channels: ['someone-elses'] })).toBe('This channel isn’t connected any more.');
  });

  it('takes no more than one check’s worth of posts', async () => {
    const errors = await validate(plainToInstance(ManyPostsCheckDto, { posts: Array(11).fill(row()) }));
    expect(errors.map((e) => e.property)).toEqual(['posts']);
  });
});

describe('linked pictures', () => {
  it('turns shared Drive and Dropbox links into the file', () => {
    expect(directLink('https://drive.google.com/file/d/AbC_1-2/view?usp=sharing')).toBe('https://drive.google.com/uc?export=download&id=AbC_1-2');
    expect(directLink('https://drive.google.com/open?id=AbC')).toBe('https://drive.google.com/uc?export=download&id=AbC');
    expect(directLink('https://www.dropbox.com/scl/fi/x/van.jpg?rlkey=k&dl=0')).toBe('https://www.dropbox.com/scl/fi/x/van.jpg?rlkey=k&raw=1');
    expect(directLink('https://example.com/van.jpg?dl=0')).toBe('https://example.com/van.jpg?dl=0');
  });

  it('answers with the picture, or with what to do', async () => {
    const { service, media } = setUp();
    expect(await service.picture('org', 'https://example.com/a.jpg')).toEqual({ id: 'm1', path: 'https://files.test/a.jpg' });
    media.uploadFromUrl.mockRejectedValueOnce(new BadRequestException('Failed to fetch URL'));
    await expect(service.picture('org', 'https://example.com/a.jpg')).rejects.toThrow('Check that anyone can open it');
    media.uploadFromUrl.mockRejectedValueOnce(new BadRequestException('File is too large.'));
    await expect(service.picture('org', 'https://example.com/a.jpg')).rejects.toThrow('up to 10 MB');
    media.uploadFromUrl.mockResolvedValueOnce({ id: 'm2', path: 'https://files.test/a.avif', name: 'a.avif' });
    await expect(service.picture('org', 'https://example.com/a.avif')).rejects.toThrow('Save it as a JPEG');
    expect(media.deleteMedia).toHaveBeenCalledWith('org', 'm2');
  });

  it('keeps a smaller copy of a photo that is too large for a channel, or the photo when it can’t', async () => {
    const { service, media, storage } = setUp();
    const noise = Buffer.from(Array.from({ length: 2400 * 2400 * 3 }, (_, i) => (i * 7919 * ((i >> 5) + 3)) % 256));
    const large = await sharp(noise, { raw: { width: 2400, height: 2400, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
    expect(large.length).toBeGreaterThan(4 * 1024 * 1024);
    storage.read.mockResolvedValueOnce(large);
    expect(await service.picture('org', 'https://example.com/a.jpg')).toEqual({ id: 'copy', path: 'https://files.test/smaller.jpg' });
    expect(await sharp(storage.store.mock.calls[0][0]).metadata()).toMatchObject({ format: 'jpeg', width: 2048 });
    expect(media.deleteMedia).toHaveBeenCalledWith('org', 'm1');
    storage.read.mockResolvedValueOnce(Buffer.alloc(5 * 1024 * 1024));
    expect(await service.picture('org', 'https://example.com/a.jpg')).toEqual({ id: 'm1', path: 'https://files.test/a.jpg' });
  });
});

describe('undo', () => {
  it('takes back what hasn’t gone out, and says what has and what is still there', async () => {
    const { service, repository, posts, plans } = setUp();
    const rows = [
      { id: 'a', group: 'ga', state: 'QUEUE', deletedAt: null },
      { id: 'b', group: 'gb', state: 'PUBLISHED', deletedAt: null },
      { id: 'c', group: 'gc', state: 'DRAFT', deletedAt: null },
      { id: 'd', group: 'gd', state: 'QUEUE', deletedAt: new Date() },
      { id: 'e', group: 'ge', state: 'QUEUE', deletedAt: null },
      { id: 'f', group: 'gf', state: 'QUEUE', deletedAt: null },
      { id: 'h', group: 'gh', state: 'QUEUE', deletedAt: null },
      { id: 'i', group: 'gi', state: 'QUEUE', deletedAt: null },
    ];
    repository.root.mockImplementation(async (_, id) => rows.find((r) => r.id === id) || null);
    repository.keepSent.mockImplementation(async (_, id) => id === 'i');
    posts.deletePost.mockImplementation((async (_: string, group: string) => {
      // saved again meanwhile, in another group
      if (group === 'gh') return { error: true };
      if (group === 'ge') throw new BadRequestException({ message: 'busy', postSending: true });
      if (group === 'gf') throw new Error('database');
      // c goes out while a is taken off
      if (group === 'ga') rows[2].state = 'PUBLISHED';
      return { id: group };
    }) as never);
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'h', 'i', 'not-ours'];
    expect(await service.undo('org', ids)).toEqual({ organizationId: 'org', gone: ['b', 'c', 'e', 'i'], left: ['f', 'h', 'not-ours'] });
    expect(posts.deletePost.mock.calls).toEqual([['org', 'ga'], ['org', 'ge'], ['org', 'gf'], ['org', 'gh'], ['org', 'gi']]);
    expect(repository.root).toHaveBeenCalledWith('org', 'not-ours');
    expect(repository.keepSent).toHaveBeenCalledWith('org', 'i', 'gi');
    // the plan sees for itself which of them came off, once they have
    expect(plans.giveBackUndone.mock.calls).toEqual([['org', ids]]);
    expect(plans.giveBackUndone.mock.invocationCallOrder[0]).toBeGreaterThan(Math.max(...posts.deletePost.mock.invocationCallOrder));
  });

  it('puts back what went out, and no comment that nothing would send', async () => {
    const post = { findFirst: vi.fn(async (): Promise<object | null> => ({ id: 'i' })), updateMany: vi.fn(async (_: object) => ({ count: 1 })) };
    const repository = new ManyPostsRepository({ model: { post } } as never);
    expect(await repository.keepSent('org', 'i', 'gi')).toBe(true);
    expect(post.updateMany.mock.calls).toEqual([[{ where: { organizationId: 'org', group: 'gi', deletedAt: { not: null }, state: { not: 'QUEUE' } }, data: { deletedAt: null } }]]);
    post.findFirst.mockResolvedValueOnce(null);
    expect(await repository.keepSent('org', 'i', 'gi')).toBe(false);
    expect(post.updateMany).toHaveBeenCalledTimes(1);
  });

  it('stops a post the owner made repeat, though it went out before', async () => {
    const { service, repository, posts } = setUp();
    repository.root.mockImplementation(async (_, id) => ({ id, group: `g${id}`, state: 'PUBLISHED', deletedAt: null, intervalInDays: id === 'weekly' ? 7 : null }));
    posts.deletePost.mockImplementation((async () => ({ id: 'weekly' })) as never);
    expect(await service.undo('org', ['once', 'weekly'])).toEqual({ organizationId: 'org', gone: ['once', 'weekly'], left: [] });
    expect(posts.deletePost.mock.calls).toEqual([['org', 'gweekly']]);
    // refused while one of them is on its way: it is there still, for another try
    posts.deletePost.mockRejectedValue(new HttpException({ postSending: true }, 409));
    expect(await service.undo('org', ['weekly'])).toEqual({ organizationId: 'org', gone: [], left: ['weekly'] });
    // it wouldn't be put back as the record of what went out
    expect(repository.keepSent).not.toHaveBeenCalled();
  });

  it('says what became of a save whose answer was lost', async () => {
    const { service, repository } = setUp();
    repository.savedAt.mockResolvedValue([
      { id: 'other', content: '<p>Else</p>', image: '[]' },
      { id: 'mine', content: '<p>Hello</p><p>you</p>', image: '[{"id":"van","path":"/van.jpg"}]' },
      { id: 'plain', content: '<p>Hello</p><p>you</p>', image: '[]' },
    ]);
    const asked = { channel: 'fb', saveId: 'key', date: '2027-01-05T09:00:00', text: 'Hello\nyou', pictures: ['van'] };
    expect(await service.find('org', asked)).toEqual({ organizationId: 'org', saved: true, id: 'mine' });
    expect(await service.find('org', { ...asked, text: 'Gone' })).toEqual({ organizationId: 'org', saved: true, id: null });
    // two it could be, or the same words with another picture
    expect(await service.find('org', { ...asked, pictures: ['shop'] })).toMatchObject({ saved: true, id: null });
    repository.savedAt.mockResolvedValueOnce(['a', 'b'].map((id) => ({ id, content: '<p>Hello you</p>', image: '[]' })));
    expect(await service.find('org', { ...asked, pictures: [] })).toMatchObject({ saved: true, id: null });
    expect(repository.isSaved).toHaveBeenCalledWith('org', 'fb', 'key');
    repository.isSaved.mockResolvedValueOnce(false);
    expect(await service.find('org', asked)).toEqual({ organizationId: 'org', saved: false, id: null });
    expect(repository.savedAt).toHaveBeenCalledWith('org', 'fb', new Date('2027-01-05T09:00:00Z'), expect.any(Date));
  });
});
