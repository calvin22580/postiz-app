// OURS (2026-12-21): two connected channels can share a name (one renamed
// like the other, or two accounts called the same), and then the Calendar's
// channel actions, the composer's channel picker and the weekly approval
// showed and announced them identically (QA R08-003). Where two channels on
// the same platform share a name, each gets a short suffix: its account
// handle when every one of them has a different handle, otherwise a number.
// Channels on different platforms never clash (a business's Facebook Page,
// Instagram and LinkedIn usually share its name), because the platform is
// already shown beside the name.
//
// The suffixes are worked out over all of the organisation's channels (the
// channel list's channels), with numbers following the channels' ids, so a
// channel has the same label on every screen, including the weekly approval,
// whose server works them out over the same list. A name no other channel on
// its platform shares is shown as it is. Only the label changes: choices and
// routing stay by id.
//
// A label made here never equals the name or label of another channel on the
// same platform: a channel the owner named "Fog Blue (2)" keeps that name, and
// the second "Fog Blue" skips to "Fog Blue (3)" (QA R09-004). Handles that
// would make such a label give way to numbers.
// Shared by the frontend and the server, so both label a channel the same.

export interface NamedChannel {
  id: string;
  name: string;
  // the platform it posts to (the channel list's `identifier`)
  identifier?: string | null;
  // the account's handle on its platform (the channel list's `display`)
  display?: string | null;
}

// Variants of one platform (a LinkedIn profile and a LinkedIn Page, Instagram
// through Facebook and Instagram on its own, and so on) show the same icon,
// so they count as one platform here.
const PLATFORM_VARIANTS: Record<string, string> = {
  'linkedin-page': 'linkedin',
  'instagram-standalone': 'instagram',
  'mastodon-custom': 'mastodon',
  'tiktok-business': 'tiktok',
};
const platformOf = (identifier?: string | null) =>
  PLATFORM_VARIANTS[identifier || ''] || identifier || '';

// The platform's name, for a sentence that names two channels called the same
// with no logo beside them (a business's Facebook Page and its Instagram).
const PLATFORM_NAMES: Record<string, string> = {
  gmb: 'Google Business Profile',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  whop: 'Whop',
  wordpress: 'WordPress',
  youtube: 'YouTube',
};
export const platformName = (identifier?: string | null) => {
  const platform = platformOf(identifier);
  return PLATFORM_NAMES[platform] || platform.charAt(0).toUpperCase() + platform.slice(1);
};

const shownKey = (identifier: string | null | undefined, text: string) =>
  `${platformOf(identifier)}\n${(text || '').trim().toLowerCase()}`;

const clashKey = (channel: NamedChannel) => shownKey(channel.identifier, channel.name);

const byId = (a: NamedChannel, b: NamedChannel) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// What tells each channel apart from another of the same name on the same
// platform: its handle, or its number ('2', '3'; the first keeps the bare
// name). A channel without a clash isn't in the map.
export const channelSuffixes = (channels: readonly NamedChannel[] = []) => {
  const groups = new Map<string, NamedChannel[]>();
  const seen = new Set<string>();
  // every name shown on each platform, and then every label made here, so a
  // made label never repeats one of them
  const taken = new Set<string>();
  for (const channel of channels) {
    if (!channel?.id || seen.has(channel.id)) continue;
    seen.add(channel.id);
    const key = clashKey(channel);
    taken.add(key);
    groups.set(key, [...(groups.get(key) || []), channel]);
  }
  const free = (channel: NamedChannel, suffix: string) =>
    !taken.has(shownKey(channel.identifier, labelText(channel.name, suffix)));

  const suffixes = new Map<string, string>();
  // groups in a fixed order, so the server and every screen agree whichever
  // order the channels come in
  const keys = [...groups.keys()].sort();
  for (const key of keys) {
    const group = groups.get(key)!;
    if (group.length === 1) continue;
    const handles = group.map((channel) =>
      typeof channel.display === 'string' ? channel.display.trim() : ''
    );
    const distinct =
      handles.every(Boolean) &&
      new Set(handles.map((handle) => handle.toLowerCase())).size === group.length &&
      group.every((channel, i) => free(channel, handles[i]));
    const take = (channel: NamedChannel, suffix: string) => {
      suffixes.set(channel.id, suffix);
      taken.add(shownKey(channel.identifier, labelText(channel.name, suffix)));
    };
    if (distinct) {
      group.forEach((channel, i) => take(channel, handles[i]));
      continue;
    }
    // the first by id keeps the bare name; the rest take the next number
    // that makes a label of its own
    let number = 1;
    for (const channel of [...group].sort(byId).slice(1)) {
      do number += 1;
      while (!free(channel, String(number)));
      take(channel, String(number));
    }
  }
  return suffixes;
};

// A channel's name with what tells it apart and any note ("test only") in
// one pair of brackets: "Fog Blue (2, test only)".
export const labelText = (name: string, suffix?: string | null, note?: string) => {
  const extra = [suffix, note].filter(Boolean).join(', ');
  return extra ? `${(name || '').trim()} (${extra})` : name;
};

// a label without what tells it apart: "Fog Blue (2)" is "fog blue"
const bareName = (name = '') => name.replace(/\s*\([^()]*\)\s*$/, '').trim().toLowerCase();

// For a sentence, which has no logo beside a name: a Page and an Instagram
// account of the same name say which platform they are, "Fog Blue (2,
// Facebook)" too.
export const nameApart = (
  among: { name?: string; identifier?: string | null }[],
  channel: { name?: string; identifier?: string | null }
) =>
  channel.name &&
  (among.filter(({ name }) => name === channel.name).length > 1 ||
    among.some((other) => bareName(other.name) === bareName(channel.name) && platformOf(other.identifier) !== platformOf(channel.identifier)))
    ? labelText(channel.name, platformName(channel.identifier)).replace(/\) \(([^()]*)\)$/, ', $1)')
    : channel.name;

export const channelLabels = (channels: readonly NamedChannel[] = []) => {
  const suffixes = channelSuffixes(channels);
  const labels = new Map<string, string>();
  for (const channel of channels) {
    if (channel?.id) labels.set(channel.id, labelText(channel.name, suffixes.get(channel.id)));
  }
  return labels;
};

// one channel's label among all the organisation's channels
export const channelLabel = (
  channels: readonly NamedChannel[] | undefined,
  channel: NamedChannel
) => channelLabels(channels).get(channel.id) ?? channel.name;
