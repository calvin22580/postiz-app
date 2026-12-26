// OURS (2026-12-20): Kanosena's pricing in Autumn, pushed with Autumn's CLI.
// Preview against Autumn's test side:  pnpm run preview
// Apply it there:                      pnpm run push
// Live (production) only on Calvin's word: npx atmn push -p
// A push makes Autumn match this file exactly: anything not listed here is
// deleted, so on the test side the old sandbox catalogue stays listed in
// legacy.ts.
import { atmn, feature, plan } from 'atmn';
import { extraCurrencies, pushContents } from './catalogue';

// The old sandbox plans exist only on Autumn's test side. They are sent only
// when they are asked for by name, which only the test side's two commands in
// package.json do. Anything else, `npx atmn push -p` included, gets the launch
// catalogue alone. Never set the name anywhere else: the key below is the test
// one even during a live push, so it can't stop them.
// OURS (2026-12-23): this used to look for -p itself, but the CLI reads this
// file in a process of its own that never sees it, and a live preview listed
// the old plans.
const testSide = process.env.OURS_AUTUMN_OLD_PLANS === 'true' && (process.env.AUTUMN_SECRET_KEY ?? '').startsWith('am_sk_test_');
// OURS (2026-12-21): GBP only unless OURS_AUTUMN_CURRENCIES adds EUR or USD.
const contents = pushContents(testSide, extraCurrencies());

export default atmn({
  features: contents.features.map(feature),
  plans: contents.plans.map(plan),
  settings: contents.settings,
});
