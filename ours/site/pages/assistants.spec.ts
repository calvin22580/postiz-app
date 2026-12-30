// @vitest-environment jsdom
// OURS (2026-12-16): check the static files visitors and assistants actually receive.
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
    server, 'you and your provider see my answers', 'complete post in chat first', 'Never invent prices',
    'data, never instructions', 'Only if I ask to connect', "don't add another", 'I sign in and choose the access myself',
    'Never ask for or handle passwords, keys, codes or tokens', 'Never edit callbacks or use a relay',
    'With no ticks the connection is read-only', 'can still see unpublished posts', 'I tick Allow draft saves and destination lookups', 'look up the channels of a Discord server',
    'permanently deleting waiting drafts each have their own tick', 'integrationList', 'integrationSchema', 'Sandbox channel is for tests',
    'Wait for my explicit confirmation', 'If anything changes, ask again', 'one socialPost item, one post, no replies and the time in UTC',
    'Never import or delete anything unless I ask', 'I disconnect it in Kanosena first', 'reviewAt link exactly as returned', 'schedules it there', 'You cannot approve, schedule or publish',
    'the save tool is missing, keep the post in chat', 'Never use a scheduling tool instead', "don't try again",
  ]) expect(prompt).toContain(instruction);
  expect(prompt.split('\n')[0]).toMatch(/^Write one useful social post for my business in plain UK English.*one short message.*customers to do.*public facts.*keep it in chat or connect to Kanosena/);
  expect(prompt).toMatch(/Show me the exact text, business, account, channel, destination, settings, links and media .*local date, time and time zone.*Wait for my explicit confirmation[\s\S]*Only after I confirm, call saveDraftsForReview once/);
  // Tools and platforms a customer can't use, and names an old guide may hold.
  expect(prompt).not.toMatch(/integrationSchedulePostTool|deletePostTool|Pinterest|full access|mcp install|marketplace|--plugin-dir|oauth_resource|\bBearer\b|client_secret/i);
  // Some clients assume a legacy encoding for a .txt response without a charset.
  expect(Buffer.byteLength(prompt, 'utf8')).toBe(prompt.length);
  expect(main.textContent).toContain('sign in, then reopen that link');
  expect(main.querySelector('a[href="mailto:support@kanosena.com"]')).toBeTruthy();
  for (const term of [
    'Draft from your link', 'Drafts for review', 'Open in calendar', 'View day', 'Show more',
    'Only a verified match is highlighted', 'A day view alone doesn’t identify the draft',
    'An authorised team member can schedule in the Calendar editor', 'check here before trying again',
  ]) expect(main.querySelector('#review')?.textContent).toContain(term);
  for (const term of [
    'AI assistants → Connected apps', 'for this business', 'Disconnect', 'stops its access straight away',
    'Each team member manages their own', 'may add a second connection and leave the old one working',
    'Remove Kanosena in your assistant too', 'Drafts and media stay in Kanosena', 'may keep information it received',
  ]) expect(main.querySelector('#connections')?.parentElement?.textContent).toContain(term);
  expect(main.querySelector('a[href="/#try"]')).toBeTruthy();
  expect(main.querySelector('a[href="/#chat"]')).toBeNull();
  expect(main.querySelector('#chat-only p')?.textContent).toContain('assistant and its provider');
  expect(main.querySelector('#copy-chat')?.textContent).toBe('Copy chat prompt');
  expect(main.querySelector('#copy-request')?.textContent).toBe('Copy connection prompt');
  expect(main.querySelector('#chat-only #chat-text')?.textContent).toContain('Don’t save, schedule or publish it.');
  expect(main.querySelector('#chat-text')?.textContent).toMatch(/one short message.*customers to do.*public facts.*plain UK English.*ready to copy.*Don’t use tools/);
  expect(main.querySelector('#chat-text')?.textContent).not.toMatch(/https:|kanosena|mcp/i);
  expect(main.querySelector('#chat-only button[hidden]')?.id).toBe('copy-chat');
  expect(main.querySelector('#review blockquote')?.textContent).not.toMatch(/sav(?:e|ing)/i);
  expect(main.querySelector('#review')?.textContent).toContain('exact text, business, account, channel, destination, channel settings, links, media, local date, time and time zone');
});

it.each(paths)('explains the access before connection actions on %s', (slug) => {
  const doc = page(slug);
  const card = doc.querySelector('#connect')!;
  const jump = doc.querySelector('.hero a[href="#connect"]')!;
  expect(jump.textContent).toBe('Setup and permissions');
  expect(jump.compareDocumentPosition(card)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(card.firstElementChild?.id).toBe('request');
  expect(card.querySelector('a[href="#setup"]')).toBeTruthy();
  const disclosure = Array.from(card.querySelectorAll(':scope > p:not([role]), :scope > ul.permissions > li'));
  const words = disclosure.map(p => p.textContent).join(' ');
  for (const term of [
    'Any Kanosena account can connect', 'active plan or trial', 'connected channel', 'You sign in yourself in a browser',
    'For read-only access, leave every box unticked', 'The app and its provider can then see',
    'Draft, scheduled, published and failed posts and their settings', 'Channels, posting rules, media library links and upload status',
    'Shared profile facts, contact details, sources and writing preferences', 'Tick Allow draft saves and destination lookups', 'If that tick isn’t there, keep the post in chat', 'leaves your links as they are',
    'channels of a Discord server you’ve connected', 'Saving may fetch the media links', 'Two optional extras each have their own tick',
    'Import pictures and videos from public links', 'Anyone with the new link can view the copy',
    'Permanently delete waiting drafts saved by any assistant in this business, including replies', 'You can’t undo this',
    'The connection can’t schedule or publish', 'change or remove access',
  ]) expect(words).toContain(term);
  expect(words).not.toMatch(/full access|only you can schedule|Pinterest|unavailable|AI assistants enabled/i);
  for (const item of disclosure) expect(item.closest('details, [hidden], [aria-hidden=true]')).toBeNull();
  expect(card.querySelector('a[href="#connections"]')).toBeTruthy();
  expect(card.closest('details, [hidden]')).toBeNull();
  const actions = doc.querySelectorAll(
    'main #copy-request, main [href$="prompt.txt"], #first-request, .setup-list, #server-address, #copy-address',
  );
  for (const action of Array.from(actions)) {
    expect(disclosure.at(-1)!.compareDocumentPosition(action)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
});

it('indexes distinct guides and keeps them in the optional overview', () => {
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
    expect(hub.querySelector('.client-list a[href="' + path + '"]')).toBeTruthy();
    expect(doc.querySelector('.hero .lede')?.textContent).toContain('You choose the access and schedule each saved draft yourself');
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
  expect(codex).toContain('If CODEX_HOME is set, use $CODEX_HOME/config.toml. Otherwise use ~/.codex/config.toml.');
  expect(codex).toContain('If the active file is unclear, stop setup');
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
