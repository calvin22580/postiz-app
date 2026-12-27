// OURS (2026-12-27): ideas and saved words.
import { Prisma } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_IDEAS, readHashtags, WORDS_MAX } from './idea.config';
import { IdeaService } from './idea.service';

const ORG = 'org-1';
const ID = '6f1c1f0e-3f6e-4e0b-9d5d-3b8a0a6c1a11';
const taken = () => new Prisma.PrismaClientKnownRequestError('taken', { code: 'P2002', clientVersion: 'test' });

const repository = () => ({
  ideas: vi.fn().mockResolvedValue([]),
  countIdeas: vi.fn().mockResolvedValue(0),
  changeIdea: vi.fn().mockResolvedValue(false),
  addIdea: vi.fn().mockResolvedValue({ id: ID }),
  deleteIdea: vi.fn().mockResolvedValue({ count: 1 }),
  words: vi.fn().mockResolvedValue([]),
  countWords: vi.fn().mockResolvedValue(0),
  changeWords: vi.fn().mockResolvedValue(false),
  addWords: vi.fn().mockResolvedValue({ id: ID }),
  deleteWords: vi.fn().mockResolvedValue({ count: 1 }),
  media: vi.fn(async (_org: string, ids: string[]) =>
    ids.filter((id) => id.startsWith('ours')).map((id) => ({ id, path: `/${id}.jpg`, thumbnail: null, alt: null }))
  ),
});

let repo: ReturnType<typeof repository>;
let service: IdeaService;
beforeEach(() => {
  vi.stubEnv('OURS_IDEAS', 'true');
  repo = repository();
  service = new IdeaService(repo as any);
});
afterEach(() => vi.unstubAllEnvs());

describe('hashtags', () => {
  it.each([
    ['roofing, #Ely slate-repairs', ['#roofing', '#Ely', '#slaterepairs']],
    ['#one#two  ##three\n#four;five', ['#one', '#two', '#three', '#four', '#five']],
    ['#Roofing #roofing #ROOFING', ['#Roofing']],
    ['#café #Zürich #東京 #new_roof', ['#café', '#Zürich', '#東京', '#new_roof']],
    ['cafe\u0301 café', ['#café']],
    ['# , !! 2027 #2027roofs', ['#2027roofs']],
    ['', []],
  ])('reads %j', (typed, tags) => expect(readHashtags(typed)).toEqual(tags));
});

describe('switched off', () => {
  it('says so in the lists and answers 404 to everything else', async () => {
    vi.stubEnv('OURS_IDEAS', '');
    expect(await service.ideas(ORG)).toEqual({ on: false });
    expect(await service.words(ORG)).toEqual({ on: false });
    for (const change of [
      service.saveIdea(ORG, ID, { text: 'a', mediaIds: [], organizationId: ORG }),
      service.usedIdea(ORG, ID),
      service.deleteIdea(ORG, ID),
      service.saveWords(ORG, ID, { kind: 'CAPTION', name: '', text: 'a', organizationId: ORG }),
      service.deleteWords(ORG, ID),
    ]) await expect(change).rejects.toMatchObject({ status: 404 });
    for (const call of Object.values(repo)) expect(call).not.toHaveBeenCalled();
  });
});

describe('ideas', () => {
  it('adds one, tidied', async () => {
    await service.saveIdea(ORG, ID, { text: '  New roof\r\nin Ely\u0000 ', mediaIds: ['ours-2', 'ours-1', 'ours-2'], organizationId: ORG });
    expect(repo.addIdea).toHaveBeenCalledWith(ORG, ID, { text: 'New roof\nin Ely', mediaIds: ['ours-2', 'ours-1'] });
  });

  it('changes one that is there, even when the list is full', async () => {
    repo.changeIdea.mockResolvedValue(true);
    repo.countIdeas.mockResolvedValue(MAX_IDEAS);
    expect(await service.saveIdea(ORG, ID, { text: 'New', mediaIds: [], organizationId: ORG })).toEqual({ id: ID });
    expect(repo.addIdea).not.toHaveBeenCalled();
  });

  it('refuses an empty one, and one more than we keep', async () => {
    await expect(service.saveIdea(ORG, ID, { text: ' \n ', mediaIds: [], organizationId: ORG })).rejects.toMatchObject({ status: 400 });
    repo.countIdeas.mockResolvedValue(MAX_IDEAS);
    await expect(service.saveIdea(ORG, ID, { text: 'New', mediaIds: [], organizationId: ORG })).rejects.toMatchObject({ status: 400 });
    expect(repo.addIdea).not.toHaveBeenCalled();
  });

  it('refuses a photo that isn’t in this business’s media library', async () => {
    await expect(service.saveIdea(ORG, ID, { text: 'New', mediaIds: ['ours-1', 'theirs-1'], organizationId: ORG })).rejects.toMatchObject({ status: 400 });
    expect(repo.media).toHaveBeenCalledWith(ORG, ['ours-1', 'theirs-1']);
    expect(repo.changeIdea).not.toHaveBeenCalled();
  });

  it('saves the same one twice at once only once', async () => {
    repo.changeIdea.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    repo.addIdea.mockRejectedValue(taken());
    expect(await service.saveIdea(ORG, ID, { text: 'New', mediaIds: [], organizationId: ORG })).toEqual({ id: ID });
  });

  it('never takes over an id that belongs to another business', async () => {
    repo.addIdea.mockRejectedValue(taken());
    await expect(service.saveIdea(ORG, ID, { text: 'New', mediaIds: [], organizationId: ORG })).rejects.toMatchObject({ status: 409 });
  });

  it('passes on a failure of the database', async () => {
    repo.addIdea.mockRejectedValue(new Error('down'));
    await expect(service.saveIdea(ORG, ID, { text: 'New', mediaIds: [], organizationId: ORG })).rejects.toThrow('down');
  });

  it('lists the photos in the order chosen, without any deleted since', async () => {
    const idea = { id: ID, text: 'New', usedAt: null, createdAt: new Date() };
    repo.ideas.mockResolvedValue([{ ...idea, mediaIds: ['ours-2', 'gone', 'ours-1'] }]);
    const answer = await service.ideas(ORG);
    expect(answer).toMatchObject({ on: true, organizationId: ORG, ideas: [{ media: [{ id: 'ours-2' }, { id: 'ours-1' }] }] });
    expect(JSON.stringify(answer)).not.toContain('mediaIds');
    expect(repo.media).toHaveBeenCalledWith(ORG, ['ours-2', 'gone', 'ours-1']);
  });

  it('marks one as made into a post, unless it has gone', async () => {
    await expect(service.usedIdea(ORG, ID)).rejects.toMatchObject({ status: 404 });
    repo.changeIdea.mockResolvedValue(true);
    expect(await service.usedIdea(ORG, ID)).toEqual({ id: ID });
    expect(repo.changeIdea).toHaveBeenLastCalledWith(ORG, ID, { usedAt: expect.any(Date) });
  });
});

it('refuses anything written while another business was showing', async () => {
  const organizationId = 'org-2';
  await expect(service.saveIdea(ORG, ID, { text: 'New', mediaIds: [], organizationId })).rejects.toMatchObject({ status: 409 });
  await expect(service.saveWords(ORG, ID, { kind: 'CAPTION', name: '', text: 'New', organizationId })).rejects.toMatchObject({ status: 409 });
  for (const call of Object.values(repo)) expect(call).not.toHaveBeenCalled();
});

describe('saved words', () => {
  it('keeps a caption as written and tidies hashtags', async () => {
    await service.saveWords(ORG, ID, { kind: 'CAPTION', name: ' Booking ', text: 'Call us.\n\n#1 in Ely ', organizationId: ORG });
    expect(repo.addWords).toHaveBeenLastCalledWith(ORG, ID, { kind: 'CAPTION', name: 'Booking', text: 'Call us.\n\n#1 in Ely' });
    await service.saveWords(ORG, ID, { kind: 'HASHTAGS', name: '', text: 'roofing, Ely', organizationId: ORG });
    expect(repo.addWords).toHaveBeenLastCalledWith(ORG, ID, { kind: 'HASHTAGS', name: '', text: '#roofing #Ely' });
  });

  it('refuses nothing at all, and hashtags too long once tidied', async () => {
    for (const body of [
      { kind: 'CAPTION' as const, name: 'Empty', text: '  ' },
      { kind: 'HASHTAGS' as const, name: '', text: '# !!' },
      { kind: 'HASHTAGS' as const, name: '', text: Array.from({ length: WORDS_MAX / 5 }, (_, i) => `a${1000 + i}`).join(' ').slice(0, WORDS_MAX) },
    ]) await expect(service.saveWords(ORG, ID, { ...body, organizationId: ORG })).rejects.toMatchObject({ status: 400 });
    expect(repo.addWords).not.toHaveBeenCalled();
  });
});
