import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OursDiscordProvider } from '@gitroom/nestjs-libraries/ours/discord/discord.provider';
import { DiscordProvider } from '@gitroom/nestjs-libraries/integrations/social/discord.provider';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';

// What upstream's authenticate returns for a server: named after our app.
const upstreamAuth = {
  id: '111',
  name: 'Kanosena',
  accessToken: 'access',
  refreshToken: 'refresh',
  expiresIn: 604800,
  picture: 'https://cdn.discordapp.com/avatars/999/bot.png',
  username: 'Kanosena',
};

describe('Discord provider (named after the owner’s server)', () => {
  beforeEach(() => {
    vi.stubEnv('DISCORD_BOT_TOKEN_ID', 'bot-token');
    vi.spyOn(DiscordProvider.prototype, 'authenticate').mockResolvedValue(
      upstreamAuth
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('replaces upstream discord in the provider list', () => {
    const list = socialIntegrationList.filter((p) => p.identifier === 'discord');
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursDiscordProvider);
    // still upstream's provider underneath: connect, channels, posting
    expect(list[0]).toBeInstanceOf(DiscordProvider);
  });

  it('names the channel after the server, with its icon', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: '111', name: 'Oakfield Comics', icon: 'abc' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const auth = await new OursDiscordProvider().authenticate({
      code: 'code',
      codeVerifier: 'verifier',
    });

    expect(fetchMock).toHaveBeenCalledWith('https://discord.com/api/guilds/111', {
      headers: { Authorization: 'Bot bot-token' },
    });
    expect(auth).toEqual({
      ...upstreamAuth,
      name: 'Oakfield Comics',
      picture: 'https://cdn.discordapp.com/icons/111/abc.png',
    });
  });

  it('uses the app’s default picture when the server has no icon', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: '111', name: 'Oakfield Comics', icon: null }),
      })
    );

    const auth = await new OursDiscordProvider().authenticate({
      code: 'code',
      codeVerifier: 'verifier',
    });

    expect(auth.name).toBe('Oakfield Comics');
    expect(auth.picture).toBe('');
  });

  it('falls back to upstream’s details if Discord refuses or fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    const provider = new OursDiscordProvider();
    expect(
      await provider.authenticate({ code: 'code', codeVerifier: 'verifier' })
    ).toEqual(upstreamAuth);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(
      await provider.authenticate({ code: 'code', codeVerifier: 'verifier' })
    ).toEqual(upstreamAuth);
  });

  it('shows our brand, not Postiz, in error messages', () => {
    vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
    const provider = new OursDiscordProvider();
    const handled = provider.handleErrors('401: Unauthorized');
    expect(handled?.type).toBe('bad-body');
    expect(handled?.value).not.toContain('Postiz');
    expect(handled?.value).toContain('Kanosena');
    // other messages pass through unchanged
    expect(provider.handleErrors('20028')).toEqual({
      type: 'retry',
      value: 'Rate limited by Discord',
    });
    expect(provider.handleErrors('all fine')).toBeUndefined();
  });

  it('suggests everyone on the server who matches, not only the first', async () => {
    const people = ['Sam Reed', 'Sam Shaw'].map((name, i) => ({
      user: { id: `${i + 1}`, username: `sam${i + 1}`, global_name: name, avatar: 'a' },
    }));
    const provider = new OursDiscordProvider();
    const fetchMock = vi
      .spyOn(provider, 'fetch')
      .mockImplementation(async (url) =>
        Response.json(String(url).includes('/members/search') ? people : [])
      );

    const names = await provider.mention('token', { query: 'Sam & co' }, '111', {} as never);

    expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
      'https://discord.com/api/guilds/111/members/search?limit=25&query=Sam%20%26%20co'
    );
    expect(names).toMatchObject([
      { id: '1', label: 'Sam Reed' },
      { id: '2', label: 'Sam Shaw' },
    ]);
  });
});
