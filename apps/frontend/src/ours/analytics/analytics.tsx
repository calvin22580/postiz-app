// OURS (2026-12-28): rendered by the root layout (one marked line). Reads on
// the server, when a page is asked for, what is switched on: PostHog's project
// key (public by design) and whether adverts are measured (yes or no only).
import { adResultsOn } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.config';
import { posthogKey } from './posthog';
import { CookieChoice } from './consent';

export const OursAnalytics = () => <CookieChoice posthogKey={posthogKey()} adverts={adResultsOn()} />;
