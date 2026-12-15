// OURS (2026-12-14): Webpack can see the tsconfig-expanded import first.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { withOurs } from './with-ours.mjs';

// OURS (2026-12-15): check the installed CSS so a changed import cannot slip through.
it('removes only the remote wallet font on both sign-in builds', () => {
  const config = withOurs({});
  const file = require.resolve('@solana/wallet-adapter-react-ui/styles.css');
  const css = readFileSync(file, 'utf8');
  const { module } = config.webpack({ module: { rules: [] } }, {});
  const rule = module.rules.find(({ test }: { test: RegExp }) => test.test(file));
  const turbo = config.turbopack.rules['**/node_modules/@solana/wallet-adapter-react-ui/styles.css'];

  expect(rule.use).toEqual(turbo.loaders);
  expect(rule.test.test('/node_modules/other/styles.css')).toBe(false);
  const result = require(rule.use[0])(css);
  expect(result).not.toContain('fonts.googleapis.com');
  expect(result.trim()).toBe(css.slice(css.indexOf('.wallet-adapter-button')).trim());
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
