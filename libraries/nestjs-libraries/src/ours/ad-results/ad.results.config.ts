// OURS (2026-12-28): telling the place an advert ran what it led to is off
// without both settings (ours/docs/visitors.md). The front end reads only
// whether it is on; the key stays on the server.
import { siteOf } from '@gitroom/helpers/ours/cookie.choice';

type Env = Record<string, string | undefined>;

// kanosena.com, with or without www, may make this one call as whoever is signed
// in to the app, and read the answer: a no given there. Safe to open: it takes
// nothing from the request, it can only delete the advert reference of the
// businesses that person owns, and it answers only that it did. A browser names
// the page itself in Origin, so any other website is still refused.
export const FORGET_PATH = '/ours/ad-results/forget';
export const websiteOrigins = (path?: string, env: Env = process.env) => {
  if (path !== FORGET_PATH || !env.FRONTEND_URL) return [];
  const { protocol, host } = new URL(env.FRONTEND_URL);
  return ['', 'www.'].map((www) => `${protocol}//${www}${siteOf(host)}`);
};

export const openAiAds = (env: Env = process.env) => {
  const pixel = env.OURS_OPENAI_ADS_PIXEL_ID?.trim();
  const key = env.OURS_OPENAI_ADS_API_KEY?.trim();
  return pixel && key ? { pixel, key } : null;
};

export const adResultsOn = (env: Env = process.env) => !!openAiAds(env);
