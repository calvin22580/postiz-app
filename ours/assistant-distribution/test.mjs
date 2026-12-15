import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, candidates } from './generate.mjs';
import { checkFormats, schemas, verify } from './validate.mjs';

if (process.argv.length !== 3) throw new Error('Usage: node test.mjs SCHEMA_DIRECTORY');
const validators = schemas(process.argv[2]);

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'kanosena-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return join(base, 'release');
}

test('fresh builds verify byte for byte including all three ZIPs', (t) => {
  const output = fixture(t);
  build(output);
  verify(output, validators);
  assert.throws(() => build(output), { code: 'EEXIST' });
  assert.throws(() => build(join(import.meta.dirname, 'release')), /outside the checkout/);
});

test('unexpected files and links never become part of the release', (t) => {
  const output = fixture(t);
  build(output);
  const extra = join(output, 'claude/plugins/kanosena/extra');
  symlinkSync('README.md', extra);
  assert.throws(() => verify(output, validators), /Unexpected link/);
  rmSync(extra);
  writeFileSync(extra, 'surprise');
  assert.throws(() => verify(output, validators), /Unexpected file/);
  rmSync(extra);
  writeFileSync(join(output, 'archives/kanosena-codex-0.1.4.zip'), 'changed');
  assert.throws(() => verify(output, validators), /Different content/);
});

const claude = 'claude/plugins/kanosena/';
const codex = 'codex/plugins/kanosena/';
const portable = 'portable/kanosena/';
const manifest = codex + '.codex-plugin/plugin.json';
const transport = codex + '.mcp.json';
const auth = (value) => value.mcpServers.kanosena.extensions['com.openai'].auth;

for (const [scenario, file, mutate] of [
  [
    'OpenAI extension in portable transport',
    portable + 'mcp.json',
    (value) => {
      value.mcpServers.kanosena.extensions = JSON.parse(
        candidates()[transport]
      ).mcpServers.kanosena.extensions;
    },
  ],
  ['unknown portable field', portable + 'plugin.json', (value) => (value.skills = './skills/')],
  ['missing DCR endpoint', transport, (value) => delete auth(value).registrationUrl],
  ['unexpected header', transport, (value) => (value.mcpServers.kanosena.headers = {})],
  [
    'wrong consent URL',
    transport,
    (value) => (auth(value).authorizationUrl = 'https://example.org/'),
  ],
  [
    'missing review case',
    manifest,
    (value) => value.extensions['com.openai'].review.test_cases.negative.pop(),
  ],
  ['stale Codex release', manifest, (value) => (value.version = '0.1.3')],
  [
    'stale Claude release',
    claude + '.claude-plugin/plugin.json',
    (value) => (value.version = '0.1.3'),
  ],
  [
    'exclusive scheduling claim',
    manifest,
    (value) =>
      (value.extensions['com.openai'].review.test_cases.negative[0].description =
        'Only the owner can schedule.'),
  ],
  [
    'combined draft access in listing',
    manifest,
    (value) =>
      (value.interface.longDescription = value.interface.longDescription.replace(
        'Leave both optional extras off',
        'Turn on all permissions'
      )),
  ],
  ['wrong portable release', portable + 'plugin.json', (value) => (value.version = '1.0.0')],
  ['plugin version on server', 'registry/server.json', (value) => (value.version = '0.1.4')],
  ['altered Registry icon', 'registry/server.json', (value) => (value.icons[0].src += '?other')],
  ['wrong Registry guide', 'registry/server.json', (value) => (value.websiteUrl += '#private')],
  ['wrong portable guide', portable + 'plugin.json', (value) => (value.homepage += 'other/')],
  [
    'wrong Claude support path',
    claude + '.claude-plugin/plugin.json',
    (value) => (value.supportUrl = value.homepage),
  ],
  [
    'Claude extension mixing',
    claude + '.claude-plugin/plugin.json',
    (value) => (value.extensions = {}),
  ],
  [
    'unexpected Codex resource',
    transport,
    (value) => (value.mcpServers.kanosena.oauth_resource = value.mcpServers.kanosena.url),
  ],
  ['Codex endpoint slash', transport, (value) => (value.mcpServers.kanosena.url += '/')],
  ['Codex missing scope', transport, (value) => auth(value).defaultScopes.pop()],
  ['Codex URL with query', manifest, (value) => (value.interface.websiteURL += '?preview')],
  [
    'wrong privacy page',
    manifest,
    (value) => (value.interface.privacyPolicyURL = value.interface.termsOfServiceURL),
  ],
  ['wrong author site', manifest, (value) => (value.author.url += 'other/')],
  [
    'wrong review tool',
    manifest,
    (value) =>
      (value.extensions['com.openai'].review.test_cases.positive[0].tools_triggered =
        'integrationList'),
  ],
  [
    'missing review fragment in save case',
    manifest,
    (value) => {
      const save = value.extensions['com.openai'].review.test_cases.positive.at(-1);
      save.expected_behavior = save.expected_behavior.replace('#draft=', '');
    },
  ],
  [
    'unreleased link',
    manifest,
    (value) => (value.homepage = 'https://app.kanosena.com/ai-assistants.html'),
  ],
  ['client credentials field', transport, (value) => (auth(value).client.clientId = '')],
  [
    'unsafe marketplace path',
    'codex/.agents/plugins/marketplace.json',
    (value) => (value.plugins[0].source.path = '../'),
  ],
  [
    'Claude transport mismatch',
    'claude/plugins/kanosena/.mcp.json',
    (value) => (value.mcpServers.kanosena.type = 'sse'),
  ],
  ['wrong namespace', 'registry/server.json', (value) => (value.name = 'com.example/kanosena')],
  ['invalid registry release', 'registry/server.json', (value) => delete value.version],
]) {
  test('rejects ' + scenario, () => {
    const files = candidates();
    const value = JSON.parse(files[file]);
    mutate(value);
    files[file] = Buffer.from(JSON.stringify(value));
    assert.throws(() => checkFormats(files, validators), assert.AssertionError);
  });
}

for (const [scenario, base, path, original, replacement] of [
  ['wrong reference', claude, 'skills/kanosena-start/SKILL.md', '#draft=', '#review='],
  ['missing reference', codex, 'skills/kanosena-start/SKILL.md', '#draft=', ''],
  [
    'wrong handle length',
    portable,
    'skills/kanosena-start/SKILL.md',
    '32 lowercase',
    '64 lowercase',
  ],
  [
    'similar host',
    portable,
    'skills/kanosena-start/SKILL.md',
    'kanosena.com/api',
    'kanosena.com.example/api',
  ],
  [
    'unsafe skill suffix',
    codex,
    'skills/kanosena-start/SKILL.md',
    '/api/connector',
    '/api/connector?resource=other',
  ],
  [
    'automatic revocation claim',
    codex,
    'skills/kanosena-start/SKILL.md',
    'leave earlier permissions active',
    'revoke earlier permissions automatically',
  ],
  [
    'missing save side effect',
    claude,
    'README.md',
    'fetch attachment URLs',
    'check attachments locally',
  ],
  [
    'day view treated as a verified match',
    portable,
    'skills/kanosena-start/SKILL.md',
    'A day view alone does not identify',
    'A day view alone identifies',
  ],
  [
    'reused tool list',
    codex,
    'skills/kanosena-start/SKILL.md',
    'new session and refresh the tool list',
    'cached session',
  ],
  ['wrong disconnect URL', claude, 'README.md', '/connect-claude', '/connect-claude/'],
  [
    'stale access advice',
    portable,
    'README.md',
    'Older combined draft permissions require fresh approval',
    'Earlier grants still work',
  ],
]) {
  test('rejects ' + scenario, () => {
    const files = candidates();
    const file = base + path;
    files[file] = Buffer.from(files[file].toString().replace(original, replacement));
    assert.throws(() => checkFormats(files, validators), assert.AssertionError);
  });
}

test('rejects a different logo even when shared by every format', () => {
  const files = candidates();
  for (const base of [claude, codex, portable]) {
    const icon = base + 'assets/kanosena.png';
    files[icon] = Buffer.concat([files[icon], Buffer.from('extra')]);
  }
  assert.throws(() => checkFormats(files, validators), /Different local logo/);
});
