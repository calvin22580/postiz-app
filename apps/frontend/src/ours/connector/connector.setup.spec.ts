// @vitest-environment jsdom
// OURS (2026-12-14): exercise the real connector hook and both setup surfaces.
// Only the signed-in overview uses the mock fetch provider.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Guide, { generateMetadata } from '@gitroom/frontend/app/(legal)/ai-assistants.html/page';
import { GET } from '@gitroom/frontend/app/(legal)/ai-assistants.txt/route';
import { claudeInstallLink } from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import { ConnectorPage } from './connector.page';
import { clients, command, shortcut, starterPrompt, type Client } from './assistant.setup';
import { ConnectorSetup } from './connector.setup';

const request = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: vi.fn() }) }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));

vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'owner', orgId: 'bakery' }),
}));

const backend = 'https://app.kanosena.com/api';
const url = backend + '/connector';
const setup = {
  url,
  installLink: claudeInstallLink({ NODE_ENV: 'test', NEXT_PUBLIC_BACKEND_URL: backend, NEXT_PUBLIC_BRAND_NAME: 'Kanosena' }),
  profileShared: true,
};
const empty = { ...setup, on: true, userId: 'owner', workspace: { id: 'bakery', name: 'Private bakery' }, waiting: [], waitingTotal: 0, connections: [] } as const;
const clipboard = vi.fn();
const mount = () => render(createElement(SWRConfig, {
  value: { provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 },
}, createElement(ConnectorPage)));
const button = (name: string) => screen.getByRole('button', { name });
const select = (client: Client) => fireEvent.change(screen.getByRole('combobox'), { target: { value: client } });

beforeEach(() => {
  vi.stubEnv('OURS_MCP_CONNECTOR', 'true');
  vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', backend);
  vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
  vi.stubEnv('OURS_MCP_CONNECTOR_PROFILE', 'true');
  vi.stubGlobal('navigator', { clipboard: { writeText: clipboard.mockReset().mockResolvedValue(undefined) } });
  request.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('signed-out guide', () => {
  it('offers the same public setup before login without fetching any workspace', async () => {
    render(createElement(Guide));
    expect(screen.getByRole('link', { name: 'Add to Claude' }).getAttribute('href')).toBe(setup.installLink);
    expect(screen.getByText('Open AI assistants').getAttribute('href')).toBe('/connect-claude');
    expect(generateMetadata().title).toBe('Connect your AI assistant | Kanosena');
    const text = GET();
    expect(text.headers.get('Content-Type')).toContain('text/plain');
    expect(await text.text()).toBe(starterPrompt('other', setup));
    expect(screen.getByTestId('connector-what-it-can-do').textContent).toMatch(
      /Read-only access.*allow draft access.*publicly accessible media copies.*waiting drafts/
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps support and legal links without promising setup or drafts when switched off', () => {
    vi.stubEnv('OURS_MCP_CONNECTOR', 'false');
    vi.stubEnv('NEXT_PUBLIC_LEGAL_CONTACT_EMAIL', 'help@example.invalid');
    const { container } = render(createElement(Guide));
    expect(screen.getByRole('heading', { name: 'AI assistants' })).toBeTruthy();
    expect(screen.getByText(/Assistant setup is unavailable/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/draft|Open AI assistants/i);
    expect(container.querySelector('a[href="/connect-claude"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'help@example.invalid' }).getAttribute('href'))
      .toBe('mailto:help@example.invalid');
    expect(screen.getByRole('link', { name: 'Privacy' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Terms' })).toBeTruthy();
    expect(generateMetadata()).toEqual({
      title: 'AI assistants | Kanosena',
      description: 'Assistant setup is unavailable. Contact support for help.',
    });
    expect(screen.queryByText('Copy prompt')).toBeNull();
    expect(GET().status).toBe(404);
  });

  it.each(['http://example.test/connector', 'https://user@example.test/connector',
    url + '?key=bad', url + '#fragment', url + '\n', 'https://example.test/$(bad)/connector'])(
    'rejects unsafe configuration %s', (unsafe) => {
      const bad = { ...setup, url: unsafe };
      render(createElement(ConnectorSetup, { setup: bad }));
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(command('code', unsafe)).toBeUndefined();
      expect(shortcut('cursor', bad)).toBeUndefined();
      expect(starterPrompt('codex', bad)).toBe('');
    }
  );

  it('only links to validated configuration forms, including URL-only desktop payloads', () => {
    expect(shortcut('claude', { ...setup, installLink: 'https://elsewhere.invalid/' })).toBeUndefined();
    expect(shortcut('chatgpt', setup)?.href).toBe('https://chatgpt.com/plugins');
    const vs = shortcut('vscode', setup)!.href;
    expect(vs.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(vs.split('?')[1]))).toEqual({ type: 'http', url, name: 'kanosena' });
    const cursor = new URL(shortcut('cursor', setup)!.href);
    expect(cursor.protocol + '//' + cursor.host + cursor.pathname).toBe('cursor://anysphere.cursor-deeplink/mcp/install');
    expect(cursor.searchParams.get('name')).toBe('kanosena');
    expect(JSON.parse(atob(cursor.searchParams.get('config')!))).toEqual({ url });
  });
});

describe('AI assistants', () => {
  it('loads, retries a failed read, refreshes apps and respects a disabled overview', async () => {
    request.mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(Response.json(empty))
      .mockResolvedValueOnce(Response.json({ on: false }));
    mount();
    expect(screen.getByRole('status').textContent).toContain('Loading');
    fireEvent.click(await screen.findByText('Try again'));
    fireEvent.click(await screen.findByText('Refresh drafts and apps'));
    await screen.findByTestId('connector-off');
    expect(screen.queryByText('Copy prompt')).toBeNull();
    expect(request.mock.calls).toEqual(Array(3).fill(['/ours/connector']));
  });

  it('prioritises existing drafts but keeps their data and connection names out of the prompt', async () => {
    request.mockResolvedValue(Response.json({
      ...empty, waitingTotal: 1,
      connections: [{ name: 'Private fixture', id: 'private-app', connectedAt: '2026-12-01' }],
      waiting: [{ id: 'private-id', group: 'private-group', updatedAt: '2026-12-01', text: 'Private draft', publishDate: '2099-10-10',
        channel: { id: 'private-channel', name: 'Private channel', identifier: 'sandbox' } }],
    }));
    mount();
    const review = await screen.findByTestId('connector-waiting');
    expect(review.compareDocumentPosition(screen.getByTestId('connector-connect')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const key of Object.keys(clients) as Client[]) {
      select(key);
      expect((screen.getByTestId('connector-app-' + key) as HTMLInputElement).checked).toBe(true);
      fireEvent.click(button('Copy prompt'));
      await screen.findByText('Copied');
      const prompt = clipboard.mock.calls.at(-1)![0];
      expect(prompt).toBe(starterPrompt(key, setup));
      expect(prompt).toContain(url);
      expect(prompt).not.toMatch(/private/i);
      expect(prompt).toMatch(/businessProfileTool.*integrationList.*integrationSchema/);
      expect(prompt).toMatch(/read-only.*leave the drafts in chat.*listDiscordChannels.*listPinterestBoards.*permission/);
      expect(prompt).toMatch(/confirmation before saving[\s\S]*integrationSchedulePostTool.*no replies.*UTC/);
      expect(prompt).toMatch(/Never upload, delete, approve, schedule or publish.*waiting_for_review.*reviewAt/);
      expect(prompt).toMatch(/Never request credentials, start login, grant consent or bypass restrictions/);
    }
    expect(request.mock.calls).toEqual([['/ours/connector']]);
  });

  it('limits agent configuration to permissioned changes on the exact hosted endpoint', () => {
    for (const key of ['codex', 'code', 'gemini'] as const) {
      const prompt = starterPrompt(key, setup);
      expect(prompt).toMatch(/existing server.*conflict.*explicit permission.*without starting login/);
      expect(prompt).toContain('Never replace or duplicate');
      expect(starterPrompt(key, { ...setup, url: 'https://other.invalid/api/connector' })).not.toContain('Only after I agree');
    }
    expect(starterPrompt('claude', setup)).toContain(setup.installLink);
    expect(starterPrompt('code', setup)).toContain('claude mcp add --transport http kanosena ' + url);
    expect(starterPrompt('gemini', setup)).toContain('gemini mcp add --scope user --transport http kanosena ' + url);
    const codex = starterPrompt('codex', setup);
    expect(codex).toContain('[mcp_servers.kanosena]\nurl = "' + url + '"');
    expect(codex).not.toContain('codex mcp add kanosena');
  });

  it('copies manual commands and offers selected text after clipboard refusal', async () => {
    request.mockResolvedValue(Response.json({ ...empty, profileShared: false }));
    mount();
    await screen.findByText('Copy prompt');
    fireEvent.click(screen.getByRole('radio', { name: 'Codex CLI' }));
    fireEvent.click(screen.getByText('Show manual commands'));
    fireEvent.click(button('Copy command'));
    expect(clipboard).toHaveBeenCalledWith('codex mcp add kanosena --url ' + url);
    fireEvent.click(button('Copy sign-in command'));
    expect(clipboard).toHaveBeenCalledWith('codex mcp login kanosena');
    clipboard.mockRejectedValueOnce(new Error('clipboard blocked'));
    fireEvent.click(button('Copy prompt'));
    await screen.findByText(/Copy the selected text/);
    const field = screen.getByRole('textbox', { name: 'prompt' }) as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(field.selectionEnd - field.selectionStart).toBe(field.value.length);
    expect(field.value).toContain('Profile sharing is off');
    expect(field.value).not.toContain('businessProfileTool');
    select('chatgpt');
    expect(screen.queryByText(/Copy the selected text/)).toBeNull();
    fireEvent.click(button('Copy address'));
    await screen.findByText('Copied');
    expect(clipboard).toHaveBeenLastCalledWith(url);
  });
});
