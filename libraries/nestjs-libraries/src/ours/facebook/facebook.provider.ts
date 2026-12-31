// OURS: how many views, comments and shares a Page post got. Upstream reads how
// many people a feed post reached but how many times a reel was played, which
// can't be added up, and puts a reel's comments and shares together in one
// number ("Engagement"). "How your posts did" (ours/post-results) shows each on
// its own, so while it is on this adds them, and a feed post's views are times
// shown, as a reel's are.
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
    const { views, actions } = postId.includes('_') ? await this.feedNumbers(accessToken, postId) : this.reelNumbers(reported);
    const today = dayjs().format('YYYY-MM-DD');
    const more = (label: string, total: number) => ({ label, percentageChange: 0, data: [{ total: String(total), date: today }] });
    return [
      // named as what it is, people reached, so it is never read as views
      ...reported.map((metric) => (metric.label === 'Impressions' ? { ...metric, label: 'Unique Impressions' } : metric)),
      ...(typeof views === 'number' ? [more('Views', views)] : []),
      // Facebook leaves out an action nobody took
      ...(actions ? [more('Comments', Number(actions.comment) || 0), more('Shares', Number(actions.share) || 0)] : []),
    ];
  }

  // Asked on its own, so a refusal can't drop upstream's numbers.
  private async feedNumbers(accessToken: string, postId: string): Promise<{ views?: unknown; actions?: Actions }> {
    try {
      const { data } = await (
        await fetch(
          `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${postId}/insights?metric=post_media_view,post_activity_by_action_type&access_token=${accessToken}`
        )
      ).json();
      const valueOf = (name: string) => data?.find((metric: { name: string }) => metric.name === name)?.values?.[0]?.value;
      const actions = valueOf('post_activity_by_action_type');
      return { views: valueOf('post_media_view'), actions: actions && typeof actions === 'object' ? actions : undefined };
    } catch {
      return {};
    }
  }

  private reelNumbers(reported: AnalyticsData[]): { views?: unknown; actions?: Actions } {
    const engagement = reported.find((metric) => metric.label === 'Engagement');
    return {
      actions:
        engagement &&
        Object.fromEntries((engagement.breakdowns?.[0]?.values || []).map(({ label, total }) => [label.toLowerCase(), total])),
    };
  }
}
