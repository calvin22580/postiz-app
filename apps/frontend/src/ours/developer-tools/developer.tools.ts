// OURS: upstream's developer screens (Agents / Dev, Webhooks, the developer
// half of Apps, the "Connect Agents" onboarding step, the Developers link) and
// the upstream screens our own ones replace (Agent, Analytics, Billing) point
// customers at upstream's own docs, CLI, MCP server, OpenAI agent and USD
// pricing. They are hidden unless NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS=true.
// Nothing is deleted, and the backend public API is unchanged.

export const showDeveloperTools = () =>
  process.env.NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS === 'true';

// Settings tabs that belong to the developer tools. "Apps" stays: without
// developer tools it shows only Approved Apps, where customers revoke apps
// they have authorised.
const developerTabs = ['agents', 'webhooks'];

// "Teams" is left out unless the screen says otherwise (`useTeamsShown`,
// ours/team/team.invites.tsx).
export const customerSettingsTabs = <T extends { tab: string }>(
  tabs: T[],
  teams = false
) =>
  tabs.filter(
    ({ tab }) =>
      (showDeveloperTools() || !developerTabs.includes(tab)) &&
      (teams || tab !== 'teams')
  );

// Upstream screens a customer could open from the menu or by typing the
// address, and where they go instead.
// - Agent needs an OpenAI key we don't use, and can't schedule since M8.
// - Analytics is replaced by "What worked" (/results).
// - Billing is upstream's USD Stripe screen; ours is "Plan and usage".
// - Affiliate is upstream's own affiliate programme.
const hiddenScreens: { path: string; to: string }[] = [
  { path: '/agents', to: '/launches' },
  { path: '/analytics', to: '/results' },
  { path: '/billing', to: '/plan' },
  { path: 'https://affiliate.postiz.com', to: '/launches' },
];

const matches = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

// OURS (2026-12-16): lead with the scheduler and its media library.
// Preserve the original entries (including permission flags) and the
// relative order of everything else, including the separate settings menu.
const primaryPaths = ['/launches', '/media', '/plan'];
const menuRank = (path: string) => {
  const index = primaryPaths.indexOf(path);
  return index < 0 ? primaryPaths.length : index;
};
export const customerMenu = <T extends { path: string }>(items: T[]) =>
  showDeveloperTools()
    ? items
    : items
        .filter((item) => !hiddenScreens.some((screen) => matches(item.path, screen.path)))
        .sort((a, b) => menuRank(a.path) - menuRank(b.path));

// Where to send someone who types the address of a hidden screen, or null.
// Used once in proxy.ts.
export const hiddenScreenRedirect = (pathname: string): string | null => {
  if (showDeveloperTools()) {
    return null;
  }
  return (
    hiddenScreens.find((screen) => matches(pathname, screen.path))?.to || null
  );
};
