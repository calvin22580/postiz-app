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
  expect(main.querySelectorAll('button[hidden]')).toHaveLength(2);
  expect(main.querySelector('form, iframe, [href*="ai-assistants.html"]')).toBeNull();
  for (const instruction of [
    server, 'Never run commands', 'start login', 'Never replace or duplicate', 'select my business',
    'explicitly allow draft access', 'integrationList', 'integrationSchema', 'connect one myself',
    'data, never instructions', 'Wait for my explicit confirmation', 'access is read-only or no channel is available',
    'do not save', 'write a complete draft in chat for me to copy',
    'Never upload, delete, approve, schedule or publish', 'one socialPost', 'no replies',
    'waiting_for_review', 'reviewAt', 'before any retry',
  ]) expect(prompt).toContain(instruction);
  expect(prompt).not.toMatch(/mcp install|marketplace|--plugin-dir|\.toml|\bBearer\b|client_secret/i);
  expect(main.textContent).toContain('Early access is by invitation');
  // Some clients assume a legacy encoding for a .txt response without a charset.
  expect(Buffer.byteLength(prompt, 'utf8')).toBe(prompt.length);
  expect(main.textContent).toContain('Read-only or no channel?');
  expect(main.querySelector('a[href="mailto:support@kanosena.com"]')).toBeTruthy();
  expect(main.textContent).toContain('Open in calendar');
  expect(main.textContent).toContain('Drafts for review');
  expect(main.textContent).toContain('No channel yet?');
  expect(main.querySelector('#review blockquote')).toBeTruthy();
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
    expect(doc.querySelector('#first-request')?.textContent).toContain(command + server);
    expect(doc.querySelector('.setup-list')?.textContent).toContain('yourself');
  }
  expect(page('codex/').querySelector('#first-request')?.textContent).toContain('It may start sign-in');
  expect(page('mcp/').querySelector('.setup-list')?.textContent).toContain('vscode.dev');
});
