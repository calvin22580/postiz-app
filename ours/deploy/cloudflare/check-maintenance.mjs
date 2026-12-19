// OURS (2026-12-16): this tree has no production settlement authority,
// independent baseline fence or validated digest-pinned release pair.
// A binding name or a local approval flag cannot establish any of those.
// OURS (2026-12-18): the prototype is kept offline in src/maintenance.ts and
// src/maintenance.worker.ts. This check refuses a deploy that wires any part
// of it back in. Replace it only with the reviewed provisioning and evidence
// checks in maintenance.md. There is deliberately no deploy override.
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const wired = [
  [!/^\s*"main":\s*"src\/index\.ts",?\s*$/m.test(read('wrangler.jsonc')), 'wrangler.jsonc main is not src/index.ts'],
  [/maintenance|SETTLEMENT|OURS_MANAGED_BOOT/.test(read('src/index.ts')), 'src/index.ts uses the maintenance controller'],
  [/"?SETTLEMENT"?\s*:|OURS_MANAGED_BOOT/.test(read('wrangler.jsonc')), 'wrangler.jsonc configures the maintenance controller'],
  [/OURS_MANAGED_BOOT|no-autorestart/.test(read('start.sh')), 'start.sh requires a managed boot'],
].filter(([found]) => found).map(([, reason]) => reason);

if (wired.length) {
  console.error(
    'Deployment blocked. SETTLEMENT and the independent publishing hold are ' +
    'unprovisioned. Deploying this prototype would close app traffic. See maintenance.md.\n' +
    wired.join('\n')
  );
  process.exitCode = 1;
}
