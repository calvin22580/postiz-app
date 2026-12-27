// OURS (2026-12-27): the link page: what the owner may put on it, when it is
// online, and that a visitor gets nothing else.
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkPageDto } from '@gitroom/nestjs-libraries/ours/link-page/dtos/link.page.dto';
import { dialled, isPhone, isReservedName, isWhatsApp, nameFrom } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
import { LinkPageService, pictureOf } from '@gitroom/nestjs-libraries/ours/link-page/link.page.service';

vi.mock('@gitroom/nestjs-libraries/ours/graphics/graphic.service', () => ({ GraphicService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.service', () => ({ BusinessProfileService: class {} }));

const body: LinkPageDto = {
  organizationId: 'org',
  name: 'fernlea-plumbing',
  title: 'Fernlea Plumbing',
  intro: 'Plumbers in Leeds',
  phone: '01632 960123',
  whatsapp: '',
  email: '',
  links: [{ label: 'Book online', url: 'fernlea.example/book#times' }],
  postsFrom: null,
  online: true,
};
const row = (more = {}) => ({ ...body, links: body.links, organizationId: 'org', firstOnlineAt: null as Date | null, blockedAt: null as Date | null, ...more });

const setup = (stored: ReturnType<typeof row> | null = null, more: Record<string, unknown> = {}) => {
  const state = { page: stored };
  const repository = {
    getPage: vi.fn(async () => state.page),
    byName: vi.fn(async (name: string) => (state.page?.name === name ? state.page : null)),
    save: vi.fn(async (_org: string, data: object) => (state.page = row({ ...state.page, ...data }))),
    channels: vi.fn(async () => [{ id: 'insta', name: 'fernlea', customName: null as string | null, providerIdentifier: 'instagram' }]),
    latestPosts: vi.fn(async (): Promise<object[]> => []),
    ...more,
  };
  const profile = { getProfile: vi.fn(async (): Promise<object> => ({ profile: null })) };
  const graphics = {
    getBrandKit: vi.fn(async () => ({ colour: '#1F5F5B', chosen: true, hasLogo: true, updatedAt: new Date(5) })),
    getLogo: vi.fn(async () => Buffer.from('png')),
  };
  const plan = { assertActive: vi.fn(async (): Promise<void> => undefined) };
  const service = new LinkPageService(repository as never, profile as never, graphics as never, plan as never);
  return { service, repository, profile, graphics, plan };
};
const refused = (promise: Promise<unknown>) => promise.then(() => null, (e) => ({ status: e.getStatus(), message: e.message }));

beforeEach(() => {
  vi.stubEnv('OURS_LINK_PAGE', 'true');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test/');
});
afterEach(() => vi.unstubAllEnvs());

it('answers 404 everywhere while it is switched off, and says so in its status', async () => {
  vi.stubEnv('OURS_LINK_PAGE', '');
  const { service, repository } = setup(row({ online: true }));
  expect(service.status()).toEqual({ on: false });
  for (const call of [service.overview('org', true), service.save('org', true, body), service.posts('org', 'insta'), service.visit(body.name), service.logo(body.name)]) {
    expect((await refused(call))?.status).toBe(404);
  }
  expect(repository.byName).not.toHaveBeenCalled();
});

describe('words, numbers and addresses', () => {
  it.each([
    ['Fernlea Plumbing & Heating', 'fernlea-plumbing-and-heating'],
    ['Zoë’s Café', 'zoes-cafe'],
    ['  --  ', ''],
    ['A'.repeat(60), 'a'.repeat(40)],
  ])('%s becomes %s', (business, name) => expect(nameFrom(business)).toBe(name));

  it.each(['support', 'kanosena', 'my-kanosena-page', 'steady-lamp', 'login'])('keeps %s for ourselves', (name) => expect(isReservedName(name)).toBe(true));
  it.each(['fernlea-plumbing', 'apiary-honey', 'helpful-hands', 'accounts-by-ann'])('lets a business have %s', (name) => expect(isReservedName(name)).toBe(false));

  it('knows a phone number, and one WhatsApp can open', () => {
    expect(['01632 960123', '+44 (0)1632 960123', '999-123.4567'].every(isPhone)).toBe(true);
    expect(['', 'call me', 'javascript:1', '123', '+', '++44 1632 960123'].some(isPhone)).toBe(false);
    expect(dialled('+44 (0)7700 900123')).toBe('+447700900123');
    expect(isWhatsApp('+44 7700 900123')).toBe(true);
    expect(isWhatsApp('07700 900123')).toBe(false);
  });

  it('takes a photo, or a video’s cover, from a post', () => {
    expect(pictureOf('[{"path":"https://m.test/a.jpg"}]')).toBe('https://m.test/a.jpg');
    expect(pictureOf('[{"path":"https://m.test/a.mp4"}]')).toBeNull();
    expect(pictureOf('[{"path":"https://m.test/a.mp4","thumbnail":"https://m.test/a.png"}]')).toBe('https://m.test/a.png');
    expect(pictureOf('[{"path":"javascript:alert(1)"}]')).toBeNull();
    expect(pictureOf('not json')).toBeNull();
  });
});

describe('the form', () => {
  const problems = async (more: object) =>
    (await validate(plainToInstance(LinkPageDto, { ...body, ...more }), { whitelist: true })).map(({ property }) => property);
  it('takes a whole page', async () => expect(await problems({})).toEqual([]));
  it.each([
    [{ name: 'Fernlea Plumbing' }, 'name'],
    [{ name: '../admin' }, 'name'],
    [{ name: '-a-b' }, 'name'],
    [{ name: 'ab' }, 'name'],
    [{ title: 'x'.repeat(61) }, 'title'],
    [{ links: Array(11).fill(body.links[0]) }, 'links'],
    [{ links: [{ label: 'x'.repeat(41), url: 'a.test' }] }, 'links'],
    [{ links: [{ label: 'x' }] }, 'links'],
    [{ online: 'yes' }, 'online'],
  ])('refuses %o', async (more, property) => expect(await problems(more)).toEqual([property]));
});

describe('saving', () => {
  it('starts from what the business has told us, and saves none of it', async () => {
    const { service, repository, profile } = setup();
    const claims = (value: string) => ({ claims: [{ value, origin: 'owner', sources: [] as object[] }] });
    profile.getProfile.mockResolvedValue({
      profile: {
        websiteUrl: 'https://fernlea.example/',
        fields: { businessName: claims('Fernlea Plumbing'), phone: claims('01632 960123 (Leeds)'), email: claims('hello@fernlea.example') },
      },
    });
    const start = await service.overview('org', true);
    expect(start).toMatchObject({ saved: false, online: false, base: 'https://app.example.test/l' });
    // a phone number we can't dial is left out, not guessed at
    expect(start.page).toMatchObject({ name: 'fernlea-plumbing', title: 'Fernlea Plumbing', phone: '', email: 'hello@fernlea.example' });
    expect(start.page.links).toEqual([{ label: 'Our website', url: 'https://fernlea.example/' }]);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('puts the page online, with whole web addresses', async () => {
    const { service, repository } = setup();
    const next = await service.save('org', true, body);
    expect(next).toMatchObject({ saved: true, online: true, nameFixed: true });
    expect(repository.save).toHaveBeenCalledWith('org', expect.objectContaining({
      online: true,
      firstOnlineAt: expect.any(Date),
      links: [{ label: 'Book online', url: 'https://fernlea.example/book#times' }],
    }));
  });

  it.each([
    [{ title: ' ' }, 'Add the name of your business.'],
    [{ phone: 'ring us' }, 'That doesn’t look like a phone number.'],
    [{ whatsapp: '07700 900123' }, 'Start your WhatsApp number with its country code, for example +44 7700 900123.'],
    [{ email: 'hello' }, 'That doesn’t look like an email address.'],
    [{ links: [{ label: ' ', url: 'a.test' }] }, 'Say what each button opens.'],
    [{ links: [{ label: 'Book', url: 'javascript:alert(1)' }] }, 'Check the web address for “Book”. It should look like www.yourbusiness.co.uk.'],
    [{ links: [{ label: 'Book', url: 'https://user:pass@a.test' }] }, 'Check the web address for “Book”. It should look like www.yourbusiness.co.uk.'],
    [{ postsFrom: 'someone-elses' }, 'We couldn’t find that channel. Please choose another.'],
    [{ phone: '', links: [] as LinkPageDto['links'] }, 'Add at least one way to reach you before you put your page online.'],
    [{ name: 'support' }, 'Please choose another address for your page.'],
  ])('refuses %o in words', async (more, message) => {
    const { service, repository } = setup();
    expect(await refused(service.save('org', true, { ...body, ...more }))).toEqual({ status: 400, message });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('keeps the address once the page has been online', async () => {
    const { service } = setup(row({ online: false, firstOnlineAt: new Date(1) }));
    expect((await refused(service.save('org', true, { ...body, name: 'another-name' })))?.status).toBe(400);
    expect(await refused(service.save('org', true, body))).toBeNull();
  });

  it('refuses another business’s address, another business’s screen and a team member', async () => {
    const { service, repository } = setup(null, { save: vi.fn(async (): Promise<null> => null) });
    expect((await refused(service.save('org', true, body)))?.status).toBe(409);
    expect((await refused(service.save('other', true, body)))?.status).toBe(409);
    expect((await refused(service.save('org', false, body)))?.status).toBe(403);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('needs a plan to go online, but never to take the page down', async () => {
    const { service, plan } = setup(row({ online: true, firstOnlineAt: new Date(1) }));
    plan.assertActive.mockRejectedValue(new Error('ended'));
    await expect(service.save('org', true, body)).rejects.toThrow('ended');
    expect((await service.save('org', true, { ...body, online: false })).online).toBe(false);
  });

  it('keeps a page we took down offline', async () => {
    const { service } = setup(row({ online: true, blockedAt: new Date() }));
    expect((await refused(service.save('org', true, body)))?.status).toBe(403);
    expect((await refused(service.visit(body.name)))?.status).toBe(404);
  });
});

describe('a visitor', () => {
  it('sees an online page and nothing else about the business', async () => {
    const { service } = setup(row({ firstOnlineAt: new Date(1) }));
    const page = await service.visit('Fernlea-Plumbing');
    expect(Object.keys(page).sort()).toEqual(['colour', 'email', 'intro', 'links', 'logo', 'name', 'phone', 'posts', 'title', 'whatsapp']);
    expect(page).toMatchObject({ colour: '#1F5F5B', logo: '5', posts: [] });
  });

  it('finds nothing at a page that isn’t online', async () => {
    const { service, graphics } = setup(row({ online: false }));
    expect((await refused(service.visit(body.name)))?.status).toBe(404);
    expect((await refused(service.logo(body.name)))?.status).toBe(404);
    expect((await refused(service.visit('nobody')))?.status).toBe(404);
    expect(graphics.getLogo).not.toHaveBeenCalled();
  });

  it('sees each post once, six at most, with its picture and plain words', async () => {
    const { service, repository } = setup();
    const post = (id: number, file = `${id}.jpg`) => ({
      id: String(id), content: '<p>New <strong>boiler</strong></p>', image: `[{"path":"https://m.test/${file}"}]`, releaseURL: `https://insta.test/${id}`,
    });
    repository.latestPosts.mockResolvedValue([post(1), post(2, '1.jpg'), post(3, 'a.mp4'), ...[4, 5, 6, 7, 8, 9].map((id) => post(id))]);
    const posts = await service.posts('org', 'insta');
    expect(posts.map(({ id }) => id)).toEqual(['1', '4', '5', '6', '7', '8']);
    expect(posts[0]).toEqual({ id: '1', image: 'https://m.test/1.jpg', url: 'https://insta.test/1', text: 'New boiler' });
    expect(repository.latestPosts).toHaveBeenCalledWith('org', 'insta');
  });
});
