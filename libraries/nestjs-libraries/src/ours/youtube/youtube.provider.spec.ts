import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OursYoutubeProvider } from '@gitroom/nestjs-libraries/ours/youtube/youtube.provider';
import { YoutubeProvider } from '@gitroom/nestjs-libraries/integrations/social/youtube.provider';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';

const SCOPES = [
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload',
];

describe('YouTube provider (only the scopes we use)', () => {
  beforeEach(() => {
    vi.stubEnv('YOUTUBE_CLIENT_ID', 'client');
    vi.stubEnv('YOUTUBE_CLIENT_SECRET', 'secret');
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com');
    vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('replaces upstream youtube in the provider list', () => {
    const list = socialIntegrationList.filter((p) => p.identifier === 'youtube');
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursYoutubeProvider);
    // still upstream's provider underneath: upload, picker, analytics
    expect(list[0]).toBeInstanceOf(YoutubeProvider);
  });

  it('asks Google for three scopes only', async () => {
    const provider = new OursYoutubeProvider();
    expect(provider.scopes).toEqual(SCOPES);

    const { url } = await provider.generateAuthUrl();
    const params = new URL(url).searchParams;
    expect(params.get('scope')!.split(' ')).toEqual(SCOPES);
    expect(params.get('redirect_uri')).toBe(
      'https://app.example.com/integrations/social/youtube'
    );
    // offline access, so scheduled uploads work while the owner is away
    expect(params.get('access_type')).toBe('offline');
  });

  it('leaves out the broad and partner scopes Google would question', () => {
    const provider = new OursYoutubeProvider();
    for (const scope of [
      'https://www.googleapis.com/auth/youtube',
      'https://www.googleapis.com/auth/youtube.force-ssl',
      'https://www.googleapis.com/auth/youtubepartner',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ]) {
      expect(provider.scopes).not.toContain(scope);
    }
  });

  it('accepts a grant with our scopes and refuses one missing upload', () => {
    const provider = new OursYoutubeProvider();
    expect(provider.checkScopes(provider.scopes, [...SCOPES, 'openid'])).toBe(true);
    expect(() =>
      provider.checkScopes(provider.scopes, SCOPES.slice(0, 2))
    ).toThrow();
  });

  it('names us, not upstream, when Google Workspace ends the access', () => {
    const provider = new OursYoutubeProvider();
    const message = provider.refreshErrorMessage({
      message: 'invalid_rapt',
    });
    expect(message).toContain('mark Kanosena as a trusted app');
    expect(message).not.toContain('Postiz');
    expect(provider.refreshErrorMessage({ message: 'other' })).toBeUndefined();
  });
});
