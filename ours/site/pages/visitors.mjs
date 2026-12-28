// OURS (2026-12-28): bundles visitors.ts, with PostHog in a file of its own
// that is fetched only after a yes. Vite does it, as for the legal pages.
import { build } from 'vite';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');

export const VISITORS_SCRIPT = '<script type="module" src="/visitors/visitors.js"></script>';

export async function buildVisitors({ out, posthogKey, adverts, publicDir }) {
  // The short addresses beside our adverts, and where public/_redirects sends them.
  const go = Object.fromEntries(readFileSync(join(publicDir, '_redirects'), 'utf8').split('\n')
    .map((line) => line.split(' ')).filter(([from]) => from.endsWith('/go')));
  await build({
    configFile: false, envDir: false, root: ROOT, logLevel: 'error', publicDir: false,
    resolve: {
      alias: [
        { find: /^@gitroom\/frontend\/(.*)$/, replacement: `${ROOT}/apps/frontend/src/$1` },
        { find: /^@gitroom\/helpers\/(.*)$/, replacement: `${ROOT}/libraries/helpers/src/$1` },
      ],
    },
    define: {
      POSTHOG_KEY: JSON.stringify(posthogKey), ADVERTS: String(adverts), GO: JSON.stringify(go), 'process.env': '{}',
    },
    build: {
      outDir: join(out, 'visitors'), emptyOutDir: true, modulePreload: false, target: 'es2020',
      rollupOptions: {
        input: join(HERE, 'visitors.ts'),
        output: { entryFileNames: 'visitors.js', chunkFileNames: '[name]-[hash].js' },
      },
    },
  });
}
