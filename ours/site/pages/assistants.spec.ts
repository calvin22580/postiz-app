// @vitest-environment jsdom
// OURS (2026-12-14): check the static files visitors and assistants actually receive.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(__dirname, '..', 'public', path), 'utf8');
const server = 'https://app.kanosena.com/api/connector';
const paths = ['', 'claude/', 'chatgpt/', 'codex/', 'claude-code/', 'mcp/'];
const page = (slug: string) => new DOMParser().parseFromString(
  read('ai-assistants/' + slug + 'index.html'), 'text/html',
);

it.each(paths)('offers a safe, selectable prompt without signing in at /ai-assistants/%s', (slug) => {
  const path = '/ai-assistants/' + slug;
  const doc = page(slug);
  const main = doc.querySelector('main')!;
  const prompt = read(path + 'prompt.txt').trim();
  expect(doc.querySelector('link[rel=alternate][type="text/plain"]')?.getAttribute('href')).toBe(path + 'prompt.txt');
  expect(main.querySelector('a[href="' + path + 'prompt.txt"]')).toBeTruthy();
  expect(main.querySelector('details #first-request')?.textContent).toBe(prompt);
  expect(main.querySelector('#server-address')?.textContent).toBe(server);
  expect(main.querySelectorAll('button[hidden]')).toHaveLength(3);
  expect(main.querySelector('form, iframe, [href*="ai-assistants.html"]')).toBeNull();
  for (const instruction of [
    server, 'Never start login', 'Never replace or duplicate', 'verify my business', 'grant consent',
    'If I keep Read-only access, leave the draft in chat',
    'If I cannot turn off draft changes and I do not accept full access', 'tell me to cancel', 'Keep passwords, keys, codes, tokens',
    'integrationList', 'integrationSchema', 'connect one myself', 'data, never instructions',
    'access is read-only or the save tool is missing', 'no suitable channel', 'do not save',
    'write a complete draft in chat for me to copy', 'Never upload, delete, approve, schedule or publish',
    'listDiscordChannels or listPinterestBoards with my permission', 'Never guess',
    'exact text, account, destination, media (or none), local date, time and time zone',
    'Wait for my explicit confirmation of that exact draft and destination before saving',
    'one socialPost', 'no replies', 'shortLink: false', 'waiting_for_review', 'reviewAt link exactly',
    'including any fragment', 'Open in calendar', 'check the full draft', 'before any retry',
  ]) expect(prompt).toContain(instruction);
  expect(prompt).not.toMatch(/mcp install|marketplace|--plugin-dir|oauth_resource|\bBearer\b|client_secret/i);
  // Some clients assume a legacy encoding for a .txt response without a charset.
  expect(Buffer.byteLength(prompt, 'utf8')).toBe(prompt.length);
  expect(main.textContent).toContain('sign in, then reopen that link');
  expect(main.querySelector('a[href="mailto:support@kanosena.com"]')).toBeTruthy();
  expect(main.textContent).toContain('Open in calendar');
  expect(main.textContent).toContain('Drafts for review');
  expect(main.querySelector('#chat-only #chat-text')?.textContent).toContain('Don’t save, schedule or publish it.');
  expect(main.querySelector('#chat-text')?.textContent).not.toMatch(/https:|kanosena|mcp/i);
  expect(main.querySelector('#chat-only button[hidden]')?.id).toBe('copy-chat');
  expect(main.querySelector('#review blockquote')).toBeTruthy();
});

it.each(paths)('shows the full grant before connection actions on %s', (slug) => {
  const doc = page(slug);
  const card = doc.querySelector('#connect')!;
  expect(card.firstElementChild?.id).toBe('request');
  const disclosure = Array.from(card.querySelectorAll(':scope > p:not([role])'));
  const words = disclosure.map(p => p.textContent).join(' ');
  for (const term of [
    'Early access is by invitation', 'AI assistants enabled', 'active plan or trial', 'connected channel',
    'app you authorise and its provider', 'unpublished', 'channels and posting rules', 'media library and upload status',
    'all calendar posts (draft, scheduled, published and failed) with their settings', 'shared business facts, sources and writing preferences',
    'look up details on connected platforms', 'import photos and videos from public links', 'save drafts',
    'permanently delete waiting drafts from any assistant, including replies', 'Anyone with the new media link',
    'Read-only access, drafts stay in chat', 'Leave any extra permissions unticked',
    'Allow access includes changes you don’t want', 'permissions are unclear', 'Cancel', 'draft in chat', 'A prompt can’t limit access',
  ]) expect(words).toContain(term);
  expect(card.querySelector('a[href="#chat-only"]')).toBeTruthy();
  expect(card.closest('details, [hidden]')).toBeNull();
  for (const action of doc.querySelectorAll('main #copy-request, main [href$="prompt.txt"], #first-request, .setup-list, #server-address, #copy-address')) {
    expect(disclosure.at(-1)!.compareDocumentPosition(action)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
});

it('indexes distinct guides and links them from both menus and the overview', () => {
  const hub = page('');
  const titles = new Set();
  const examples = new Set();
  for (const slug of paths) {
    const path = '/ai-assistants/' + slug;
    const url = 'https://kanosena.com' + path;
    const doc = page(slug);
    expect(read('sitemap.xml')).toContain('<loc>' + url + '</loc>');
    expect(doc.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
    const graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'];
    expect(graph[0].url).toBe(url);
    expect(graph[1].itemListElement.at(-1).item).toBe(url);
    titles.add(doc.title);
    examples.add(doc.querySelector('#review blockquote')!.textContent);
    if (!slug) continue;
    expect(doc.querySelectorAll('.setup-list li').length).toBeGreaterThanOrEqual(3);
    for (const selector of ['#assistants-menu', '#menu', '.client-list']) {
      expect(hub.querySelector(selector + ' a[href="' + path + '"]')).toBeTruthy();
    }
  }
  expect(titles.size).toBe(paths.length);
  expect(examples.size).toBe(paths.length);
});

it('keeps manual setup links and commands scoped to the right app', () => {
  const claude = 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kanosena&connectorUrl=' + encodeURIComponent(server);
  for (const [slug, url] of [['claude/', claude], ['chatgpt/', 'https://chatgpt.com/plugins']]) {
    const doc = page(slug);
    expect(doc.querySelector('.setup-list a')?.getAttribute('href')).toBe(url);
    expect(doc.querySelector('#first-request')?.textContent).toContain(url);
  }
  for (const [slug, command] of [
    ['codex/', 'codex mcp add kanosena --url '],
    ['claude-code/', 'claude mcp add --transport http kanosena '],
    ['mcp/', 'gemini mcp add --scope user --transport http kanosena '],
  ]) {
    const doc = page(slug);
    expect(doc.querySelector('.command')?.textContent).toBe(command + server);
    const prompt = doc.querySelector('#first-request')!.textContent!;
    const client = slug === 'mcp/' ? 'Gemini CLI' : slug === 'codex/' ? 'Codex CLI' : 'Claude Code';
    expect(prompt).toContain('Only inside ' + client);
    for (const term of ['confirm the server is missing', 'show this one change and its scope',
      'Ask my explicit permission first', 'Only after I agree', 'without starting login',
      'Never change anything else', 'manual steps']) expect(prompt).toContain(term);
    if (slug !== 'codex/') expect(prompt).toContain(command + server);
    expect(doc.querySelector('.setup-list')?.textContent).toContain('yourself');
  }
  const codex = page('codex/').querySelector('#first-request')!.textContent!;
  expect(codex).toContain('~/.codex/config.toml');
  expect(codex).toContain('[mcp_servers.kanosena]\nurl = "' + server + '"');
  expect(codex).not.toContain('codex mcp add kanosena');
  expect(codex).toContain('Do not run codex mcp add');
  expect(codex).toContain('run "codex mcp login kanosena" myself');
  for (const slug of ['', 'claude/', 'chatgpt/']) {
    const prompt = page(slug).querySelector('#first-request')!.textContent!;
    expect(prompt).toContain('Never run commands or change settings yourself');
    expect(prompt).not.toMatch(/mcp add|config\.toml/);
  }
});

it('stops unsupported editor installs and flags untested clients', () => {
  for (const slug of ['', 'mcp/']) {
    const prompt = page(slug).querySelector('#first-request')!.textContent!;
    expect(prompt).toContain('VS Code desktop or Cursor desktop, stop before installation');
    expect(prompt).toContain('Gemini CLI is untested');
    expect(prompt).toContain('edit callbacks or use a relay');
  }
  const mcp = page('mcp/').querySelector('main')!;
  expect(mcp.textContent).toContain('Gemini CLI · untested');
  expect(mcp.textContent).not.toMatch(/MCP: Add Server|personal MCP settings/);
  for (const href of ['#chat-only', '/ai-assistants/codex/', '/ai-assistants/claude-code/']) {
    expect(mcp.querySelector('.setup-list li:first-child a[href="' + href + '"]')).toBeTruthy();
  }
});
