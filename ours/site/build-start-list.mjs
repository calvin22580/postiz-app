// OURS (2026-12-28): builds public/start-list.js, the pasted-list box on the
// ChatGPT advert's page, from pages/start-list.ts and the app's own list reader.
// Run it when either changes: node ours/site/build-start-list.mjs
// pages/adverts.spec.ts fails while public/ holds an older one.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));

await build({
  entryPoints: [join(here, 'pages/start-list.ts')],
  outfile: process.argv[2] ?? join(here, 'public/start-list.js'),
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'safari15',
  // the app's clock follows the time zone in its settings, and this page has the visitor's own
  plugins: [{
    name: 'clock',
    setup({ onResolve, onLoad }) {
      onResolve({ filter: /set\.timezone$/ }, () => ({ path: 'clock', namespace: 'clock' }));
      onLoad({ filter: /.*/, namespace: 'clock' }, () => ({ contents: "export { default as newDayjs } from 'dayjs';", resolveDir: here }));
    },
  }],
});
console.log('wrote start-list.js');
