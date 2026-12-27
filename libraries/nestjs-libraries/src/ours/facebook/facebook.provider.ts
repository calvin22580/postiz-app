// OURS: how many comments and shares a Page post got. Upstream reads a feed
// post's people reached, reactions and clicks, and puts a reel's comments and
// shares together in one number ("Engagement"). "How your posts did"
// (ours/post-results) shows each on its own, so while it is on this adds them.
// Same permission as upstream's own numbers (read_insights):
// https://developers.facebook.com/docs/graph-api/reference/insights/
// Everything else is upstream's FacebookProvider, unchanged. Registered in
// place of upstream's by one marked line in integrations/integration.manager.ts.
import dayjs from 'dayjs';
import { FacebookProvider, META_GRAPH_API_VERSION } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import type { AnalyticsData } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { postResultsOn } from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';

type Actions = Record<string, number | string>;

export class OursFacebookProvider extends FacebookProvider {
  override async postAnalytics(integrationId: string, accessToken: string, postId: string, date: number): Promise<AnalyticsData[]> {
    const reported = await super.postAnalytics(integrationId, accessToken, postId, date);
    // nothing reported: the post is gone, or Facebook isn't answering
    if (!postResultsOn() || !reported.length) {
      return reported;
    }
    const actions = postId.includes('_') ? await this.feedActions(accessToken, postId) : this.reelActions(reported);
    if (!actions) {
      return reported;
    }
    const today = dayjs().format('YYYY-MM-DD');
    // Facebook leaves out an action nobody took
    return [
      ...reported,
      ...(['comment', 'share'] as const).map((action) => ({
        label: action === 'comment' ? 'Comments' : 'Shares',
        percentageChange: 0,
        data: [{ total: String(Number(actions[action]) || 0), date: today }],
      })),
    ];
  }

  // Asked on its own, so a refusal can't drop upstream's numbers.
  private async feedActions(accessToken: string, postId: string): Promise<Actions | undefined> {
    try {
      const { data } = await (
        await fetch(
          `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${postId}/insights?metric=post_activity_by_action_type&access_token=${accessToken}`
        )
      ).json();
      const value = data?.[0]?.values?.[0]?.value;
      return value && typeof value === 'object' ? value : undefined;
    } catch {
      return undefined;
    }
  }

  private reelActions(reported: AnalyticsData[]): Actions | undefined {
    const engagement = reported.find((metric) => metric.label === 'Engagement');
    return (
      engagement &&
      Object.fromEntries((engagement.breakdowns?.[0]?.values || []).map(({ label, total }) => [label.toLowerCase(), total]))
    );
  }
}
