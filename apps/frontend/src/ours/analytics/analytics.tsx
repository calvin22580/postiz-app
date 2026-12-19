// OURS (2026-12-19): rendered by the root layout (one marked line). Reads the
// PostHog project key on the server at request time, so the live app is
// switched on or off by OURS_POSTHOG_KEY alone, with no rebuild.
import { posthogKey } from './posthog';
import { OursAnalyticsKey } from './consent';

export const OursAnalytics = () => <OursAnalyticsKey posthogKey={posthogKey()} />;
