import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OursWordpressProvider } from '@gitroom/nestjs-libraries/ours/wordpress/wordpress.provider';
import { WordpressProvider } from '@gitroom/nestjs-libraries/integrations/social/wordpress.provider';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';

describe('WordPress provider (application password connect form)', () => {
  const provider = new OursWordpressProvider();
  const connect = (domain: string) =>
    provider.authenticate({
      code: Buffer.from(
        JSON.stringify({ domain, username: 'admin', password: 'abcd efgh' })
      ).toString('base64'),
      codeVerifier: 'none',
    });

  beforeEach(() => {
    vi.stubEnv('DISABLE_SSRF_PROTECTION', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('replaces upstream wordpress in the provider list', () => {
    const list = socialIntegrationList.filter(
      (p) => p.identifier === 'wordpress'
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursWordpressProvider);
    expect(list[0]).toBeInstanceOf(WordpressProvider);
  });

  it('keeps the post type, category and tag pickers callable', () => {
    const manager = new IntegrationManager();
    for (const name of ['postTypes', 'categoriesList', 'tagsList']) {
      expect(manager.isDashboardCallable(provider, name)).toBe(true);
    }
  });

  it('keeps upstream keys, types and checks', async () => {
    const ours = await provider.customFields();
    const upstream = await new WordpressProvider().customFields();
    expect(ours.map(({ label, hint, ...field }) => field)).toEqual(
      upstream.map(({ label, hint, ...field }) => field)
    );
  });

  it('asks for an application password, with a hint on every field', async () => {
    const fields = await provider.customFields();
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(byKey.password.label).toBe('Application password');
    expect(byKey.password.type).toBe('password');
    expect(byKey.password.hint).toContain('Application Passwords');
    expect(fields.every((f) => !!f.hint)).toBe(true);
    expect(provider.toolTip).toContain('not the password you sign in with');
  });

  it('names the channel after the site, not the WordPress user', async () => {
    const user = { id: 1, name: 'admin', avatar_urls: {} };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(user)))
    );
    expect(await connect('https://example.co.uk/')).toMatchObject({
      name: 'example.co.uk',
      username: 'admin',
    });
    expect(await connect('https://example.co.uk/blog')).toMatchObject({
      name: 'example.co.uk/blog',
    });
  });

  it('stops a post with an attachment, which would be left out', async () => {
    const picture = { path: 'https://media.example/soup.png' };
    const video = { path: 'https://media.example/soup.mp4' };
    expect(await provider.checkValidity([[]])).toBe(true);
    for (const posts of [[[picture]], [[video]]]) {
      expect(await provider.checkValidity(posts)).toContain('aren’t published');
    }
  });

  it('stops a post with more than one part, as only the first is sent', async () => {
    expect(await provider.checkValidity([[], []])).toContain('Comments aren’t published');
  });

  it('refuses an http address before sending anything', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await connect('http://example.co.uk')).toContain(
      'needs to start with https://'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes on upstream explanation when WordPress refuses the login', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 }))
    );
    expect(await connect('https://example.co.uk')).toContain(
      'WordPress rejected the login'
    );
  });
});
