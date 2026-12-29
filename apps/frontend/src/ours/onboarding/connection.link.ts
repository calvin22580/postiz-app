// OURS (2026-12-17): validate ordinary OAuth links before copying or opening them.
// Custom fields, extension and Web3 flows use nonces instead.
// OURS (2026-12-19): moved unchanged out of upstream's add.provider.component.tsx,
// which now imports it (tests: ours/plans/channel.connect.spec.ts).
// OURS (2026-12-27): remembers in this tab which sign-in it opened, for the
// Try again of channels/connect.failed.tsx, and for which business: another
// tab can switch to a different one before they come back.
const KEY = 'kanosena.connecting';
const LIFETIME = 60 * 60_000;

type Query = Record<string, string | string[] | undefined>;

// What a platform hands back unchanged to say which sign-in this was: OAuth's
// state, or X's older token, which comes back as ?denied= after Cancel.
const ticket = ({ state, oauth_token, denied }: Query) => state || oauth_token || denied;

const rememberStart = (address: string, { searchParams }: URL, business?: string) => {
  const [path, provider] = /\/integrations\/social\/([^/?]+)(?:\?.*)?$/.exec(address) || [];
  const mark = ticket(Object.fromEntries(searchParams));
  try {
    if (path && mark && business) sessionStorage.setItem(KEY, JSON.stringify({ path, provider, mark, business, at: Date.now() }));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage may be blocked: the way back is then only the Calendar.
  }
};

// The request that opened this tab's sign-in to a platform. Without one the
// sign-in came from somewhere else, such as a link to connect a channel for
// another business, or was a reconnection. The mark tells those apart from a
// sign-in this tab opened earlier and never finished.
export const startedHere = (provider: string, query: Query): { path: string; business: string } | undefined => {
  try {
    const start = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return start?.provider === provider && start.mark === ticket(query) && Date.now() - start.at < LIFETIME
      ? { path: start.path, business: start.business }
      : undefined;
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

export const connectionLink = async (response: Response, business?: string): Promise<string | undefined> => {
  if (!response.ok) return;
  try {
    const { url, err } = await response.json();
    if (err || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return;
    if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) return;
    rememberStart(response.url, parsed, business);
    return url;
  } catch {
    return;
  }
};
