// Local packaging only. No client configuration, network access or environment-based endpoints.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';

const require = createRequire(import.meta.url);
const { zipSync } = require('fflate');
const root = resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(join(import.meta.dirname, file));
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
export const digest = (data) => createHash('sha256').update(data).digest('hex');

const name = 'kanosena';
const version = '0.1.4'; // Package version, independent of the MCP server and protocol.
const url = 'https://app.kanosena.com/api/connector';
const remote = { type: 'streamable-http', url };
const schema = 'https://agent-plugins.org/schemas/1.0.0/';
const author = {
  name: 'Steady Lamp Ltd',
  email: 'support@kanosena.com',
  url: 'https://kanosena.com/',
};
const manifest = {
  name,
  version,
  author,
  description:
    'Write one post in chat or confirm a draft to save for review in Kanosena’s Calendar.',
  homepage: 'https://kanosena.com/ai-assistants/',
  license: 'AGPL-3.0-only',
};
const icon = 'assets/kanosena.png';
const skill = 'skills/kanosena-start/SKILL.md';
const source = './plugins/kanosena';
const marketplace = 'kanosena-private';
const support = 'https://kanosena.com/about/';
const privacy = 'https://kanosena.com/privacy/';
const terms = 'https://kanosena.com/terms/';
const listing = {
  displayName: 'Kanosena',
  shortDescription: 'Save social drafts for review',
  longDescription: [
    'Answer a customer question in one social post using facts you confirm. Start in chat without a connection. For Calendar, use an invited Kanosena account with AI assistants enabled. Sign in yourself. Check the domain, requesting app, return address, account and business.',
    'Read-only is the starting point. Choose Allow access with no ticks. Your app and provider can receive team data including unpublished posts, settings, channels, media links and shared business facts. Existing drafts are readable. New drafts stay in chat.',
    'For one draft, tick Allow draft saves if offered. This includes enabled Discord channel and Pinterest board lookups. Leave both optional extras off. Each requires saves and a separate tick. Public import contacts the source and creates a copy anyone with its link can view. Adjusting it can replace that copy. Permanent deletion covers waiting drafts saved for this business by any assistant, including past connections, and their replies. There is no undo. A prompt cannot limit access.',
    'Even with both extras off, checks may fetch attachment URLs more than once. If enabled, shortening can send eligible URLs and the business ID to a configured provider and create redirects before saving completes. The starter keeps shortening off. Channel rules can still remove links.',
    'Older combined draft permissions require fresh approval. Unchanged read-only access can continue. Reconnecting can add a connection and leave earlier permissions active. Each member manages their own connections. Before reconnecting, disconnect unwanted entries for this app and business in AI assistants → Connected apps, including all matching old entries if they are indistinguishable. Remove stale connections in the assistant too. Other connections, drafts and media remain. The app may retain shared data and work already started may finish.',
    'Review permissions yourself. Never send an assistant credentials or settings. If your sign-in session, business or permissions change, reload and check again. Cancel leaves existing connections unchanged. Check Connected apps if approval is uncertain. After approval, start a new session and refresh the tool list. Saving requires the save tool, a suitable connected channel and an active plan or trial. If any is missing or permissions look wrong, keep the draft in chat.',
    'Give permission before a destination lookup. Confirm the exact words, business, account, channel, destination, settings, links, media, local date, time and zone before saving. Follow the review link and check the business. Choose Open in calendar or View day if that is the only option. Only a verified match is highlighted. A day view alone does not identify the draft. Select the exact waiting draft and check everything including replies in the ordinary Calendar editor. An authorised team member can schedule there separately. The assistant cannot approve, schedule or publish. A save can persist after an error. Check Calendar before another request.',
  ].join('\n\n'),
  developerName: author.name,
  category: 'Productivity',
  capabilities: [
    'Check channels and posts',
    'Read a shared business profile',
    'Find media in the library',
    'Import public media copies with separate permission alongside draft saves',
    'Look up Discord channels or Pinterest boards with draft access where enabled',
    'Save drafts for calendar review',
    'Permanently delete waiting assistant drafts and replies with separate permission alongside draft saves',
  ],
  websiteURL: manifest.homepage,
  supportURL: support,
  privacyPolicyURL: privacy,
  termsOfServiceURL: terms,
  defaultPrompt: [
    'Draft one useful UK post in chat. Ask what we do, who we help and one customer question to answer. No tools or saves.',
    'Which channels have I connected? Just list them without making changes.',
    'Use my shared business profile to answer a customer question in one complete UK social post. Show me here. No saves.',
  ],
  brandColor: '#6B3BFF',
  composerIcon: './' + icon,
  logo: './' + icon,
};

const openAI = {
  onboardingSkill: './' + skill,
  review: JSON.parse(read('review.json')),
  publication: {
    release_notes:
      version +
      ' explains separate import and deletion permissions, fresh approval for older combined draft access and how to check a saved draft in Calendar.',
  },
};
const auth = {
  type: 'oauth',
  authorizationUrl: 'https://app.kanosena.com/oauth/authorize-connector',
  tokenUrl: 'https://app.kanosena.com/api/oauth/token',
  registrationUrl: 'https://app.kanosena.com/api/oauth/register',
  client: { mode: 'dcr' },
  defaultScopes: ['mcp:read', 'mcp:write'],
};

export function candidates() {
  const assets = { [icon]: read('../site/public/logo-512.png'), [skill]: read('SKILL.md') };
  const readme = read('plugin-readme.md');
  // The portable schema closes each server object. OAuth discovery belongs to the client.
  const portable = {
    'plugin.json': json({ $schema: schema + 'plugin.schema.json', ...manifest }),
    'mcp.json': json({ $schema: schema + 'mcp.schema.json', mcpServers: { [name]: remote } }),
    'README.md': readme,
    ...assets,
  };
  const claude = {
    '.claude-plugin/plugin.json': json({
      ...manifest,
      displayName: listing.displayName,
      icon: './' + icon,
      supportUrl: support,
      privacyPolicyUrl: privacy,
      termsOfServiceUrl: terms,
    }),
    '.mcp.json': json({ mcpServers: { [name]: { type: 'http', url } } }),
    'README.md': readme,
    ...assets,
  };
  // OpenAI requires explicit auth even when the server advertises discovery metadata.
  const codex = {
    '.codex-plugin/plugin.json': json({
      ...manifest,
      skills: './skills/',
      mcpServers: './.mcp.json',
      interface: listing,
      extensions: { 'com.openai': openAI },
    }),
    '.mcp.json': json({ mcpServers: { [name]: { url, extensions: { 'com.openai': { auth } } } } }),
    ...assets,
  };
  const files = {
    'registry/server.json': json({
      $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
      name: 'com.kanosena/kanosena',
      title: listing.displayName,
      version: '1.0.0',
      description: manifest.description,
      websiteUrl: manifest.homepage,
      icons: [
        { src: 'https://kanosena.com/logo-512.png', mimeType: 'image/png', sizes: ['512x512'] },
      ],
      remotes: [remote],
    }),
    'claude/.claude-plugin/marketplace.json': json({
      name: marketplace,
      description: manifest.description,
      owner: { name: author.name, email: author.email },
      plugins: [{ name, source, description: manifest.description }],
    }),
    'codex/.agents/plugins/marketplace.json': json({
      name: marketplace,
      interface: { displayName: 'Kanosena private' },
      plugins: [
        {
          name,
          source: { source: 'local', path: source },
          category: listing.category,
          policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        },
      ],
    }),
  };
  for (const [format, plugin] of Object.entries({ claude, codex, portable })) {
    const folder = format === 'portable' ? 'portable/kanosena' : format + '/plugins/kanosena';
    for (const [path, data] of Object.entries(plugin)) files[folder + '/' + path] = data;
    // ZIP timestamps use local wall time. A fixed local date keeps the bytes stable across zones.
    files['archives/kanosena-' + format + '-' + version + '.zip'] = Buffer.from(
      zipSync(plugin, { mtime: new Date(2026, 11, 14), level: 6 })
    );
  }
  files['SHA256SUMS'] = Buffer.from(
    Object.keys(files)
      .sort()
      .map((path) => digest(files[path]) + '  ' + path + '\n')
      .join('')
  );
  return files;
}

export function build(destination) {
  const output = join(realpathSync(dirname(resolve(destination))), basename(resolve(destination)));
  if (output === root || output.startsWith(root + sep))
    throw new Error('Choose a directory outside the checkout');
  const files = candidates();
  mkdirSync(output, { mode: 0o700 }); // Require a fresh directory. Never merge old files into a release.
  for (const [path, data] of Object.entries(files)) {
    const file = join(output, path);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
  }
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error('Usage: node generate.mjs NEW_OUTPUT_DIRECTORY');
  build(process.argv[2]);
}
