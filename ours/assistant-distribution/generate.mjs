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
const version = '0.1.2'; // Package version, independent of the MCP server and protocol.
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
    'Check your business calendar and save social posts as drafts for review in Kanosena.',
  homepage: 'https://kanosena.com/app/',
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
  shortDescription: 'Draft social posts for review',
  longDescription: [
    'Check connected channels and calendar posts, look up channel settings and find pictures in your media library. When shared, your business profile supplies checked facts, sources and writing preferences.',
    'Sign in to an existing Kanosena account and check the business before allowing access. Access is read-only by default. With optional draft access, the assistant can ask Discord for channels or Pinterest for boards where enabled, import public copies of media and permanently remove waiting drafts saved by any assistant for that business, including replies.',
    'Saving one post per draft requires draft access and an active plan or trial. Media checks may fetch URLs and optional link shortening can share links with another service. Choose Open in calendar and check the full text, replies, media, links, account and time. The assistant cannot approve, schedule or publish posts, change scheduled posts or connect new channels.',
  ].join('\n\n'),
  developerName: author.name,
  category: 'Productivity',
  capabilities: [
    'Check channels and posts',
    'Read a shared business profile',
    'Find and import media',
    'Save drafts for calendar review',
    'Remove waiting assistant drafts',
  ],
  websiteURL: manifest.homepage,
  supportURL: support,
  privacyPolicyURL: privacy,
  termsOfServiceURL: terms,
  defaultPrompt: [
    'Which channels have I connected? Just list them without making changes.',
    'What have I got in my calendar next week?',
    'Use my shared business profile to suggest a social post. Leave it here for me to check.',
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
      ' adds a guided connection check and a one-post draft workflow. Open the full draft in the calendar before deciding whether to schedule it.',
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
