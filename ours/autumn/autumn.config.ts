// OURS (2026-12-20): Kanosena's pricing in Autumn, pushed with Autumn's CLI.
// Preview against Autumn's test side:  pnpm run preview   (atmn push)
// Apply it there:                      pnpm run push      (atmn push --yes)
// Live (production) only on Calvin's word: npx atmn push -p
// A push makes Autumn match this file exactly: anything not listed here is
// deleted, so the old sandbox catalogue stays listed in legacy.ts.
import { atmn, feature, plan } from 'atmn';
import { features, standard } from './catalog';
import { legacyFeatures, legacyPlans } from './legacy';

export default atmn({
  features: [...features, ...legacyFeatures].map(feature),
  plans: [standard, ...legacyPlans].map(plan),
  settings: {
    // GBP, EUR and USD prices on one plan
    multiCurrency: true,
    // a renewal that goes unpaid stops the plan's features until it is paid,
    // as the app's own billing does today
    blockOverdueEntitlements: true,
  },
});
