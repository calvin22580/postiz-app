import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  OursTiktokProvider,
  tiktokPostSettings,
} from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.provider';
import {
  OursTikTokDto,
  TIKTOK_BRANDED_NOT_PRIVATE,
  TIKTOK_CANNOT_POST_NOW,
  TIKTOK_PROMOTES_REQUIRED,
  TIKTOK_VIDEO_TOO_LONG,
} from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.settings.dto';
import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { TikTokDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/tiktok.dto';
import { TiktokProvider } from '@gitroom/nestjs-libraries/integrations/social/tiktok.provider';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';

const json = (body: unknown, status = 200) =>
  Promise.resolve({ status, json: () => Promise.resolve(body) } as Response);

// what our panel saves for a photo post with nothing ticked
const saved = (extra: Record<string, unknown> = {}) => ({
  title: '',
  privacy_level: 'SELF_ONLY',
  comment: false,
  duet: false,
  stitch: false,
  video_made_with_ai: false,
  disclose: false,
  brand_organic_toggle: false,
  brand_content_toggle: false,
  autoAddMusic: 'no',
  content_posting_method: 'DIRECT_POST',
  ...extra,
});

const messages = async (dto: any, settings: Record<string, unknown>) =>
  (await validate(plainToInstance(dto, settings) as object)).flatMap((e) =>
    Object.values(e.constraints || {})
  );

const CREATOR = {
  data: {
    creator_avatar_url: 'https://p16.tiktokcdn.com/a.jpg',
    creator_username: 'kanosena',
    creator_nickname: 'Kanosena',
    privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
    comment_disabled: false,
    duet_disabled: true,
    stitch_disabled: false,
    max_video_post_duration_sec: 300,
  },
  error: { code: 'ok', message: '' },
};

describe('our TikTok provider', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('replaces upstream tiktok in the provider list', () => {
    const tiktok = socialIntegrationList.filter((p) => p.identifier === 'tiktok');
    expect(tiktok).toHaveLength(1);
    expect(tiktok[0]).toBeInstanceOf(OursTiktokProvider);
    expect(tiktok[0].name).toBe('TikTok');
  });

  it('asks only for the scopes the app review demo shows', () => {
    expect(new OursTiktokProvider().scopes).toEqual([
      'user.info.basic',
      'user.info.profile',
      'video.publish',
    ]);
  });

  it('always shows TikTok\'s permission screen when connecting', async () => {
    vi.stubEnv('TIKTOK_CLIENT_ID', 'client');
    vi.stubEnv('FRONTEND_URL', 'https://app.kanosena.com');
    const { url, state, codeVerifier } =
      await new OursTiktokProvider().generateAuthUrl();
    const link = new URL(url);
    expect(link.origin + link.pathname).toBe(
      'https://www.tiktok.com/v2/auth/authorize/'
    );
    expect(link.searchParams.get('disable_auto_auth')).toBe('1');
    expect(link.searchParams.get('client_key')).toBe('client');
    expect(link.searchParams.get('redirect_uri')).toBe(
      'https://app.kanosena.com/integrations/social/tiktok'
    );
    expect(link.searchParams.get('scope')).toBe(
      'user.info.basic,user.info.profile,video.publish'
    );
    expect(link.searchParams.get('state')).toBe(state);
    expect(codeVerifier).toBe(state);
  });

  it('lets the dashboard ask for creator info', () => {
    expect(
      Reflect.getMetadata(
        'custom:dashboard_function',
        OursTiktokProvider.prototype,
        'creatorInfo'
      )
    ).toBe(true);
  });

  it('offers only "Only me" until the audit, everything TikTok returns after', async () => {
    fetchMock.mockReturnValue(json(CREATOR));
    const before = await new OursTiktokProvider().creatorInfo('token');
    expect(before).toMatchObject({
      ok: true,
      nickname: 'Kanosena',
      username: 'kanosena',
      privacyLevelOptions: ['SELF_ONLY'],
      duetDisabled: true,
      commentDisabled: false,
      maxVideoPostDurationSec: 300,
      audited: false,
    });

    vi.stubEnv('OURS_TIKTOK_AUDITED', 'true');
    const after = await new OursTiktokProvider().creatorInfo('token');
    expect(after).toMatchObject({
      privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
      audited: true,
    });
  });

  it('says when the account cannot post or needs reconnecting', async () => {
    fetchMock.mockReturnValueOnce(
      json({ data: {}, error: { code: 'spam_risk_too_many_posts' } })
    );
    expect(await new OursTiktokProvider().creatorInfo('token')).toEqual({
      ok: false,
      reason: 'cannot_post',
    });

    fetchMock.mockReturnValueOnce(
      json({ data: {}, error: { code: 'scope_not_authorized' } }, 401)
    );
    expect(await new OursTiktokProvider().creatorInfo('token')).toEqual({
      ok: false,
      reason: 'reconnect',
    });

    fetchMock.mockRejectedValueOnce(new Error('network'));
    expect(await new OursTiktokProvider().creatorInfo('token')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('asks for a fresh token when TikTok says it expired', async () => {
    fetchMock.mockReturnValueOnce(
      json({ data: {}, error: { code: 'access_token_invalid' } }, 401)
    );
    await expect(
      new OursTiktokProvider().creatorInfo('token')
    ).rejects.toBeInstanceOf(RefreshToken);
  });

  it('publishes directly and "Only me" until the audit', () => {
    const chosen = saved({
      privacy_level: 'PUBLIC_TO_EVERYONE',
      autoAddMusic: 'yes',
    }) as any;
    expect(tiktokPostSettings(chosen, {})).toMatchObject({
      privacy_level: 'SELF_ONLY',
      content_posting_method: 'DIRECT_POST',
      autoAddMusic: 'no',
    });
    expect(
      tiktokPostSettings(chosen, { OURS_TIKTOK_AUDITED: 'true' })
    ).toMatchObject({
      privacy_level: 'PUBLIC_TO_EVERYONE',
      content_posting_method: 'DIRECT_POST',
      autoAddMusic: 'no',
    });
  });

  it('never falls back to "Everyone" when no privacy was chosen', () => {
    const audited = { OURS_TIKTOK_AUDITED: 'true' };
    for (const privacy_level of ['', undefined, 'EVERYONE']) {
      expect(
        tiktokPostSettings(saved({ privacy_level }) as any, audited).privacy_level
      ).toBe('SELF_ONLY');
    }
  });

  it('refuses a post saved for the TikTok inbox instead of publishing it', async () => {
    const upstream = vi
      .spyOn(TiktokProvider.prototype, 'postPending')
      .mockResolvedValue([]);
    await expect(
      new OursTiktokProvider().postPending(
        'id',
        'token',
        [
          {
            id: 'post',
            message: 'Hello',
            settings: saved({ content_posting_method: 'UPLOAD' }),
            media: [],
          } as any,
        ],
        {} as any
      )
    ).rejects.toThrow('save it again');
    expect(upstream).not.toHaveBeenCalled();
  });

  it('sends the held settings to TikTok', async () => {
    const upstream = vi
      .spyOn(TiktokProvider.prototype, 'postPending')
      .mockResolvedValue([]);
    await new OursTiktokProvider().postPending(
      'id',
      'token',
      [
        {
          id: 'post',
          message: 'Hello',
          settings: saved({ privacy_level: 'PUBLIC_TO_EVERYONE' }),
          media: [],
        } as any,
      ],
      {} as any
    );
    expect(upstream.mock.calls[0][2][0].settings).toMatchObject({
      privacy_level: 'SELF_ONLY',
      content_posting_method: 'DIRECT_POST',
    });
  });

  it('never publishes branded content as "Only me"', async () => {
    const upstream = vi
      .spyOn(TiktokProvider.prototype, 'postPending')
      .mockResolvedValue([]);
    await expect(
      new OursTiktokProvider().postPending(
        'id',
        'token',
        [
          {
            id: 'post',
            message: 'Hello',
            settings: saved({
              privacy_level: 'PUBLIC_TO_EVERYONE',
              disclose: true,
              brand_content_toggle: true,
            }),
            media: [],
          } as any,
        ],
        {} as any
      )
    ).rejects.toThrow(TIKTOK_BRANDED_NOT_PRIVATE);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('explains the private-account rule and keeps our brand in messages', () => {
    const provider = new OursTiktokProvider();
    expect(
      provider.handleErrors(
        '{"error":{"code":"unaudited_client_can_only_post_to_private_accounts"}}'
      )?.value
    ).toMatch(/set to private/);
    vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
    expect(provider.handleErrors('picture_size_check_failed')?.value).not.toMatch(
      /Postiz/
    );
  });

  it('reads no statistics until TikTok approves video.list', async () => {
    const provider = new OursTiktokProvider();
    expect(await provider.postAnalytics()).toEqual([]);
    expect(await provider.analytics()).toEqual([]);
    expect(await provider.missing()).toEqual([]);
    expect(await provider.releaseUrl()).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('TikTok post settings (TikTok Content Sharing Guidelines)', () => {
  it('accepts what the panel saves, and so does upstream', async () => {
    expect(await messages(OursTikTokDto, saved())).toEqual([]);
    expect(await messages(TikTokDto, saved())).toEqual([]);
    const branded = saved({
      privacy_level: 'PUBLIC_TO_EVERYONE',
      disclose: true,
      brand_organic_toggle: true,
      brand_content_toggle: true,
    });
    expect(await messages(OursTikTokDto, branded)).toEqual([]);
    expect(await messages(TikTokDto, branded)).toEqual([]);
  });

  it('has no default privacy: the owner must choose', async () => {
    expect(await messages(OursTikTokDto, saved({ privacy_level: '' }))).toEqual([
      'Choose who can see this post on TikTok.',
    ]);
  });

  it('needs a choice when the post promotes something', async () => {
    expect(await messages(OursTikTokDto, saved({ disclose: true }))).toEqual([
      TIKTOK_PROMOTES_REQUIRED,
    ]);
    expect(
      await messages(OursTikTokDto, saved({ disclose: true, brand_organic_toggle: true }))
    ).toEqual([]);
  });

  it('never allows branded content as "Only me"', async () => {
    expect(
      await messages(
        OursTikTokDto,
        saved({ disclose: true, brand_content_toggle: true })
      )
    ).toEqual([TIKTOK_BRANDED_NOT_PRIVATE]);
  });

  it('can\'t be saved when TikTok would refuse the post', async () => {
    expect(
      await messages(OursTikTokDto, saved({ video_too_long: false, cannot_post_now: false }))
    ).toEqual([]);
    expect(await messages(OursTikTokDto, saved({ video_too_long: true }))).toEqual([
      TIKTOK_VIDEO_TOO_LONG,
    ]);
    expect(await messages(OursTikTokDto, saved({ cannot_post_now: true }))).toEqual([
      TIKTOK_CANNOT_POST_NOW,
    ]);
  });

  it('refuses the inbox mode', async () => {
    expect(
      await messages(OursTikTokDto, saved({ content_posting_method: 'UPLOAD' }))
    ).toEqual(['TikTok posts are published directly.']);
  });
});
