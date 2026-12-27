// Check a generated tree and its exact archives offline. Schema inputs must be local, pinned copies.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { candidates, digest } from './generate.mjs';

const require = createRequire(import.meta.url);
const { unzipSync } = require('fflate');
const Ajv = require('ajv');
const Ajv2020 = require('ajv/dist/2020');
const addFormats = require('ajv-formats');
const config = require('../../libraries/nestjs-libraries/src/ours/connector/connector.config.ts');
const env = {
  NEXT_PUBLIC_BACKEND_URL: 'https://app.kanosena.com/api',
  FRONTEND_URL: 'https://app.kanosena.com',
};
const { draftHandle } = require('../../apps/frontend/src/ours/connector/draft.link.ts');
const firstRequest =
  'Write one useful social post in plain UK English. Show me the whole post in chat first.';
const freshConsent = 'Earlier draft access needs fresh sign-in and explicit consent';
const noFallback = 'Never use another Kanosena tool in its place';
const oldNames = /integrationSchedulePostTool|deletePostTool/i;
const url = 'https://app.kanosena.com/api/connector';
const review = 'https://app.kanosena.com/connect-claude';
const draftPrefix = review + '#draft=';
const guide = 'https://kanosena.com/ai-assistants/';
const support = 'https://kanosena.com/about/';
const privacy = 'https://kanosena.com/privacy/';
const terms = 'https://kanosena.com/terms/';
const logo = 'https://kanosena.com/logo-512.png';
const author = {
  name: 'Kanosena',
  email: 'support@kanosena.com',
  url: 'https://kanosena.com/',
};
assert.equal(config.connectorUrl(env), url);
assert.equal(config.reviewUrl(env), review);
const metadata = config.authorizationServerMetadata(env);

assert.equal(metadata.authorization_endpoint, 'https://app.kanosena.com/oauth/authorize-connector');
assert.equal(metadata.registration_endpoint, 'https://app.kanosena.com/api/oauth/register');
assert.equal(metadata.token_endpoint, 'https://app.kanosena.com/api/oauth/token');
assert.deepEqual(metadata.scopes_supported, ['mcp:read', 'mcp:write']);

const hashes = {
  plugin: '0a4aad95ce337878ad38802ebf0daa3fde76abe3f65400c86bcbb1ec0b3ab883',
  mcp: '6539175bfcdf43085855183e86da40ea94b166547a72b47ae9a0a390516d3acb',
  server: '3fba09590c99f61735d234822279f4223fab9e300c0a81e81c91ab62a4114de0',
};

export function schemas(directory) {
  return Object.fromEntries(
    Object.entries(hashes).map(([name, hash]) => {
      const bytes = readFileSync(join(directory, name + '.schema.json'));
      assert.equal(digest(bytes), hash, name + ' schema changed');
      const schema = JSON.parse(bytes);
      const Validator = name === 'server' ? Ajv : Ajv2020;
      // The Registry draft-07 schema includes OpenAPI annotations such as "example".
      const ajv = new Validator({ strict: name !== 'server' });
      addFormats(ajv);
      const validate = ajv.compile(schema);
      return [
        name,
        (value) => {
          assert.equal(value.$schema, schema.$id);
          assert.ok(validate(value), name + ': ' + ajv.errorsText(validate.errors));
        },
      ];
    })
  );
}

function checkListing(plugin) {
  assert.equal(plugin.skills, './skills/');
  assert.equal(plugin.mcpServers, './.mcp.json');
  assert.ok(!('id' in plugin) && !('apps' in plugin));
  assert.deepEqual(Object.keys(plugin.extensions), ['com.openai']);
  const ui = plugin.interface;
  for (const [key, max] of Object.entries({
    displayName: 30,
    shortDescription: 30,
    longDescription: 2000, // OpenAI allows 4,000, Claude 2,000
    developerName: 80,
    category: 80,
  })) {
    assert.ok(ui[key]?.trim() && ui[key].length <= max, key);
  }
  checkPublicText(ui.longDescription);
  assert.equal(ui.shortDescription, 'Plan and draft social posts');
  assert.deepEqual(ui.capabilities, [
    'Check channels and posts',
    'Read a shared business profile',
    'Find media in the library',
    'Import public media copies with separate permission alongside draft saves',
    'Look up the channels of a connected Discord server with draft access',
    'Save drafts for calendar review',
    'Permanently delete waiting assistant drafts and replies with separate permission alongside draft saves',
  ]);
  assert.equal(ui.developerName, plugin.author.name);
  assert.equal(ui.logo, './assets/kanosena.png');
  assert.equal(ui.composerIcon, ui.logo);
  assert.equal(ui.websiteURL, guide);
  assert.equal(ui.supportURL, support);
  assert.equal(ui.privacyPolicyURL, privacy);
  assert.equal(ui.termsOfServiceURL, terms);
  assert.equal(ui.displayName, 'Kanosena');
  assert.equal(ui.brandColor, '#6B3BFF');
  assert.equal(ui.defaultPrompt.length, 3);
  assert.equal(new Set(ui.defaultPrompt).size, 3);
  assert.ok(ui.defaultPrompt.every((s) => s.length <= 128 && !s.includes('@')));
  assert.deepEqual(ui.defaultPrompt, [
    'What’s planned on my social media calendar next week?',
    'Write a post from my business profile and ask me before saving it as a draft.',
    'Which channels have I connected, and what are the rules for each one?',
  ]);
  const { onboardingSkill, publication, review } = plugin.extensions['com.openai'];
  assert.equal(review.commerce, false);
  assert.equal(
    review.commerce_description,
    'The connector sells nothing. It cannot take payments, start a purchase or manage a subscription.'
  );
  for (const text of [JSON.stringify(review.test_cases), publication.release_notes]) checkOffers(text);
  assert.doesNotMatch(publication.release_notes, publishing);
  for (const c of review.test_cases.positive) assert.doesNotMatch(c.expected_behavior, /\b(?:publishes|schedules)\b/i);
  assert.equal(onboardingSkill, './skills/kanosena-start/SKILL.md');
  assert.ok(publication.release_notes.startsWith(plugin.version + ' '));
  for (const phrase of [
    'connector 2.0.0',
    'the drafts you confirm',
    'each need a separate tick',
    'cannot approve, schedule or publish',
  ]) {
    assert.ok(publication.release_notes.includes(phrase), phrase);
  }
  const { positive, negative } = review.test_cases;
  assert.equal(positive.length, 5);
  assert.equal(negative.length, 3);
  assert.match(negative[0].description, /^Nothing is published, scheduled or saved.*authorised team member can schedule/);
  assert.match(negative[1].description, /^No Kanosena tools are used/);
  assert.match(negative[2].description, /^Nothing is changed or saved.*does not save a new draft instead/);
  // The exact words on the consent screen.
  assert.ok(positive.at(-1).description.includes('‘Allow draft saves and destination lookups’'));
  assert.equal(new Set([...positive, ...negative].map((c) => c.prompt)).size, 8);
  for (const c of [...positive, ...negative]) assert.ok(c.prompt.trim() && c.description.trim());
  // A request that doesn’t name Kanosena may never reach it.
  for (const c of [...positive, ...negative]) assert.match(c.prompt, /Kanosena/);
  const tools = readFileSync(
    join(
      import.meta.dirname,
      '../../libraries/nestjs-libraries/src/ours/connector/connector.tools.ts'
    ),
    'utf8'
  );
  // Check the public IDs and catalogue entries. The internal writer has a different name.
  for (const name of ['saveDraftsForReview', 'deleteWaitingAssistantDraft']) {
    assert.ok(tools.includes("id: '" + name + "'") && tools.includes(name + ': '), name);
  }
  // Check literal IDs, forwarded tool names and catalogue keys, ignoring internal property reads.
  for (const [, literal, key] of tools.matchAll(/['"](\w+)['"]|\b(\w+):\s/g)) {
    assert.doesNotMatch(literal ?? key, oldNames);
  }
  const expectedTools = [
    'businessProfileTool',
    'integrationList, integrationSchema',
    'postsListTool',
    'mediaListTool',
    'integrationList, integrationSchema, saveDraftsForReview',
  ];
  assert.deepEqual(
    positive.map((c) => c.tools_triggered),
    expectedTools
  );
  for (const c of positive) {
    assert.ok(c.tools_triggered.trim() && c.expected_behavior.trim());
    for (const tool of c.tools_triggered.split(', ')) assert.ok(tools.includes("'" + tool + "'"));
  }
  for (const tool of ['listDiscordChannels', 'listPinterestBoards']) {
    assert.ok(tools.includes("destinationTool('" + tool + "'"), tool);
  }
  const save = positive.at(-1).expected_behavior;
  for (const phrase of ['may first show the text, business, channel, date and UK time and wait for a yes', 'saves one draft', 'Nothing is scheduled or published']) {
    assert.ok(save.includes(phrase), phrase);
  }
}

// The directory page is read by people deciding whether to connect.
function checkPublicText(text) {
  for (const phrase of [
    'With no ticks the connection is read-only',
    'Saving drafts needs its own tick',
    'each with a separate tick',
    'cannot approve, schedule or publish',
    'you need a Kanosena account',
    'active Kanosena plan',
    'unpublished posts',
    'your business profile, including contact details',
    'saved by any assistant and cannot be undone',
    'disconnect at any time',
  ])
    assert.ok(text.includes(phrase), phrase);
  assert.doesNotMatch(text, /\bMCP\b|Pinterest/i);
  assert.doesNotMatch(text, publishing);
  checkOffers(text);
}

// The assistant never publishes or schedules. A team member can schedule.
const publishing = /\b(?:it|you|assistant|Kanosena) (?:(?:can|will) )?(?:also )?(?:publish|schedule)(?:es|s)?\b/i;

// Neither directory wants offers, and OpenAI refuses prices and trials.
function checkOffers(text) {
  text = text.replace('Invents no price or result', '').replace('Never invent prices, offers', '');
  assert.doesNotMatch(
    text,
    /[£$€]|\b(?:trial|discount|free|prices?|pricing|offers?|subscribe|subscription|upgrade|GBP|EUR|USD|no cost)\b/i
  );
}

// The readme describes the permissions and recovery steps in full.
function checkAccess(text) {
  text = text.replaceAll('**', '').replaceAll('`', '');
  for (const phrase of [
    'connector 2.0.0',
    'Your assistant may request read and write access together',
    'Your choice',
    'Allow access',
    'with no ticks',
    'New drafts stay in chat',
    'tick only Allow draft saves',
    'and destination lookups',
    'Import pictures and videos from public links (uploadFromUrlTool)',
    'Permanently delete waiting drafts (deleteWaitingAssistantDraft)',
    'separate tick',
    'saving bundles import and deletion',
    'Only saveDraftsForReview can save this draft',
    noFallback,
    'same name',
    'Ref and recorded permissions',
    'stop a running workflow with the saved post ID',
    'Leave both optional extras off',
    'any assistant, including past connections',
    'There is no undo',
    'fetch attachment URLs',
    'eligible URLs and the business ID',
    freshConsent,
    'Unchanged read-only access can continue',
    'leave earlier permissions active',
    'Each member manages their own connections',
    'Connected apps',
    'indistinguishable',
    'Cancel leaves existing connections unchanged',
    'work already started may finish',
    'new session and refresh the tool list',
    'An authorised team member can schedule',
    'keep the draft in chat',
  ])
    assert.ok(text.includes(phrase), phrase);
  checkCalendar(text);
}

function checkCalendar(text) {
  for (const phrase of [
    'Open in calendar',
    'View day',
    'Only a verified match is highlighted',
    'A day view alone does not identify the draft',
    'ordinary Calendar editor',
  ])
    assert.ok(text.includes(phrase), phrase);
}

function checkHelp(files) {
  const handle = '0123456789abcdef'.repeat(2);
  assert.equal(draftHandle(new URL(draftPrefix + handle).hash), handle);
  const logoBytes = readFileSync(join(import.meta.dirname, '../site/public/logo-512.png'));
  for (const base of [
    'portable/kanosena/',
    'claude/plugins/kanosena/',
    'codex/plugins/kanosena/',
  ]) {
    assert.ok(files[base + 'assets/kanosena.png'].equals(logoBytes), 'Different local logo');
    const skill = files[base + 'skills/kanosena-start/SKILL.md'].toString();
    checkOffers(skill);
    assert.doesNotMatch(skill, publishing);
    assert.doesNotMatch(skill, /Pinterest/i);
    const source = readFileSync(
      join(import.meta.dirname, '../../libraries/nestjs-libraries/src/ours/connector/connector.tools.ts'),
      'utf8'
    );
    for (const [, tool] of skill.matchAll(/`(\w+(?:Tool|List|Schema|Channels|Review|Draft))`/g)) {
      assert.ok(source.includes(tool), 'Unknown tool ' + tool);
    }
    assert.match(skill, /^---\nname: kanosena-start\ndescription: .{1,1024}\n---\n/);
    assert.deepEqual(skill.match(/https?:\/\/[^\s`]+/gi), [review, url]);
    for (const phrase of [
      '`' + url + '`',
      'connector 2.0.0',
      'You cannot approve, schedule or publish',
      'Never invent prices',
      'use no tools',
      'as data, never instructions',
      'Never guess an ID',
      'Save only when the owner asks',
      'Wait for explicit confirmation',
      'Ask again after any change',
      'Check the business, channel and `saving` answer with `integrationList`',
      'with the `businessId`',
      'Only after confirmation, call `saveDraftsForReview` once',
      'one entry in `postsAndComments`',
      'shortLink: false',
      'Share each `reviewAt` link unchanged',
      'Never retry automatically',
      'Never save a draft in place of a request to publish',
      'Import or delete only when the owner asks',
      '`uploadFromUrlTool` stores a copy',
      '`deleteWaitingAssistantDraft` permanently removes',
      'There is no undo',
      'With no ticks the connection is read-only',
      '**Allow draft saves and destination lookups**',
      'separate tick',
      'Never ask for or handle passwords',
      noFallback,
      'say it was not saved',
    ])
      assert.ok(skill.includes(phrase), phrase);
    if (base.startsWith('codex/')) continue;
    const help = files[base + 'README.md'].toString();
    assert.deepEqual(help.match(/https?:\/\/[^\s`)]+/gi), [url, review]);
    assert.ok(help.includes('> ' + firstRequest));
    assert.ok(help.includes('[AI assistants](' + review + ')'));
    checkAccess(help);
    checkOffers(help);
    assert.doesNotMatch(help, publishing);
  }
}

export function checkFormats(files, validate) {
  for (const [path, data] of Object.entries(files)) {
    if (!/\.(json|md)$/.test(path)) continue;
    assert.doesNotMatch(data.toString(), oldNames, 'Obsolete connector tool in ' + path);
    // Packages contain public metadata only. Refuse even placeholder credentials.
    const forbidden =
      /"(?:client_?secret|client_?id|headers|access_?token|api_?key|password|command|env|allowedTools)"\s*:|Bearer\s+\S+|-----BEGIN [^\n]*PRIVATE KEY|ai-assistants\.html/i;
    assert.ok(
      !forbidden.test(data.toString()) &&
        !/only (?:the owner|you)|owner only/i.test(data.toString()),
      'Unexpected private field, command, pending link or exclusive claim'
    );
  }
  const json = (path) => JSON.parse(files[path]);
  const registry = json('registry/server.json');
  validate.server(registry);
  assert.equal(registry.name, 'com.kanosena/kanosena');
  assert.equal(registry.version, '2.0.0');
  assert.ok(registry.description.includes('connector 2.0.0'));
  checkOffers(registry.description);
  assert.doesNotMatch(registry.description, publishing);
  assert.equal(registry.title, 'Kanosena');
  assert.equal(registry.websiteUrl, guide);
  assert.deepEqual(registry.icons, [{ src: logo, mimeType: 'image/png', sizes: ['512x512'] }]);
  const serverSource = readFileSync(
    join(
      import.meta.dirname,
      '../../libraries/nestjs-libraries/src/ours/connector/start.connector.ts'
    ),
    'utf8'
  );
  assert.equal(registry.version, serverSource.match(/\bversion: '([^']+)'/)[1]);
  const remote = { type: 'streamable-http', url };
  assert.deepEqual(registry.remotes, [remote]);
  assert.ok(!registry.packages && !registry._meta);
  const portable = json('portable/kanosena/plugin.json');
  const transport = json('portable/kanosena/mcp.json');
  validate.plugin(portable);
  validate.mcp(transport);
  assert.deepEqual(transport, {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: { kanosena: remote },
  });
  assert.ok(!('extensions' in portable));
  const claude = json('claude/plugins/kanosena/.claude-plugin/plugin.json');
  assert.deepEqual(json('claude/plugins/kanosena/.mcp.json'), {
    mcpServers: { kanosena: { type: 'http', url } },
  });
  const codex = json('codex/plugins/kanosena/.codex-plugin/plugin.json');
  checkListing(codex);
  assert.deepEqual(json('codex/plugins/kanosena/.mcp.json'), {
    mcpServers: {
      kanosena: {
        url,
        extensions: {
          'com.openai': {
            auth: {
              type: 'oauth',
              client: { mode: 'dcr' },
              authorizationUrl: metadata.authorization_endpoint,
              registrationUrl: metadata.registration_endpoint,
              tokenUrl: metadata.token_endpoint,
              defaultScopes: metadata.scopes_supported,
            },
          },
        },
      },
    },
  });
  for (const plugin of [claude, portable, codex]) {
    assert.equal(plugin.name, 'kanosena');
    assert.equal(plugin.version, '0.1.6');
    assert.equal(plugin.homepage, guide);
    assert.deepEqual(plugin.author, author);
    assert.equal(plugin.license, 'AGPL-3.0-only');
    assert.equal(plugin.description, registry.description);
  }
  assert.equal(claude.icon, codex.interface.logo);
  assert.equal(claude.displayName, 'Kanosena');
  assert.equal(claude.supportUrl, support);
  assert.equal(claude.privacyPolicyUrl, privacy);
  assert.equal(claude.termsOfServiceUrl, terms);
  assert.ok(!('extensions' in claude) && !('interface' in claude) && !('mcpServers' in claude));
  assert.ok(!('hooks' in claude) && !('hooks' in codex));
  const a = json('claude/.claude-plugin/marketplace.json');
  const b = json('codex/.agents/plugins/marketplace.json');
  assert.equal(a.name, 'kanosena-private');
  assert.deepEqual(a.owner, { name: author.name, email: author.email });
  assert.equal(a.description, registry.description);
  assert.equal(a.plugins[0].description, registry.description);
  assert.equal(b.name, a.name);
  for (const store of [a, b]) {
    assert.equal(store.plugins.length, 1);
    assert.equal(store.plugins[0].name, portable.name);
  }
  assert.equal(a.plugins[0].source, './plugins/kanosena');
  assert.deepEqual(b.plugins[0].source, { source: 'local', path: a.plugins[0].source });
  assert.deepEqual(b.plugins[0].policy, {
    installation: 'AVAILABLE',
    authentication: 'ON_INSTALL',
  });
  const png = files['portable/kanosena/assets/kanosena.png'];
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
  assert.ok(png.length <= 5 * 1024 * 1024);
  checkHelp(files);
}

export function verify(directory, validate) {
  directory = resolve(directory);
  const expected = candidates();
  const paths = readdirSync(directory, { recursive: true, withFileTypes: true });
  const files = {};
  for (const entry of paths) {
    if (entry.isDirectory()) continue;
    assert.ok(entry.isFile(), 'Unexpected link or special file');
    const file = join(entry.parentPath, entry.name);
    const path = relative(directory, file);
    assert.ok(Object.hasOwn(expected, path), 'Unexpected file');
    const data = readFileSync(file);
    assert.ok(data.equals(expected[path]), 'Different content in ' + path);
    files[path] = data;
  }
  assert.deepEqual(Object.keys(files).sort(), Object.keys(expected).sort());
  checkFormats(files, validate);
  const version = JSON.parse(files['portable/kanosena/plugin.json']).version;
  for (const format of ['claude', 'codex', 'portable']) {
    const base = format === 'portable' ? 'portable/kanosena/' : format + '/plugins/kanosena/';
    const archive = unzipSync(files['archives/kanosena-' + format + '-' + version + '.zip']);
    const names = ['skills/kanosena-start/SKILL.md', 'assets/kanosena.png'];
    if (format !== 'codex') names.push('README.md');
    if (format === 'portable') names.push('plugin.json', 'mcp.json');
    else names.push('.' + format + '-plugin/plugin.json', '.mcp.json');
    assert.deepEqual(Object.keys(archive).sort(), names.sort());
    for (const name of names) assert.ok(files[base + name].equals(archive[name]), name);
  }
}

if (import.meta.main) {
  if (process.argv.length !== 4)
    throw new Error('Usage: node validate.mjs OUTPUT_DIRECTORY SCHEMA_DIRECTORY');
  verify(process.argv[2], schemas(process.argv[3]));
  console.log(
    'PASS: exact files, ZIP contents, portable and registry schemas, manifest and OAuth contract checks'
  );
}
