// OURS (2026-12-20): Kanosena's pricing in Autumn, pushed with Autumn's CLI.
// Preview against Autumn's test side:  pnpm run preview   (atmn push)
// Apply it there:                      pnpm run push      (atmn push --yes)
// Live (production) only on Calvin's word: npx atmn push -p
// A push makes Autumn match this file exactly: anything not listed here is
// deleted, so on the test side the old sandbox catalogue stays listed in
// legacy.ts.
import { atmn, feature, plan } from 'atmn';
import { features, standard } from './catalogue';
import { legacyFeatures, legacyPlans } from './legacy';

// The old sandbox plans exist only on Autumn's test side. A live push
// (atmn push -p) sends the launch catalogue alone, so they never reach
// Autumn's production side.
const live = process.argv.slice(2).some((arg) => arg === '-p' || arg === '--prod');

export default atmn({
  features: [...features, ...(live ? [] : legacyFeatures)].map(feature),
  plans: [standard, ...(live ? [] : legacyPlans)].map(plan),
  settings: {
    // GBP, EUR and USD prices on one plan
    multiCurrency: true,
    // a renewal that goes unpaid stops the plan's features until it is paid,
    // as the app's own billing does today
    blockOverdueEntitlements: true,
  },
});
