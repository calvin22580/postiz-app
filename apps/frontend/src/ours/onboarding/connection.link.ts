// OURS (2026-12-17): validate ordinary OAuth links before copying or opening them.
// Custom fields, extension and Web3 flows use nonces instead.
// OURS (2026-12-19): moved unchanged out of upstream's add.provider.component.tsx,
// which now imports it (tests: ours/plans/channel.connect.spec.ts).
// OURS (2026-12-27): remembers in this tab which sign-in it opened, for the
// Try again of channels/connect.failed.tsx.
const KEY = 'kanosena.connecting';
const LIFETIME = 60 * 60_000;

const rememberStart = (address: string) => {
  const [path, provider] = /\/integrations\/social\/([^/?]+)(?:\?.*)?$/.exec(address) || [];
  try {
    if (path) sessionStorage.setItem(KEY, JSON.stringify({ path, provider, at: Date.now() }));
  } catch {
    // Storage may be blocked: the way back is then only the Calendar.
  }
};

// The request that opened this tab's sign-in to a platform. Without one the
// sign-in came from somewhere else, such as a link to connect a channel for
// another business, or was a reconnection.
export const startedHere = (provider: string): string | undefined => {
  try {
    const start = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return start?.provider === provider && Date.now() - start.at < LIFETIME ? start.path : undefined;
  } catch {
    return;
  }
};

export const forgetStart = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
};

export const connectionLink = async (response: Response): Promise<string | undefined> => {
  if (!response.ok) return;
  try {
    const { url, err } = await response.json();
    if (err || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return;
    if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) return;
    rememberStart(response.url);
    return url;
  } catch {
    return;
  }
};
