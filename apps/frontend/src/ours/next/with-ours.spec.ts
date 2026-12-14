// OURS (2026-12-14): Webpack can see the tsconfig-expanded import first.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { withOurs } from './with-ours.mjs';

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
