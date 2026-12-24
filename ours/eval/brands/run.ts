// OURS: brand test. Writes posts for real companies with the app's own
// pipeline, has them marked blind beside the companies' own posts, and says
// where ours fall short. How to run, and what it costs: ours/eval/README.md.
import { posts, readSites, today } from './collect';
import { rate } from './rate';
import { report } from './report';

const steps: Record<string, () => unknown> = { posts, read: readSites, today, rate, report };

(async () => {
  const step = steps[process.argv[2]];
  if (!step) {
    console.log(`Say which step to run: ${Object.keys(steps).join(', ')}`);
    process.exit(1);
  }
  await step();
})().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
