// OURS (2026-12-20): Autumn's sandbox catalogue as it stood before the move
// to Autumn billing, copied from Autumn on 20/12/2026. A push makes Autumn's
// catalogue match this config exactly, so anything left out would be deleted.
// These stay listed, unchanged, until step 10 of the move ("Remove the old
// path"): the sandbox mirror (libraries/.../ours/plans/autumn/scheduler*.ts)
// still uses the ks_scheduler_* plans, and validation.ts the test tiers.
// Then they are marked archived, not dropped.
import type { Feature, Plan } from 'atmn';

const metered = (featureId: string, name: string, consumable: boolean): Feature => ({
  featureId,
  name,
  type: 'metered',
  consumable,
});

export const legacyFeatures: Array<Feature> = [
  metered('caption_weeks', 'Weeks of posts written', true),
  metered('rewrites', 'Post rewrites', true),
  metered('blog_posts', 'Blog posts', true),
  metered('profile_builds', 'Website reads', true),
  metered('platforms', 'Platforms per week', false),
  metered('tracked_searches', 'Tracked searches', false),
  metered('ai_caption_week', 'AI weekly drafts', true),
  metered('ai_rewrite', 'AI rewrite', true),
  metered('ai_profile_read', 'AI website read', true),
  metered('ai_text_ad', 'AI text advert', true),
  metered('ai_blog_post', 'AI blog post', true),
  metered('ai_image_ad', 'AI image advert', true),
  metered('ai_video_ad_5s', 'AI video advert, per five seconds', true),
  {
    featureId: 'ai_credits',
    name: 'Shared AI credits (test)',
    type: 'credit_system',
    consumable: true,
    creditSchema: [
      { meteredFeatureId: 'ai_caption_week', creditCost: 20 },
      { meteredFeatureId: 'ai_rewrite', creditCost: 1 },
      { meteredFeatureId: 'ai_profile_read', creditCost: 5 },
      { meteredFeatureId: 'ai_blog_post', creditCost: 10 },
      { meteredFeatureId: 'ai_text_ad', creditCost: 2 },
      { meteredFeatureId: 'ai_image_ad', creditCost: 5 },
      { meteredFeatureId: 'ai_video_ad_5s', creditCost: 25 },
    ],
  },
  metered('ks_scheduler_channels', 'Scheduler channels', false),
  metered('ks_scheduler_posts', 'Scheduler posts', true),
];

type Allowance = [featureId: string, included: number, reset?: 'one_off' | 'month'];

// The test tiers all list the same features, in this order.
const tierItems = (allowances: Allowance[]): Plan['items'] =>
  allowances.map(([featureId, included, reset]) => ({
    featureId,
    included,
    ...(reset ? { reset: { interval: reset } } : {}),
  }));

const tier = (
  planId: string,
  name: string,
  description: string,
  price: number | null,
  allowances: Allowance[]
): Plan => ({
  planId,
  versionSlug: 'v1',
  name,
  description,
  group: 'kanosena',
  active: true,
  autoEnable: false,
  ...(price === null ? {} : { price: { amount: price, interval: 'month' as const } }),
  items: tierItems(allowances),
});

// blog posts, channels, platforms, rewrites, posts, AI credits, tracked
// searches, website reads, weeks of posts written
const tierAllowances = (
  reset: 'one_off' | 'month',
  [blog, channels, platforms, rewrites, posts, credits, searches, reads, weeks]: number[]
): Allowance[] => [
  ['blog_posts', blog, reset],
  ['channels', channels],
  ['platforms', platforms],
  ['rewrites', rewrites, reset],
  ['posts_scheduled', posts, reset],
  ['ai_credits', credits, reset],
  ['tracked_searches', searches],
  ['profile_builds', reads, reset],
  ['caption_weeks', weeks, reset],
];

export const legacyPlans: Array<Plan> = [
  {
    ...tier(
      'trial',
      '14-day free trial',
      '14 days to try Kanosena without a card. No automatic renewal.',
      null,
      tierAllowances('one_off', [1, 3, 3, 15, 15, 300, 10, 3, 2])
    ),
    freeTrial: { durationLength: 14, durationType: 'day', cardRequired: false },
  },
  tier('starter', 'Starter', 'Kanosena Starter at £79 per month. Sandbox only.', 79,
    tierAllowances('month', [2, 2, 1, 20, 25, 800, 10, 3, 5])),
  tier('growth', 'Growth', 'Kanosena Growth at £149 per month. Sandbox only.', 149,
    tierAllowances('month', [4, 4, 2, 60, 50, 1500, 25, 4, 5])),
  tier('pro', 'Pro', 'Kanosena Pro at £299 per month. Sandbox only.', 299,
    tierAllowances('month', [8, 8, 3, 150, 100, 3000, 50, 10, 5])),
  {
    planId: 'ks_scheduler_trial_v1',
    versionSlug: 'v1',
    name: 'Scheduler Trial',
    group: 'ks_scheduler',
    active: true,
    autoEnable: false,
    items: [
      { featureId: 'ks_scheduler_channels', included: 3 },
      { featureId: 'ks_scheduler_posts', included: 15, reset: { interval: 'one_off' } },
    ],
  },
  {
    planId: 'ks_scheduler_standard_v1',
    versionSlug: 'v1',
    name: 'Scheduler Standard',
    group: 'ks_scheduler',
    active: true,
    autoEnable: false,
    items: [
      { featureId: 'ks_scheduler_channels', included: 5 },
      { featureId: 'ks_scheduler_posts', included: 1_000_000, reset: { interval: 'one_off' } },
    ],
  },
];
