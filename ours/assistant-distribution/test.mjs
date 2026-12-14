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
  writeFileSync(join(output, 'archives/kanosena-codex-0.1.2.zip'), 'changed');
  assert.throws(() => verify(output, validators), /Different content/);
});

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
  ['wrong release', manifest, (value) => (value.version = '0.1.1')],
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
