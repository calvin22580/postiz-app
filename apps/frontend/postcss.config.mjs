// OURS (2026-12-15): Turbopack's PostCSS worker runs in the app directory without import.meta.dirname.
import { resolve } from 'node:path';
/** @type {ImportMeta & { dirname?: string }} */
const { dirname = '.' } = import.meta;

/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    [resolve(dirname, 'src/ours/sign-in/wallet-styles.cjs')]: {},
    tailwindcss: {},
  },
};

export default config;
