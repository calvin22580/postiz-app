// Check a generated tree and its exact archives offline. Schema inputs must be local, pinned copies.
import assert from 'node:assert/strict';
import { accessSync, readFileSync, readdirSync } from 'node:fs';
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
const url = config.connectorUrl(env);
const metadata = config.authorizationServerMetadata(env);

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
    longDescription: 4000,
    developerName: 80,
    category: 80,
  })) {
    assert.ok(ui[key]?.trim() && ui[key].length <= max, key);
  }
  assert.equal(ui.developerName, plugin.author.name);
  assert.equal(ui.logo, './assets/kanosena.png');
  assert.equal(ui.composerIcon, ui.logo);
  for (const key of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
    const link = new URL(ui[key]);
    assert.equal(link.origin, 'https://kanosena.com');
    assert.ok(!link.username && !link.password && link.href.length <= 1024);
    accessSync(join(import.meta.dirname, '../site/public', link.pathname, 'index.html'));
  }
  assert.ok(ui.capabilities.length <= 20 && ui.capabilities.every((s) => s.length <= 120));
  assert.equal(ui.defaultPrompt.length, 3);
  assert.equal(new Set(ui.defaultPrompt).size, 3);
  assert.ok(ui.defaultPrompt.every((s) => s.length <= 128 && !s.includes('@')));
  const { onboardingSkill, publication, review } = plugin.extensions['com.openai'];
  assert.equal(onboardingSkill, './skills/kanosena-start/SKILL.md');
  assert.ok(publication.release_notes.startsWith(plugin.version + ' '));
  const { positive, negative } = review.test_cases;
  assert.equal(positive.length, 5);
  assert.equal(negative.length, 3);
  assert.equal(new Set([...positive, ...negative].map((c) => c.prompt)).size, 8);
  for (const c of [...positive, ...negative]) assert.ok(c.prompt.trim() && c.description.trim());
  const tools = readFileSync(
    join(
      import.meta.dirname,
      '../../libraries/nestjs-libraries/src/ours/connector/connector.tools.ts'
    ),
    'utf8'
  );
  for (const c of positive) {
    assert.ok(c.tools_triggered.trim() && c.expected_behavior.trim());
    for (const tool of c.tools_triggered.split(', ')) assert.ok(tools.includes("'" + tool + "'"));
  }
}

export function checkFormats(files, validate) {
  for (const [path, data] of Object.entries(files)) {
    if (!/\.(json|md)$/.test(path)) continue;
    // Packages contain public metadata only. Refuse even placeholder credentials.
    const forbidden =
      /"(?:client_?secret|client_?id|headers|access_?token|api_?key|password|command|env|allowedTools)"\s*:|Bearer\s+\S+|-----BEGIN [^\n]*PRIVATE KEY|ai-assistants\.html/i;
    assert.ok(
      !forbidden.test(data.toString()),
      'Unexpected private field, command or pending link'
    );
  }
  const json = (path) => JSON.parse(files[path]);
  const registry = json('registry/server.json');
  validate.server(registry);
  assert.equal(registry.name, 'com.kanosena/kanosena');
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
  assert.deepEqual(transport.mcpServers, { kanosena: remote });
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
    assert.equal(plugin.version, '0.1.2');
    assert.ok(plugin.author.name && plugin.license && plugin.description);
  }
  assert.equal(claude.icon, codex.interface.logo);
  assert.ok(!('hooks' in claude) && !('hooks' in codex));
  const a = json('claude/.claude-plugin/marketplace.json');
  const b = json('codex/.agents/plugins/marketplace.json');
  assert.equal(a.name, 'kanosena-private');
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
  const skill = files['portable/kanosena/skills/kanosena-start/SKILL.md'].toString();
  assert.match(skill, /^---\nname: kanosena-start\ndescription: .{1,1024}\n---\n/);
  for (const word of [
    'waiting_for_review',
    'reviewAt',
    'Open in calendar',
    config.reviewUrl(env),
  ]) {
    assert.ok(skill.includes(word));
  }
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
