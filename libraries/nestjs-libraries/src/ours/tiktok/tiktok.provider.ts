// OURS: our TikTok channel. Keeps upstream's TiktokProvider (identifier
// `tiktok`, Login Kit, Direct Post, status polling) and changes what TikTok's
// app review and Content Posting API audit look at:
// - only the scopes our demo shows (user.info.basic, user.info.profile,
//   video.publish), since upstream's checkScopes is all-or-nothing;
// - fresh creator info for our posting panel (TikTok's "Required UX");
// - every post "Only me" (SELF_ONLY) until OURS_TIKTOK_AUDITED=true, because
//   TikTok keeps an unaudited app's posts private anyway;
// - always Direct Post: without video.upload the inbox mode can't work.
// Registered in place of upstream's provider by one marked line in
// integrations/integration.manager.ts. Review pack:
// ours/docs/platform-review/tiktok.md
import { Integration } from '@prisma/client';
import {
  AnalyticsData,
  PostDetails,
  PostResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { TiktokProvider } from '@gitroom/nestjs-libraries/integrations/social/tiktok.provider';
import {
  BadBody,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { DashboardFunction } from '@gitroom/nestjs-libraries/integrations/dashboard.function.decorator';
import { Rules } from '@gitroom/nestjs-libraries/chat/rules.description.decorator';
import { rebrandText } from '@gitroom/nestjs-libraries/ours/brand/brand';
import {
  OursTikTokDto,
  TIKTOK_BRANDED_NOT_PRIVATE,
  TIKTOK_PRIVACY_LEVELS,
  TiktokCreatorInfo,
} from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.settings.dto';

// TikTok lifts the private-only limit once our app passes its Content Posting
// API audit. Until then this stays unset and every post is "Only me".
export const isTiktokAudited = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_TIKTOK_AUDITED || '').trim().toLowerCase() === 'true';

// The settings TikTok receives: what the owner chose, held to what our app is
// allowed to do today. A missing or unknown privacy choice becomes "Only me",
// never upstream's "Everyone" default (drafts skip the settings check).
export const tiktokPostSettings = (
  settings: OursTikTokDto,
  env: NodeJS.ProcessEnv = process.env
): OursTikTokDto => ({
  ...settings,
  content_posting_method: 'DIRECT_POST',
  autoAddMusic: 'no',
  privacy_level:
    isTiktokAudited(env) &&
    (TIKTOK_PRIVACY_LEVELS as readonly string[]).includes(settings?.privacy_level)
      ? settings.privacy_level
      : 'SELF_ONLY',
});

@Rules(
  [
    'TikTok needs one video, one picture or several pictures; it cannot be text only.',
    'TikTok posts are always published directly (content_posting_method=DIRECT_POST).',
    'privacy_level has no default: ask the user who can see the post. Until the app passes TikTok\'s audit only SELF_ONLY ("Only me") is allowed.',
    'comment, duet and stitch are off unless the user asks for them; duet and stitch apply to videos only.',
    'If the post promotes a brand, product or service, set disclose=true and brand_organic_toggle (their own business) and/or brand_content_toggle (another brand). Branded content cannot be SELF_ONLY.',
  ].join(' ')
)
export class OursTiktokProvider extends TiktokProvider {
  override name = 'TikTok';
  override dto = OursTikTokDto;
  // Asked for later, each with its own demo: video.list (post statistics,
  // public videos only, so not before the audit) and user.info.stats.
  override scopes = ['user.info.basic', 'user.info.profile', 'video.publish'];

  // Always show TikTok's permission screen (Login Kit `disable_auto_auth=1`).
  // Without it TikTok skips the screen for anyone already signed in who
  // approved us before, so an owner could connect whichever TikTok account
  // the browser happens to hold without seeing which one it is.
  override async generateAuthUrl() {
    const auth = await super.generateAuthUrl();
    return { ...auth, url: `${auth.url}&disable_auto_auth=1` };
  }

  // TikTok's guidelines: query creator info every time the posting panel
  // opens, show whose account it is, offer only the privacy options TikTok
  // returns, grey out interactions the creator turned off, check the video
  // length and stop if the account can't post right now.
  @DashboardFunction()
  async creatorInfo(accessToken: string): Promise<TiktokCreatorInfo> {
    try {
      const response = await fetch(
        'https://open.tiktokapis.com/v2/post/publish/creator_info/query/',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );
      const { data, error } = await response.json();
      const code: string = error?.code || 'ok';

      // TikTok access tokens last a day: the dashboard function route
      // refreshes the token and asks again.
      if (code === 'access_token_invalid') {
        throw new RefreshToken('tiktok', JSON.stringify(error), Buffer.from(''));
      }
      if (code.indexOf('spam_risk') === 0 || code === 'reached_active_user_cap') {
        return { ok: false, reason: 'cannot_post' };
      }
      if (code !== 'ok' || !data?.privacy_level_options) {
        return {
          ok: false,
          reason:
            response.status === 401 || code.indexOf('scope') > -1
              ? 'reconnect'
              : 'unavailable',
        };
      }

      const audited = isTiktokAudited();
      return {
        ok: true,
        nickname: data.creator_nickname || '',
        username: data.creator_username || '',
        avatar: data.creator_avatar_url || '',
        privacyLevelOptions: (data.privacy_level_options || []).filter(
          (option: string) => audited || option === 'SELF_ONLY'
        ),
        commentDisabled: !!data.comment_disabled,
        duetDisabled: !!data.duet_disabled,
        stitchDisabled: !!data.stitch_disabled,
        maxVideoPostDurationSec: data.max_video_post_duration_sec || 0,
        audited,
      };
    } catch (err) {
      if (err instanceof RefreshToken) {
        throw err;
      }
      return { ok: false, reason: 'unavailable' };
    }
  }

  // post() calls postPending(), so this covers both
  override async postPending(
    id: string,
    accessToken: string,
    postDetails: PostDetails<any>[],
    integration: Integration
  ): Promise<PostResponse[]> {
    // Saved by upstream's panel for TikTok's inbox ("I'll finish it in the
    // app"). Publishing it directly would change what the owner approved.
    if (
      postDetails.some(
        (post) => post?.settings?.content_posting_method === 'UPLOAD'
      )
    ) {
      throw new BadBody(
        'tiktok-error-upload',
        JSON.stringify({ content_posting_method: 'UPLOAD' }),
        Buffer.from(''),
        'This TikTok post was saved for your TikTok inbox, which we no longer use. Open the post, check its TikTok settings and save it again.'
      );
    }

    const held = postDetails.map((post) => ({
      ...post,
      settings: tiktokPostSettings(post.settings),
    }));

    const [first] = held;
    if (
      first?.settings?.privacy_level === 'SELF_ONLY' &&
      this.assetBoolean(first?.settings?.brand_content_toggle)
    ) {
      throw new BadBody(
        'tiktok-error-upload',
        JSON.stringify({ brand_content_toggle: true }),
        Buffer.from(''),
        `${TIKTOK_BRANDED_NOT_PRIVATE} Untick "Branded content" or choose who can see it.`
      );
    }

    return super.postPending(id, accessToken, held, integration);
  }

  // Upstream's messages are shown to the owner: keep our brand in them, and
  // explain the one refusal every post meets before TikTok's audit.
  override handleErrors(body: string) {
    if (body.indexOf('unaudited_client_can_only_post_to_private_accounts') > -1) {
      return {
        type: 'bad-body' as const,
        value:
          'Until TikTok approves our app for public posts, your TikTok account must be set to private to post.',
      };
    }
    const handled = super.handleErrors(body);
    return handled ? { ...handled, value: rebrandText(handled.value) } : handled;
  }

  // These read TikTok with video.list or user.info.stats, which we don't ask
  // for yet: return nothing instead of calling TikTok and logging a refusal.
  override async analytics(): Promise<AnalyticsData[]> {
    return [];
  }

  override async postAnalytics(): Promise<AnalyticsData[]> {
    return [];
  }

  // said on "How your posts did"
  noPostNumbers() {
    return 'TikTok doesn’t share your posts’ numbers with us yet.';
  }

  override async missing(): Promise<{ id: string; url: string }[]> {
    return [];
  }

  override async releaseUrl(): Promise<string | undefined> {
    return undefined;
  }
}
