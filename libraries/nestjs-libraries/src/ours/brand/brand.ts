// OURS: brand name for text the backend sends to customers (emails).
// Same env variable as the frontend, so one setting renames everything.
const DEFAULT_BRAND_NAME = 'Kanosena';

export const brandName = (env: NodeJS.ProcessEnv = process.env) =>
  (env.NEXT_PUBLIC_BRAND_NAME || '').trim() || DEFAULT_BRAND_NAME;

// Whole-word, capitalised product name only: lower-case "postiz" in URLs,
// package names and commands is left alone.
const NAME_PATTERN = /(?<![@/.\w-])Postiz(?![\w-])/g;

export const rebrandText = (
  text: string,
  env: NodeJS.ProcessEnv = process.env
) => (text ? text.replace(NAME_PATTERN, brandName(env)) : text);

// How our server introduces itself to platforms and customers' own sites
// (Tumblr's API, a customer's WordPress site): our name and our public source
// code, like the website crawler, instead of upstream's "Postiz/1.0
// (+https://postiz.com)", which a customer can see in their site's logs.
export const appUserAgent = (env: NodeJS.ProcessEnv = process.env) =>
  `${brandName(env).replace(/[^a-z0-9]/gi, '') || DEFAULT_BRAND_NAME}/1.0 (+${
    (env.NEXT_PUBLIC_SOURCE_CODE_URL || '').trim() ||
    'https://github.com/calvin22580/postiz-app'
  })`;
