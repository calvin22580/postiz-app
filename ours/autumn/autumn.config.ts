// OURS (2026-12-20): Kanosena's pricing in Autumn, pushed with Autumn's CLI.
// Preview against Autumn's test side:  pnpm run preview   (atmn push)
// Apply it there:                      pnpm run push      (atmn push --yes)
// Live (production) only on Calvin's word: npx atmn push -p
// A push makes Autumn match this file exactly: anything not listed here is
// deleted, so on the test side the old sandbox catalogue stays listed in
// legacy.ts.
import { atmn, feature, plan } from 'atmn';
import { extraCurrencies, features, standardPlan } from './catalogue';
import { legacyFeatures, legacyPlans } from './legacy';

// The old sandbox plans exist only on Autumn's test side. They are sent only
// when the push is certainly a test-side one: no live flag (-p, --prod, or a
// bundle such as -py) and a test key. Anything else, a live push included,
// gets the launch catalogue alone, so they never reach Autumn's production side.
const liveFlag = process.argv.slice(2).some((arg) => arg === '--prod' || /^-[a-z]*p[a-z]*$/i.test(arg));
const testSide = !liveFlag && (process.env.AUTUMN_SECRET_KEY ?? '').startsWith('am_sk_test_');
const live = !testSide;
// OURS (2026-12-21): GBP only unless OURS_AUTUMN_CURRENCIES adds EUR or USD.
const currencies = extraCurrencies();

export default atmn({
  features: [...features, ...(live ? [] : legacyFeatures)].map(feature),
  plans: [standardPlan(currencies), ...(live ? [] : legacyPlans)].map(plan),
  settings: {
    // GBP, EUR and USD prices on one plan, once Autumn has it on for us
    multiCurrency: currencies.length > 0,
    // a renewal that goes unpaid stops the plan's features until it is paid,
    // as the app's own billing does today
    blockOverdueEntitlements: true,
  },
});
