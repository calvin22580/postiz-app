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
const version = '0.1.3'; // Package version, independent of the MCP server and protocol.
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
    'Draft a social post in chat and save it in Kanosena for calendar review with your permission.',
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
    'Turn a customer question into one social post using facts you confirm. Keep the words in chat if you cannot connect or save. With an invited Kanosena account and AI assistants enabled, check your channels, calendar and media library. Use shared business facts and writing preferences where available.',
    'Sign in yourself. Check the app, business and permissions. Your app and its provider may receive unpublished posts, settings, media and shared facts. Access starts read-only. Earlier grants require reconnection. Choosing draft access does not guarantee a save.',
    'Draft access can also allow Discord channel or Pinterest board lookups, public media imports and permanent deletion of waiting drafts and replies saved by any assistant for this business. Media checks may fetch URLs and optional shortening may send links to another service. A prompt cannot restrict permissions.',
    'Saving needs draft access, a connected channel and an active plan or trial. Confirm the exact post, account, channel, destination, links, media and local date, time and time zone before saving. Follow the review link, choose Open in calendar and check the full draft on the right day. Only you decide whether to schedule. The assistant cannot approve, schedule, publish or change scheduled posts.',
  ].join('\n\n'),
  developerName: author.name,
  category: 'Productivity',
  capabilities: [
    'Check channels and posts',
    'Read a shared business profile',
    'Find media and import public copies with draft access',
    'Look up Discord channels or Pinterest boards where enabled',
    'Save drafts for calendar review',
    'Remove waiting assistant drafts',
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
      ' starts with one post in chat, checks the destination before saving and keeps the full review link. Earlier grants require reconnection.',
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
