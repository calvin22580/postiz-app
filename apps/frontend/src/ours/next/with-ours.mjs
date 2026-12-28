// OURS: our additions to the frontend's Next.js config, applied by one marked
// line in apps/frontend/next.config.js. See ours/README.md at the repo root.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const brandDir = path.resolve(here, '../brand');
const defaults = JSON.parse(
  readFileSync(path.join(brandDir, 'brand.defaults.json'), 'utf8')
);

export const brandName = () => process.env.NEXT_PUBLIC_BRAND_NAME || defaults.name;

// Upstream modules we swap for our own, by import path.
const aliases = {
  '@gitroom/frontend/components/new-layout/logo': './src/ours/brand/logo.tsx',
  '@gitroom/frontend/components/ui/logo-text.component':
    './src/ours/brand/logo-text.tsx',
};

// OURS (2026-12-27): upstream modules that every page would otherwise download
// before it opens. Each stand-in has the names the app imports and fetches upstream's own
// module when it is needed; see ours/speed/load.later.tsx. Turbopack (what we
// build with) only: a stand-in imports the real file by its relative path, which
// the Webpack aliases below would send back to the stand-in.
export const fetchedLater = {
  '@gitroom/frontend/components/launches/bot.picture': './src/ours/speed/bot.picture.tsx',
  '@gitroom/frontend/components/launches/statistics': './src/ours/speed/statistics.tsx',
  '@gitroom/frontend/components/layout/continue.provider': './src/ours/speed/continue.provider.tsx',
  '@gitroom/frontend/components/layout/impersonate': './src/ours/speed/impersonate.tsx',
  '@gitroom/frontend/components/layout/language.component': './src/ours/speed/language.tsx',
  '@gitroom/frontend/components/new-launch/add.edit.modal': './src/ours/speed/add.edit.modal.tsx',
  '@gitroom/frontend/components/new-layout/sentry.feedback.component': './src/ours/speed/sentry.feedback.tsx',
  '@gitroom/frontend/components/onboarding/onboarding.modal': './src/ours/speed/onboarding.modal.tsx',
  '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font': './src/ours/speed/fallback.font.ts',
  '@gitroom/react/sentry/initialize.sentry.client': './src/ours/speed/sentry.client.ts',
};

export const withOurs = (config) => {
  const loader = {
    loader: require.resolve('../brand/rebrand.cjs'),
    options: {
      name: brandName(),
      // our legal pages: apps/frontend/src/app/(legal) by default, or these URLs if set
      links: {
        'https://postiz.com/terms': process.env.NEXT_PUBLIC_TERMS_URL || '',
        'https://postiz.com/privacy': process.env.NEXT_PUBLIC_PRIVACY_URL || '',
      },
    },
  };

  // Source files that may hold customer-facing text: the frontend itself, the
  // shared React library and its locale files. Never node_modules.
  // No `as`/`type`: the file keeps its own module type after the loader runs.
  const rebrandRule = () => ({
    condition: {
      all: [
        { not: 'foreign' },
        { path: /(apps[\\/]frontend[\\/]src|libraries[\\/]react-shared-libraries[\\/]src)[\\/]/ },
      ],
    },
    loaders: [loader],
  });

  const turbopack = config.turbopack || {};
  const upstreamWebpack = config.webpack;

  return {
    ...config,
    // OURS (2026-12-27): the browser keeps platform icons for a day, instead of
    // asking the server about each one on every page.
    headers: async () => [
      ...((await config.headers?.()) || []),
      {
        source: '/icons/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=86400' }],
      },
    ],
    // app/global-not-found.tsx: the app has several root layouts, so one
    // not-found page can't belong to any of them
    experimental: { ...config.experimental, globalNotFound: true },
    turbopack: {
      ...turbopack,
      resolveAlias: { ...(turbopack.resolveAlias || {}), ...aliases, ...fetchedLater },
      rules: {
        ...(turbopack.rules || {}),
        '*.tsx': rebrandRule(),
        '*.ts': rebrandRule(),
        '*.json': rebrandRule(),
      },
    },
    // Same behaviour when the frontend is built with webpack (next build --webpack).
    webpack: (webpackConfig, ctx) => {
      const out = upstreamWebpack ? upstreamWebpack(webpackConfig, ctx) : webpackConfig;
      out.resolve = out.resolve || {};
      out.resolve.alias = { ...out.resolve.alias };
      // OURS (2026-12-14): Next's Webpack paths plugin can expand the
      // @gitroom/frontend/* tsconfig mapping before alias resolution.
      // Match both exact requests without redirecting other components.
      for (const [request, replacement] of Object.entries(aliases)) {
        const target = path.resolve(here, '../../..', replacement);
        const expanded = path.resolve(here, '../..', request.slice('@gitroom/frontend/'.length));
        out.resolve.alias[request + '$'] = target;
        out.resolve.alias[expanded + '$'] = target;
      }
      out.module.rules.push({
        test: /\.(tsx?|json)$/,
        include: [
          path.resolve(here, '../../'),
          path.resolve(here, '../../../../../libraries/react-shared-libraries/src'),
        ],
        enforce: 'pre',
        use: [loader],
      });
      return out;
    },
  };
};
