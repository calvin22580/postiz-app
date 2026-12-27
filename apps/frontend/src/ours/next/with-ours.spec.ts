import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { expect, it } from 'vitest';
import config from '../../../postcss.config.mjs';
import { fetchedLater, withOurs } from './with-ours.mjs';

const wallet = require.resolve('@solana/wallet-adapter-react-ui/styles.css');
const font = "@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap');";
const plugin = require.resolve('../sign-in/wallet-styles.cjs');
const processCss = async (css: string, from: string) =>
  (await postcss([require(plugin)]).process(css, { from })).css;

// OURS (2026-12-15): check the installed CSS so a changed import cannot slip through.
it('removes only the remote font from the installed wallet stylesheet', async () => {
  expect(config.plugins).toMatchObject({ [plugin]: {}, tailwindcss: {} });
  const css = readFileSync(wallet, 'utf8');
  expect(css).toContain(font);
  const result = await processCss(css, wallet);
  expect(result).not.toContain('fonts.googleapis.com');
  expect(result.trim()).toBe(css.replace(font, '').trim());
});

it('leaves other stylesheets, imports and literal text alone', async () => {
  expect(await processCss(font, wallet.replace('@solana', '@other'))).toBe(font);
  expect(await processCss(font, wallet.replace('styles.css', 'other.css'))).toBe(font);
  const remaining = `@import "./local.css";\n@import url("https://example.invalid/font");\n/* ${font} */`;
  expect((await processCss(font + '\n' + remaining, wallet)).trim()).toBe(remaining);
});

it('leaves CSS to PostCSS and preserves upstream bundler rules', () => {
  const upstream = { loaders: ['example'] };
  const config = withOurs({
    turbopack: { rules: { '*.svg': upstream } },
    webpack: (base: object) => ({ ...base, devtool: 'source-map' }),
  });
  expect(config.turbopack.rules).toEqual({
    '*.svg': upstream,
    '*.ts': expect.anything(),
    '*.tsx': expect.anything(),
    '*.json': expect.anything(),
  });
  const webpack = config.webpack({ module: { rules: [] } }, {});
  expect(webpack.devtool).toBe('source-map');
  expect(webpack.module.rules.some(({ test }: { test: RegExp }) => test.test(wallet))).toBe(false);
});

it.each([
  ['components/new-layout/logo', 'logo.tsx'],
  ['components/ui/logo-text.component', 'logo-text.tsx'],
])('uses the same brand component for both forms of %s', (component, file) => {
  const config = withOurs({});
  const { resolve } = config.webpack({ module: { rules: [] } }, {});
  const request = `@gitroom/frontend/${component}`;
  const frontend = fileURLToPath(new URL('../../../', import.meta.url));
  const expanded = path.join(frontend, 'src', component);
  const target = path.join(frontend, 'src/ours/brand', file);

  expect(path.resolve(frontend, config.turbopack.resolveAlias[request])).toBe(target);
  expect(resolve.alias[request + '$']).toBe(target);
  expect(resolve.alias[expanded + '$']).toBe(target);
});

// OURS (2026-12-27): a name missing from a stand-in fails the build, so this
// covers what the build can't say: which bundler uses it, and that both files exist.
it.each(Object.entries(fetchedLater))('fetches %s later', (request, file) => {
  const frontend = fileURLToPath(new URL('../../../', import.meta.url));
  const real = request
    .replace('@gitroom/frontend/', 'src/')
    .replace('@gitroom/react/', '../../libraries/react-shared-libraries/src/');

  expect(['.tsx', '.ts'].some((end) => existsSync(path.join(frontend, real + end)))).toBe(true);
  expect(existsSync(path.join(frontend, file))).toBe(true);
  const config = withOurs({});
  expect(config.turbopack.resolveAlias[request]).toBe(file);
  // Webpack would send the stand-in's own import of the real file back to it.
  const { resolve } = config.webpack({ module: { rules: [] } }, {});
  expect(resolve.alias[request + '$']).toBeUndefined();
});

it('keeps upstream headers and lets the browser keep icons for a day', async () => {
  const upstream = { source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] };
  const headers = await withOurs({ headers: async () => [upstream] }).headers();
  expect(headers).toEqual([
    upstream,
    { source: '/icons/:path*', headers: [{ key: 'Cache-Control', value: expect.stringContaining('max-age=86400') }] },
  ]);
  expect(await withOurs({}).headers()).toHaveLength(1);
});
