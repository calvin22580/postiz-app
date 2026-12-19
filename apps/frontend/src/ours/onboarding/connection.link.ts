// OURS (2026-12-17): validate ordinary OAuth links before copying or opening them.
// Custom fields, extension and Web3 flows use nonces instead.
// OURS (2026-12-19): moved unchanged out of upstream's add.provider.component.tsx,
// which now imports it (tests: ours/plans/channel.connect.spec.ts).
export const connectionLink = async (response: Response): Promise<string | undefined> => {
  if (!response.ok) return;
  try {
    const { url, err } = await response.json();
    if (err || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return;
    if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) return;
    return url;
  } catch {
    return;
  }
};
