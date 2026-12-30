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
const version = '0.1.7'; // Package version, independent of the MCP server and protocol.
const url = 'https://app.kanosena.com/api/connector';
const remote = { type: 'streamable-http', url };
const schema = 'https://agent-plugins.org/schemas/1.0.0/';
// The business name OpenAI verified. It refuses a listing whose developer name
// differs. Kanosena is a trading name of Steady Lamp Ltd.
const author = {
  name: 'Kanosena',
  email: 'support@kanosena.com',
  url: 'https://kanosena.com/',
};
const manifest = {
  name,
  version,
  author,
  description:
    'Write social posts, check your calendar and save drafts for review in Kanosena.',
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
  shortDescription: 'Plan and draft social posts',
  // The public listing in both directories. Claude allows 2,000 characters.
  longDescription: [
    'Kanosena is a social media calendar for small businesses. Connect it to ask for a post in plain English, check what is already planned and save a draft for your review. You check each draft and schedule it yourself in Kanosena.',
    'With the connection you can:',
    [
      '- See which channels are connected and the rules for each one.',
      '- Check your calendar, including attachments and replies.',
      '- Answer a customer question using facts from your business profile.',
      '- Find a picture or video in your media library.',
      '- Save one or more drafts, each with a suggested date and time.',
    ].join('\n'),
    'You choose the access when you sign in. With no ticks the connection is read-only. Saving drafts needs its own tick. Importing media from a public link and permanently deleting waiting drafts are optional extras, each with a separate tick. Anyone with the link can view an imported copy. Deleting covers waiting drafts saved by any assistant and cannot be undone.',
    'The assistant cannot approve, schedule or publish a post, change a scheduled post or connect a channel. A draft waits in your calendar until someone in your team opens it, checks it and schedules it.',
    'Before you connect: you need a Kanosena account. Saving also needs a connected channel and an active Kanosena plan. Plans aren’t currently available in the EU, Iceland, Liechtenstein or Norway. Even a read-only connection lets the assistant and its provider see unpublished posts, channels, media links and your business profile, including contact details and writing preferences. When a draft is saved, its attachment links may be fetched to check them. You can disconnect at any time under AI assistants in Kanosena. That stops new access. The assistant may keep what it has already received.',
  ].join('\n\n'),
  developerName: author.name,
  category: 'Productivity',
  capabilities: [
    'Check channels and posts',
    'Read a shared business profile',
    'Find media in the library',
    'Import public media copies with separate permission alongside draft saves',
    'Look up the channels of a connected Discord server with draft access',
    'Save drafts for calendar review',
    'Permanently delete waiting assistant drafts and replies with separate permission alongside draft saves',
  ],
  websiteURL: manifest.homepage,
  supportURL: support,
  privacyPolicyURL: privacy,
  termsOfServiceURL: terms,
  defaultPrompt: [
    'What’s planned on my social media calendar next week?',
    'Write a post from my business profile and ask me before saving it as a draft.',
    'Which channels have I connected, and what are the rules for each one?',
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
      ' is the first public release. It reads your channels, calendar, media library and shared business profile, and saves the drafts you confirm for review in Kanosena. Importing media and deleting waiting drafts each need a separate tick. It cannot approve, schedule or publish a post.',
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
      version: '2.0.0',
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
