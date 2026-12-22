// OURS: YouTube channel that asks Google only for the permissions it uses.
// Every YouTube scope is "sensitive", so Google reviews each one we request
// (OAuth app verification) and expects the smallest set that works. Upstream
// asks for eight, including full account management (`youtube`,
// `youtube.force-ssl`), `youtubepartner` (for YouTube content partners) and
// channel analytics, none of which our features use. What upstream's provider
// calls, and the scope that covers it:
// - userinfo.get (name, picture of the Google account): userinfo.profile
// - channels.list mine=true (the channel picker), videos.list with
//   processingDetails (is the upload ready?): youtube.readonly
// - resumable video upload and thumbnails.set: youtube.upload
// - videos.list statistics (post performance): public data, any of the above
// Channel analytics (reports.query, yt-analytics.readonly) is only used by
// upstream's Analytics screen, which customers don't see; add the scope back
// here, and to the Google verification, if that screen is ever turned on.
// It also keeps our name in the reconnect message upstream words as "mark
// Postiz as a trusted app".
// Everything else is upstream's YoutubeProvider, unchanged. Registered in
// place of upstream's provider by one marked line in
// integrations/integration.manager.ts.
import { YoutubeProvider } from '@gitroom/nestjs-libraries/integrations/social/youtube.provider';
import { rebrandText } from '@gitroom/nestjs-libraries/ours/brand/brand';

export class OursYoutubeProvider extends YoutubeProvider {
  // checkScopes is all-or-nothing, so ask only for what we need.
  override scopes = [
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/youtube.upload',
  ];

  override refreshErrorMessage(err: any): string | undefined {
    return rebrandText(super.refreshErrorMessage(err) || '') || undefined;
  }
}
