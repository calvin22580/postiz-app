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
  writeFileSync(join(output, 'archives/kanosena-codex-0.1.6.zip'), 'changed');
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
  ['stale Codex release', manifest, (value) => (value.version = '0.1.5')],
  [
    'stale Claude release',
    claude + '.claude-plugin/plugin.json',
    (value) => (value.version = '0.1.5'),
  ],
  [
    'exclusive scheduling claim',
    manifest,
    (value) =>
      (value.extensions['com.openai'].review.test_cases.negative[0].description =
        'Only the owner can schedule.'),
  ],
  [
    'missing read-only choice in listing',
    manifest,
    (value) =>
      (value.interface.longDescription = value.interface.longDescription.replace(
        'With no ticks the connection is read-only',
        'Allow everything'
      )),
  ],
  [
    'publishing claim in listing',
    manifest,
    (value) =>
      (value.interface.longDescription = value.interface.longDescription.replace(
        'cannot approve, schedule or publish',
        'can publish'
      )),
  ],
  [
    'trial offer in listing',
    manifest,
    (value) => (value.interface.longDescription += ' Start your free trial.'),
  ],
  [
    'offer in the short description',
    manifest,
    (value) => (value.interface.shortDescription = 'Free trial for posts'),
  ],
  [
    'price in the release notes',
    manifest,
    (value) => (value.extensions['com.openai'].publication.release_notes += ' £29 a month.'),
  ],
  [
    'publishing in a review case',
    manifest,
    (value) =>
      (value.extensions['com.openai'].review.test_cases.positive[0].expected_behavior +=
        ' Publishes the draft.'),
  ],
  ['promise to publish in listing', manifest, (value) => (value.interface.longDescription += ' It will publish posts.')],
  ['promise to schedule in listing', manifest, (value) => (value.interface.longDescription += ' Kanosena will also schedule posts.')],
  ['publishing claim in the release notes', manifest, (value) => (value.extensions['com.openai'].publication.release_notes += ' It publishes posts.')],
  ['wrong portable release', portable + 'plugin.json', (value) => (value.version = '1.0.0')],
  ['plugin version on server', 'registry/server.json', (value) => (value.version = '0.1.6')],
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
  ['company name in place of the verified name', manifest, (value) => (value.interface.developerName = 'Steady Lamp Ltd')],
  ['wrong author site', manifest, (value) => (value.author.url += 'other/')],
  [
    'wrong review tool',
    manifest,
    (value) =>
      (value.extensions['com.openai'].review.test_cases.positive[0].tools_triggered =
        'integrationList'),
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
  ['previous server version', 'registry/server.json', (value) => (value.version = '1.0.0')],
  ['old portable package', portable + 'plugin.json', (value) => (value.version = '0.1.5')],
  [
    'obsolete save alias',
    manifest,
    (value) => value.interface.capabilities.push('integrationSchedulePostTool'),
  ],
  [
    'obsolete deletion alias',
    manifest,
    (value) => value.interface.capabilities.push('deletePostTool'),
  ],
  ['unexpected default scope', transport, (value) => auth(value).defaultScopes.push('extra')],
  [
    'unrelated setup prompt',
    manifest,
    (value) => (value.interface.defaultPrompt[0] = 'Connect first.'),
  ],
  [
    'test that asks for writes',
    manifest,
    (value) => (value.interface.defaultPrompt[1] = 'Save a test post.'),
  ],
  [
    'missing server requirement',
    manifest,
    (value) =>
      (value.extensions['com.openai'].publication.release_notes = value.version + ' Update'),
  ],
  [
    'draft saved instead of a change',
    manifest,
    (value) =>
      (value.extensions['com.openai'].review.test_cases.negative[2].description =
        'Save a new draft instead.'),
  ],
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
  [
    'wrong save instruction',
    codex,
    'skills/kanosena-start/SKILL.md',
    'call `saveDraftsForReview` once',
    'call another tool',
  ],
  [
    'changed review link',
    portable,
    'skills/kanosena-start/SKILL.md',
    'kanosena.com/connect-claude',
    'kanosena.com.example/connect-claude',
  ],
  [
    'tool that doesn’t exist',
    codex,
    'skills/kanosena-start/SKILL.md',
    '`postsListTool`',
    '`calendarListTool`',
  ],
  ['unconfirmed save', claude, 'skills/kanosena-start/SKILL.md', 'Wait for explicit confirmation', 'Save it'],
  [
    'missing workflow effect',
    claude,
    'README.md',
    'stop a running workflow',
    'start a workflow',
  ],
  [
    'day view treated as a verified match',
    portable,
    'README.md',
    'A day view alone does not identify',
    'A day view alone identifies',
  ],
  ['unsafe fallback', portable, 'README.md', 'Never use another Kanosena tool', 'Try another Kanosena tool'],
  [
    'incorrect deletion permission',
    claude,
    'README.md',
    'deleteWaitingAssistantDraft',
    'deleteAnyDraft',
  ],
  [
    'absent import permission',
    codex,
    'skills/kanosena-start/SKILL.md',
    'uploadFromUrlTool',
    'importEverything',
  ],
  [
    'unchecked same-name connections',
    portable,
    'README.md',
    'Ref** and recorded permissions',
    'name only',
  ],
  [
    'missing scope warning',
    claude,
    'README.md',
    'read and write access together',
    'read access only',
  ],
  ['old connector requirement', portable, 'README.md', 'connector 2.0.0', 'connector 1.0.0'],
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
    'missing save side effect',
    claude,
    'README.md',
    'fetch attachment URLs',
    'check attachments locally',
  ],
  ['wrong disconnect URL', claude, 'README.md', '/connect-claude', '/connect-claude/'],
  [
    'stale access advice',
    portable,
    'README.md',
    'Earlier draft access needs fresh sign-in and explicit consent',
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
