// OURS (2026-12-27): the guides under /guides/ for people choosing a tool: what
// each one costs in pounds, how two compare, which networks they post to, and
// the jobs people want one for. One file for each page in pages/buyers/, listed
// here in the order the hub shows them.
import * as bufferPricingUk from './buyers/buffer-pricing-uk.mjs';
import * as hootsuitePricingUk from './buyers/hootsuite-pricing-uk.mjs';
import * as metricoolPricingUk from './buyers/metricool-pricing-uk.mjs';
import * as laterPricingAndAlternatives from './buyers/later-pricing-and-alternatives.mjs';
import * as sproutSocialPricingAndAlternatives from './buyers/sprout-social-pricing-and-alternatives.mjs';
import * as bufferVsHootsuite from './buyers/buffer-vs-hootsuite.mjs';
import * as canvaContentPlanner from './buyers/canva-content-planner.mjs';
import * as postToAllSocialMediaAtOnce from './buyers/post-to-all-social-media-at-once.mjs';
import * as postToFacebookAndInstagramTogether from './buyers/post-to-facebook-and-instagram-together.mjs';
import * as scheduleInstagramStories from './buyers/schedule-instagram-stories.mjs';
import * as socialMediaPlannerTemplate from './buyers/social-media-planner-template.mjs';
import * as socialMediaToolPriceCalculator from './buyers/social-media-tool-price-calculator.mjs';

const all = [
  bufferPricingUk,
  hootsuitePricingUk,
  metricoolPricingUk,
  laterPricingAndAlternatives,
  sproutSocialPricingAndAlternatives,
  bufferVsHootsuite,
  canvaContentPlanner,
  postToAllSocialMediaAtOnce,
  postToFacebookAndInstagramTogether,
  scheduleInstagramStories,
  socialMediaPlannerTemplate,
  socialMediaToolPriceCalculator,
];

export const buyerGuides = all.map(({ guide }) => guide);
export const CALCULATOR_PATH = socialMediaToolPriceCalculator.guide.path;
export const buyerPages = (esc, paths) => all.map(({ page }) => page(esc, paths));
