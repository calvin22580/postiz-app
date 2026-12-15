// @vitest-environment jsdom
// OURS (2026-12-15): cover hosted and self-hosted onboarding and the one-save prompt.
// OURS (2026-12-14): exercise the real connector hook and both setup surfaces.
// Only the signed-in overview uses the mock fetch provider.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
    const guidance = screen.getByText(/Reconnecting may add another connection/, { selector: 'p' }).textContent;
    expect(guidance).toMatch(/first disconnect unwanted entries.*AI assistants → Connected apps.*disconnect them all before reconnecting/);
    expect(guidance).toContain('Each team member manages their own connections for each business');
    expect(screen.getByTestId('connector-what-it-can-do').textContent).toMatch(
      /Read-only access.*Draft access adds saves.*public media copies.*waiting drafts.*each need a separate tick/
    );
    const access = screen.getByTestId('connector-what-it-can-do');
    expect(access.textContent).toMatch(/unpublished posts.*app and its provider.*business ID.*Anyone with the new link/);
    expect(access.compareDocumentPosition(screen.getByTestId('connector-add-to-claude')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(guidance).toContain('When moving to connector 2.0.0, earlier draft access needs fresh sign-in and explicit consent');
    expect(guidance).toContain('Unchanged read-only connections can stay as they are');
    expect(screen.getByText('saveDraftsForReview').parentElement?.textContent).toContain('Never use a scheduling tool instead');
    expect(guidance).toContain('Existing connections can still work on older installations');
    const read = screen.getByText(/leave all boxes unticked/, { selector: 'p' }).textContent;
    expect(read).toMatch(/Even if there are no boxes, check that the screen explicitly says Read-only access. Otherwise, choose Cancel.*tick only “Allow draft saves”/);
    const warning = screen.getByText(/bundles saving, import and deletion/, { selector: 'p' });
    expect(warning.textContent).toContain('choose Cancel and keep the draft in chat');
    expect(warning.compareDocumentPosition(button('Copy prompt')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warning.compareDocumentPosition(screen.getByTestId('connector-add-to-claude')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('connector-connect').textContent).toContain('exact text, business, account, channel, destination, channel settings, links, media, local date, time and time zone');
    expect(request).not.toHaveBeenCalled();
  });

  it('offers a plain text prompt without JavaScript, with the desktop warning before setup', async () => {
    const html = renderToStaticMarkup(createElement(Guide));
    expect(html).toMatch(/<noscript>.*href="\/ai-assistants\.txt".*<\/noscript>/);
    const prompt = await GET().text();
    expect(prompt).toMatch(/VS Code and Cursor desktop.*skip all setup and tool calls[\s\S]*manual setup/);
    expect(prompt).toContain('leave a complete draft in chat');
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
    'https://app.kanosena.com:443/api/connector', 'https://example.test:443/connector',
    url + '?key=bad', url + '#fragment', url + '\n', 'https://example.test/$(bad)/connector'])(
    'rejects unsafe or non-canonical configuration %s', (unsafe) => {
      const bad = { ...setup, url: unsafe };
      render(createElement(ConnectorSetup, { setup: bad }));
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(command('code', unsafe)).toBeUndefined();
      expect(shortcut('cursor', bad)).toBeUndefined();
      expect(starterPrompt('codex', bad)).toBe('');
    }
  );

  it.each(['vscode', 'cursor'] as const)('offers chat only before any hosted %s setup', async (client) => {
    render(createElement(Guide));
    const label = clients[client] + ' (chat only)';
    expect(screen.getByRole('option', { name: label })).toBeTruthy();
    expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    select(client);
    const warning = screen.getByText(/blocks automatic registration/, { selector: 'p' });
    expect(warning.textContent).toMatch(/web callbacks.*Codex CLI or Claude Code/);
    expect(warning.compareDocumentPosition(button('Copy prompt')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(shortcut(client, setup)).toBeUndefined();
    expect(screen.queryByRole('link', { name: /Open in (VS Code|Cursor)/ })).toBeNull();
    expect(screen.queryByText('Copy address')).toBeNull();
    expect(screen.queryByText(/Want to save a draft for review/)).toBeNull();
    fireEvent.click(button('Copy prompt'));
    await screen.findByText('Copied');
    const prompt = clipboard.mock.calls[0][0];
    expect(prompt).toMatch(/Use only facts I supply.*Do not attempt setup, call tools or save anything/);
    expect(prompt).not.toMatch(/saveDraftsForReview|connect to Kanosena|integrationSchedulePostTool|mcp add|MCP: Add Server|MCP settings|api\/connector/);
  });

  it('keeps validated desktop shortcuts and manual setup for self-hosted servers', () => {
    const url = 'https://self.example.test:8443/custom/connector';
    const selfHosted = { ...setup, url };
    render(createElement(ConnectorSetup, { setup: selfHosted }));
    for (const client of ['vscode', 'cursor'] as const) {
      select(client);
      expect(screen.getByTestId('connector-open-' + client).getAttribute('href')).toBe(shortcut(client, selfHosted)?.href);
      expect(screen.queryByText(/blocks automatic registration/)).toBeNull();
      expect(starterPrompt(client, selfHosted)).toContain('manual setup');
      expect(starterPrompt(client, selfHosted)).toContain(url);
    }
    expect(starterPrompt('other', selfHosted)).not.toContain('web callbacks');
    expect(shortcut('claude', { ...setup, installLink: 'https://elsewhere.invalid/' })).toBeUndefined();
    expect(shortcut('chatgpt', setup)?.href).toBe('https://chatgpt.com/plugins');
    const vs = shortcut('vscode', selfHosted)!.href;
    expect(vs.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(vs.split('?')[1]))).toEqual({ type: 'http', url, name: 'kanosena' });
    const cursor = new URL(shortcut('cursor', selfHosted)!.href);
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
      expect(screen.getByText(/provider receives what you share in chat/).compareDocumentPosition(button('Copy prompt')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.click(button('Copy prompt'));
      await screen.findByText('Copied');
      const prompt = clipboard.mock.calls.at(-1)![0];
      expect(prompt).toBe(starterPrompt(key, setup));
      expect(prompt).not.toMatch(/\bprivate\b|bakery|private-id|private-group|private-app|private-channel/i);
      expect(prompt).toMatch(/^Write one useful social post.*plain UK English.*one short message.*customers to do.*public facts.*No checklist/);
      expect(prompt).toMatch(/Before setup or tools.*complete draft in chat first, ready to copy/);
      expect(prompt).toMatch(/Never request credentials, start login, grant consent or bypass restrictions/);
      expect(prompt).toContain('Never change callbacks or use a relay');
      if (key === 'vscode' || key === 'cursor') continue;
      expect(prompt).toContain(url);
      expect(prompt).toContain('businessProfileTool');
      expect(prompt).toMatch(/no account.*unsupported.*consent fails or is declined.*read-only/);
      expect(prompt).toMatch(/save tool is missing.*no suitable connected channel.*facts I supply.*complete draft in chat/);
      expect(prompt).toContain('Attempt no writes or destination lookups');
      expect(prompt).toMatch(/cancel or dismiss consent, stop setup.*Do not use an older connection instead/);
      expect(prompt).toMatch(/Reconnecting may add another connection.*first disconnect unwanted entries.*AI assistants → Connected apps.*disconnect them all before reconnecting/);
      expect(prompt).toContain('Each team member manages their own connections for each business');
      expect(prompt).toMatch(/existing or inherited server.*Reuse an exact match.*Never replace or duplicate/);
      expect(prompt).toMatch(/check the app and business.*choose permissions myself.*separate tick/);
      expect(prompt).toMatch(/integrationList.*integrationSchema.*length limits.*settings.*required media/);
      expect(prompt).toMatch(/permission.*listDiscordChannels.*listPinterestBoards.*Confirm the destination.*Never guess IDs/);
      expect(prompt).toMatch(/exact text.*business.*channel settings.*links and media.*time zone.*explicit confirmation.*one draft/);
      expect(prompt).toMatch(/Only then call saveDraftsForReview once.*one socialPost item.*one post in postsAndComments/);
      expect(prompt).toMatch(/no replies.*UTC.*shortLink: false/);
      expect(prompt).toContain('Never upload, delete, approve, schedule or publish');
      expect(prompt).toMatch(/only for waiting_for_review.*reviewAt exactly.*#draft=.*Open in calendar.*View day.*channel, time and preview.*full draft.*editor.*never retry automatically.*check the calendar/);
    }
    expect(request.mock.calls).toEqual([['/ours/connector']]);
  });

  it.each(['hosted', 'self-hosted'])('keeps the same opening and consent rules across %s clients', (host) => {
    const url = host === 'hosted' ? setup.url : 'https://self.example.test:8443/custom/connector';
    for (const key of Object.keys(clients) as Client[]) {
      for (const profileShared of [false, true]) {
        const prompt = starterPrompt(key, { ...setup, url, profileShared });
        expect(prompt).not.toMatch(/integrationSchedulePostTool|deletePostTool|deleteWaitingAssistantDraft/);
        const opening = prompt.split('\n')[0];
        expect(opening).toContain('What would you like customers to do, and what public facts can I use?');
        expect(opening).toContain('you and your provider see my answers');
        if (host === 'hosted' && (key === 'vscode' || key === 'cursor')) {
          expect(prompt).not.toMatch(/connect to Kanosena|saveDraftsForReview|businessProfileTool/);
          expect(prompt).toContain('Do not attempt setup, call tools or save anything');
          continue;
        }
        expect(opening).toContain('Shall we keep it in chat or connect to Kanosena?');
        expect(prompt).toMatch(/ready to copy[\s\S]*Stop there unless I ask to connect or save[\s\S]*Only if I ask for setup/);
        expect(prompt).toContain('When moving to connector 2.0.0, earlier draft access needs fresh sign-in and explicit consent');
        expect(prompt).toContain('Unchanged read-only connections can stay as they are');
        expect(prompt).toContain('Existing connections can still work on older installations');
        expect(prompt).toContain('tell me to sign in myself then reopen the link');
        expect(prompt).toContain('For read-only access, leave all boxes unticked. Even if there are no boxes, check that the screen explicitly says Read-only access. Otherwise, choose Cancel.');
        expect(prompt).toMatch(/Before connecting.*If Allow access bundles saving, import and deletion, tell me to choose Cancel and keep the draft in chat with tools off[\s\S]*Only if I ask for setup/);
        expect(prompt).toContain('Never approve a bundle to check whether saving is available. Never reuse a bundled connection.');
        expect(prompt).toContain('Check the current tool list against my choices. If they differ, stop and keep the draft in chat.');
        expect(prompt).toContain('Show the exact text, business, account, channel, destination, channel settings, links and media (say if there are none), and suggested local date, time and time zone.');
        expect(prompt).toContain('Setup and consent do not confirm a save. Wait for my explicit confirmation of all these details to save this one draft for review. If anything changes or we start a new session, ask again.');
        expect(prompt).toContain('Do not use an older connection instead');
        expect(prompt).toContain('Only saveDraftsForReview can save this draft. If the server or client lacks it, stop and keep the post in chat.');
        expect(prompt).toContain('Never try an older tool or a scheduling tool instead');
        expect(prompt).toMatch(/explicit confirmation.*ask again.*call saveDraftsForReview once.*one socialPost item.*one post in postsAndComments.*no replies.*shortLink: false/);
        expect(prompt).toMatch(/only for waiting_for_review.*reviewAt exactly.*#draft=.*verified match.*full draft.*authorised team member.*never retry automatically/);
        expect(prompt.includes('businessProfileTool')).toBe(profileShared);
        expect(prompt.includes('shared profile details')).toBe(profileShared);
        expect(prompt).toContain(url);
      }
    }
  });

  it('limits agent configuration to permissioned changes on the exact hosted endpoint', () => {
    for (const key of ['codex', 'code', 'gemini'] as const) {
      const prompt = starterPrompt(key, setup);
      expect(prompt).toMatch(/conflict.*explicit permission.*if supported without starting login/);
      expect(prompt).toContain('Never replace or duplicate');
      expect(starterPrompt(key, { ...setup, url: 'https://other.invalid/api/connector' })).not.toContain('Only after I agree');
    }
    expect(starterPrompt('claude', setup)).toContain(setup.installLink);
    expect(starterPrompt('code', setup)).toContain('claude mcp add --transport http kanosena ' + url);
    expect(starterPrompt('gemini', setup)).toContain('gemini mcp add --scope user --transport http kanosena ' + url);
    const codex = starterPrompt('codex', setup);
    expect(codex).toContain('[mcp_servers.kanosena]\nurl = "' + url + '"');
    expect(codex).not.toContain('codex mcp add');
    expect(codex).toContain('If CODEX_HOME is set, use $CODEX_HOME/config.toml. Otherwise use ~/.codex/config.toml.');
    expect(codex).toContain('If the active file is unclear, stop setup');
    expect(codex).toMatch(/Leave oauth_resource unset/);
    expect(codex).toMatch(/login kanosena.*myself.*fresh session.*check \/mcp/);
    expect(starterPrompt('gemini', setup)).toContain('/mcp auth kanosena');
    expect(starterPrompt('gemini', setup)).toContain('Gemini CLI is untested');
  });

  it('shows owners how to check existing CLI connections and sign in themselves', () => {
    render(createElement(ConnectorSetup, { setup }));
    select('code');
    expect(screen.getByTestId('connector-panel-code').textContent).toMatch(/\/mcp.*inherited.*project.*claude mcp login kanosena/);
    select('gemini');
    expect(screen.getByText(/^Gemini CLI is untested/)).toBeTruthy();
    expect(screen.getByTestId('connector-panel-gemini').textContent).toMatch(/gemini mcp list privately.*user scope.*\/mcp auth kanosena/);
    select('codex');
    expect(screen.getByTestId('connector-panel-codex').textContent).toMatch(/codex mcp list privately.*oauth_resource unset.*fresh session.*\/mcp/);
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
    fireEvent.click(button('Copy draft access command'));
    expect(clipboard).toHaveBeenLastCalledWith('codex mcp login kanosena --oauth-client-registration dcr --scopes mcp:read,mcp:write');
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
