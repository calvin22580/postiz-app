import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Integration } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { OursListmonkProvider } from '@gitroom/nestjs-libraries/ours/listmonk/listmonk.provider';
import { ListmonkProvider } from '@gitroom/nestjs-libraries/integrations/social/listmonk.provider';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';

const details = {
  url: 'https://news.example.com/',
  username: 'kanosena',
  password: 'token',
};
const code = Buffer.from(JSON.stringify(details)).toString('base64');
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('Listmonk provider (limited API user)', () => {
  const provider = new OursListmonkProvider();
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'test-secret-for-listmonk');
    vi.stubEnv('DISABLE_SSRF_PROTECTION', '');
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('replaces upstream listmonk in the provider list', () => {
    const list = socialIntegrationList.filter(
      (p) => p.identifier === 'listmonk'
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursListmonkProvider);
    expect(list[0]).toBeInstanceOf(ListmonkProvider);
  });

  it('keeps the list and template pickers callable from the composer', () => {
    const manager = new IntegrationManager();
    expect(manager.isDashboardCallable(provider, 'list')).toBe(true);
    expect(manager.isDashboardCallable(provider, 'templates')).toBe(true);
    expect(manager.isDashboardCallable(provider, 'post')).toBe(false);
  });

  it('keeps upstream keys, types and checks, with a hint on every field', async () => {
    const ours = await provider.customFields();
    const upstream = await new ListmonkProvider().customFields();
    expect(ours.map(({ label, hint, ...field }) => field)).toEqual(
      upstream.map(({ label, ...field }) => field)
    );
    expect(ours.every((field) => !!field.hint)).toBe(true);
  });

  it('checks the login by reading the lists, never the server settings', async () => {
    fetchMock.mockResolvedValue(answer({ data: { results: [] } }));
    const result = await provider.authenticate({ code, codeVerifier: 'none' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://news.example.com/api/lists?per_page=1'
    );
    // never a server on our own private network
    expect(fetchMock.mock.calls[0][1].dispatcher).toBe(ssrfSafeDispatcher);
    expect(result).toMatchObject({
      id: Buffer.from('https://news.example.com').toString('base64'),
      name: 'news.example.com',
      username: 'news.example.com',
      picture: '',
    });
  });

  it.each([
    ['a refused login', () => Promise.resolve(answer({ message: 'no' }, 403)), 'refused the login'],
    ['a page that is not Listmonk', () => Promise.resolve(new Response('<html>')), 'did not answer like a Listmonk server'],
    ['other JSON', () => Promise.resolve(answer({ hello: 'world' })), 'did not answer like a Listmonk server'],
    ['a server that is down', () => Promise.reject(new Error('ECONNREFUSED')), 'Could not reach'],
  ])('explains %s', async (_name, reply, message) => {
    fetchMock.mockImplementation(reply);
    expect(
      await provider.authenticate({ code, codeVerifier: 'none' })
    ).toContain(message);
  });

  it('stops a post with an attachment, which would be left out', async () => {
    const picture = { path: 'https://media.example/soup.png' };
    const video = { path: 'https://media.example/soup.mp4' };
    expect(await provider.checkValidity([[]])).toBe(true);
    for (const posts of [[[picture]], [[video]]]) {
      expect(await provider.checkValidity(posts)).toContain('aren’t sent');
    }
  });

  it('stops a post with more than one part, as only the first is sent', async () => {
    expect(await provider.checkValidity([[], []])).toContain('Only the first post is sent');
  });

  it('refuses an http address before sending anything', async () => {
    const http = Buffer.from(
      JSON.stringify({ ...details, url: 'http://news.example.com' })
    ).toString('base64');
    expect(
      await provider.authenticate({ code: http, codeVerifier: 'none' })
    ).toContain('needs to start with https://');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps a password typed in the address out of the logs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    fetchMock.mockRejectedValue(
      new TypeError('URL includes credentials: https://me:hunter2@example.com')
    );
    await provider.authenticate({ code, codeVerifier: 'none' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('hunter2');
  });

  it('uses the tidied address after connecting, and leaves the stored details alone', async () => {
    const stored = AuthService.fixedEncryption(JSON.stringify(details));
    const integration = { customInstanceDetails: stored } as Integration;
    fetchMock.mockImplementation(async () =>
      answer({ data: { results: [{ id: 3, name: 'Customers' }] } })
    );

    expect(await provider.list('', {}, '', integration)).toEqual([
      { id: 3, name: 'Customers' },
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://news.example.com/api/lists'
    );
    expect(integration.customInstanceDetails).toBe(stored);
  });

  it('sends the campaign and reads its numbers at the tidied address', async () => {
    const integration = {
      customInstanceDetails: AuthService.fixedEncryption(
        JSON.stringify(details)
      ),
    } as Integration;
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('?')
        ? answer({ data: { results: [{ uuid: 'u1', sent: 4 }] } })
        : answer({ data: { uuid: 'u1', id: 9 } })
    );

    const [sent] = await provider.post(
      '',
      '',
      [
        {
          id: 'p1',
          message: '<p>Hello</p>',
          settings: { subject: 'News', preview: '', list: '3', template: '0' },
        } as any,
      ],
      integration
    );
    expect(sent).toMatchObject({ id: 'p1', status: 'completed', postId: 'u1' });
    expect(
      await provider.postAnalytics('', '', 'u1', 7, integration)
    ).toMatchObject([{ label: 'Sent', data: [{ total: '4' }] }]);
    expect(await provider.postAnalytics('', '', 'u1', 7)).toEqual([]);

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toBe('https://news.example.com/api/campaigns');
    expect(urls[1]).toBe('https://news.example.com/api/campaigns/9/status');
    expect(urls.every((url) => !url.includes('com//'))).toBe(true);
  });
});
