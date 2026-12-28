// OURS: owners type in any URL, and our server fetches it. Only public http(s)
// addresses are allowed, so nobody can point the crawler at our own network.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isBlockedIp } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';

export class UnsafeUrlError extends Error {}
// Nothing is known under that name
export class UnknownSiteError extends UnsafeUrlError {}

export const crawlerAllowsPrivate = () =>
  process.env.OURS_CRAWLER_ALLOW_PRIVATE === 'true';

const v4ToInt = (ip: string) =>
  ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;

const V4_BLOCKED: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
];

// Judged as upstream's own SSRF guard judges it
// (isBlockedIp), plus our IPv4 list. Its BlockList reads IPv6 in every
// form, so private IPv4 inside IPv6 (::ffff:7f00:1, which URL parsing makes
// of [::ffff:127.0.0.1], NAT64, 6to4, IPv4-compatible) is refused too.
export const isPrivateAddress = (ip: string): boolean => {
  if (isIP(ip) === 4) {
    const n = v4ToInt(ip);
    const ours = V4_BLOCKED.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (v4ToInt(base) & mask);
    });
    if (ours) return true;
  }
  return isBlockedIp(ip.replace(/%.*$/, ''));
};

// Accepts "example.co.uk" as well as full URLs.
export const normaliseWebsiteUrl = (raw: string): URL => {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new UnsafeUrlError('Please enter your website address.');
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new UnsafeUrlError('That does not look like a website address.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new UnsafeUrlError('Only web addresses (http or https) can be read.');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('Please enter the address without a login in it.');
  }
  if (!url.hostname.includes('.') && !crawlerAllowsPrivate()) {
    throw new UnsafeUrlError('That does not look like a website address.');
  }
  url.hash = '';
  return url;
};

export const assertPublicUrl = async (
  url: URL,
  allowPrivate = crawlerAllowsPrivate()
) => {
  if (allowPrivate) {
    return;
  }
  if (url.port && !['80', '443'].includes(url.port)) {
    throw new UnsafeUrlError('That website uses a port we cannot read.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => [])).map(
        (a) => a.address
      );
  if (!addresses.length) {
    throw new UnknownSiteError('We could not find that website. Is the address right?');
  }
  if (addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError('That address is not a public website.');
  }
};
