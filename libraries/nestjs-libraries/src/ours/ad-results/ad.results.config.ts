// OURS (2026-12-28): telling the place an advert ran what it led to is off
// without both settings (ours/docs/visitors.md). The front end reads only
// whether it is on; the key stays on the server.
type Env = Record<string, string | undefined>;

export const openAiAds = (env: Env = process.env) => {
  const pixel = env.OURS_OPENAI_ADS_PIXEL_ID?.trim();
  const key = env.OURS_OPENAI_ADS_API_KEY?.trim();
  return pixel && key ? { pixel, key } : null;
};

export const adResultsOn = (env: Env = process.env) => !!openAiAds(env);
