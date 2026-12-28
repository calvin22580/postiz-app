// @vitest-environment jsdom
// OURS (2026-12-12): the consent screen describes the access being granted
// and names the place upstream really sends the owner back to.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const consent = vi.hoisted(() => ({ resource: 'https://app.invalid/api/connector', scope: 'mcp:read mcp:write' }));
const request = vi.hoisted(() => vi.fn());
const recheck = vi.hoisted(() => vi.fn());
const app = vi.hoisted(() => ({ name: 'Sample & Co', redirectUrl: 'https://app.invalid/callback' }));
const status = vi.hoisted(() => ({
  on: true,
  consent: { account: 'o…@example.invalid', check: 'a'.repeat(64), revision: 'c'.repeat(64) },
  profileShared: false,
  draftSave: true, draftDelete: true, mediaImport: true,
  lookups: { discord: true, pinterest: false },
  workspace: { id: 'org-q', name: 'Demo & Co' } as { id: string; name: string } | undefined,
  scheduling: undefined as { leastNoticeMinutes: number; postsADay: number } | undefined,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams({ client_id: 'pca_test', response_type: 'code', redirect_uri: 'https://wrong.invalid', ...consent }),
}));
vi.mock('swr', () => ({
  SWRConfig: ({ children }: { children: React.ReactNode }) => children,
  default: () => ({ data: { connector: consent, app } }),
}));
vi.mock('@gitroom/frontend/ours/connector/connector.hooks', () => ({
  useConnectorStatus: () => ({ data: status, recheck }),
}));
vi.mock('@gitroom/frontend/components/new-layout/logo', () => ({ Logo: (): null => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));

import { ConsentPage, returnAddress, returnPlace, withIssuer } from '@gitroom/frontend/ours/connector/consent.page';

describe('consent screen permissions', () => {
  const renderConsent = (profileShared: boolean) => {
    status.profileShared = profileShared;
    return renderToStaticMarkup(createElement(ConsentPage, { logged: true }));
  };

  it.each([
    ['Allow access', 'approve'],
    ['Cancel', 'deny'],
  ])('can recover after the reply to %s is lost', async (name, action) => {
    request.mockReset().mockRejectedValueOnce(new Error('offline'));
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      const choose = screen.getByRole('button', { name });
      fireEvent.click(choose);
      expect((await screen.findByRole('alert')).textContent).toContain('check Connected apps');
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0][0]).toBe('/oauth/authorize');
      const sent = JSON.parse(request.mock.calls[0][1].body);
      expect(sent.action).toBe(action);
      expect(sent.kanosena_connector).toEqual({
        ...consent, allowWrite: false, allowDelete: false, allowImport: false, ...(action === 'approve' ? { consentCheck: status.consent.check, revision: status.consent.revision } : {}),
      });
      expect(sent.organization_id).toBe(action === 'approve' ? 'org-q' : undefined);
      expect(choose.hasAttribute('disabled')).toBe(false);
    } finally {
      page.unmount();
    }
  });

  // OURS (2026-12-15): the current decision is also the description of Allow access.
  it('describes the default, draft choice and risks before either decision', () => {
    request.mockReset();
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      const save = screen.getByRole('checkbox', {
        name: 'Allow draft saves and destination lookups',
        description: /Leave unticked for read-only access.*connected channel.*active plan or trial.*Discord.*attachments even without import.*business ID/,
      }) as HTMLInputElement;
      const choice = screen.getByRole('status');
      const allow = screen.getByRole('button', { name: 'Allow access', description: /Read-only access.*can’t contact/ });
      expect(choice.getAttribute('aria-atomic')).toBe('true');
      expect(choice.textContent).not.toMatch(/Business|Return to/);
      expect(screen.getByRole('button', {
        name: 'Allow access', description: /Read-only access.*Business Demo & Co.*Return to app\.invalid/,
      })).toBe(allow);
      expect(screen.getByRole('button', { name: 'Cancel', description: /existing connections unchanged/ })).toBeTruthy();
      expect(save.checked).toBe(false);
      expect(screen.getByTestId('consent-cannot').textContent).toMatch(/can’t approve, publish or schedule posts.*authorised team member.*Calendar/);
      fireEvent.click(save);
      expect(choice.textContent).toContain('Read, save drafts and look up destinations. No media import. No draft deletion.');
      fireEvent.click(screen.getByRole('checkbox', { name: /Import pictures/ }));
      expect(choice.textContent).toContain('Import media from public links. No draft deletion.');
      fireEvent.click(screen.getByRole('checkbox', { name: /Permanently delete/ }));
      expect(screen.getByRole('button', {
        name: 'Allow access', description: /Import media.*Permanently delete any assistant’s waiting drafts and their replies.*Business Demo & Co.*Return to app\.invalid/,
      })).toBe(allow);
      fireEvent.click(save);
      expect(choice.textContent).toContain('Read-only access');
      expect(choice.textContent).not.toMatch(/Import media|Permanently delete/);
      expect(request.mock.calls.length).toBe(0);
    } finally { page.unmount(); }
  });

  it.each([
    ['mcp:read', true],
    ['mcp:read mcp:write', false],
  ] as const)('describes fixed read-only access without a live choice (%s, saves %s)', (scope, saves) => {
    consent.scope = scope;
    status.draftSave = saves;
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(page.container.textContent).not.toMatch(/Leave unticked|save individual posts|Discord|Pinterest|pictures and videos from public links/);
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Your choice' })).toBeNull();
      expect(screen.getByRole('button', {
        name: 'Allow access', description: /Read-only access.*can’t contact.*Business Demo & Co.*Return to app\.invalid/,
      })).toBeTruthy();
    } finally {
      consent.scope = 'mcp:read mcp:write';
      status.draftSave = true;
      page.unmount();
    }
  });

  it.each([
    ['http://127.0.0.1:33418/callback?client=sample', '127.0.0.1', true],
    ['https://return.invalid/callback?client=sample', 'return.invalid', false],
    ['example://desktop.invalid/callback?client=sample', 'desktop.invalid', false],
    ['example:/callback?client=sample', '', false],
    ['', '', false],
  ] as const)('repeats only the business and checked destination for %s', (address, host, local) => {
    const previous = app.redirectUrl;
    app.redirectUrl = address;
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByRole('checkbox'));
      const identity = screen.getByTestId('consent-workspace');
      const destination = screen.getByTestId('consent-destination');
      expect(Array.from(identity.querySelectorAll('bdi'), node => node.textContent))
        .toEqual([status.consent.account, status.workspace?.name]);
      expect(Array.from(destination.querySelectorAll('bdi'), node => node.textContent))
        .toEqual([status.workspace?.name, ...(host ? [host] : [])]);
      expect(destination.textContent).not.toContain(status.consent.account);
      expect(screen.getByRole('status').contains(destination)).toBe(false);
      expect(screen.getByRole('status').textContent).toContain('Read, save drafts');
      expect(page.container.textContent).not.toMatch(/33418|callback|client=|wrong\.invalid|https?:|example:/);
      if (host) {
        const target = screen.getByTestId('consent-return').textContent;
        expect(target).toContain('Return to ' + host);
        expect(destination.textContent).toContain(target);
        expect(target?.includes('an app on this computer')).toBe(local);
        if (local) expect(target).toContain('just started connecting from that app');
      } else {
        expect(screen.queryByTestId('consent-return')).toBeNull();
        expect(destination.textContent).not.toMatch(/Return to|on this computer/);
      }
    } finally {
      app.redirectUrl = previous;
      page.unmount();
    }
  });

  it.each(['Allow access', 'Cancel'])('locks all choices and both actions while %s is pending', async name => {
    let finish!: (response: Response) => void;
    request.mockReset().mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByRole('checkbox'));
      const decision = screen.getByRole('button', { name });
      fireEvent.click(decision);
      for (const control of [...screen.getAllByRole('checkbox'), ...screen.getAllByRole('button')]) {
        expect(control.hasAttribute('disabled')).toBe(true);
        fireEvent.click(control);
      }
      expect(request).toHaveBeenCalledTimes(1);
      await act(async () => { finish(new Response(null, { status: 409 })); });
      expect(screen.getByTestId('consent-allow').hasAttribute('disabled')).toBe(true);
      expect(screen.getByTestId('consent-deny').hasAttribute('disabled')).toBe(false);
    } finally { page.unmount(); }
  });

  it('includes write access only after the owner opts in', async () => {
    request.mockReset().mockRejectedValueOnce(new Error('offline'));
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Allow access' }));
      await screen.findByRole('alert');
      expect(JSON.parse(request.mock.calls[0][1].body).kanosena_connector).toEqual({ ...consent, allowWrite: true, allowDelete: false, allowImport: false, consentCheck: status.consent.check, revision: status.consent.revision });
    } finally {
      page.unmount();
    }
  });

  it('limits the choice to this connection and explains how to reduce prior access', () => {
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      const text = page.container.textContent;
      expect(text).toContain('Read-only access. This connection can’t');
      expect(text).not.toMatch(/This app can’t|To change permissions, reconnect/);
      expect(text).toContain('Cancel leaves existing connections unchanged');
      expect(text).toContain('closing this page before choosing');
      expect(text).toContain('Closing it after approval won’t undo it');
      expect(text).toContain('Older entries with the same name can still have wider access');
      expect(text).toMatch(/Reconnecting may add another connection.*first disconnect unwanted entries.*AI assistants → Connected apps/);
      expect(text).toMatch(/can’t tell.*apart.*disconnect them all before reconnecting/);
      expect(text).toContain('Each team member manages their own connections for each business');
    } finally {
      page.unmount();
    }
  });

  it('identifies the requesting app and explains access across the current workspace', () => {
    const html = renderConsent(false);
    expect(html).toContain('Sample &amp; Co');
    expect(html).toContain('app.invalid');
    expect(html).not.toContain('wrong.invalid');
    expect(html).toContain('Demo &amp; Co');
    expect(html).toContain(status.consent.account);
    expect(html).not.toContain(status.consent.check);
    expect(html).toContain('connected Discord servers for channel names and IDs');
    expect(html).not.toMatch(/Pinterest|people to mention|refresh a connection/i);
    expect(html).not.toContain('Anyone with the new link can view the copy');
    expect(html).toContain('Checks may fetch media links');
    expect(html).toContain('Shortening links can send the URLs and your business ID to the link service');
    expect(html).toMatch(/draft, scheduled, published and failed posts in your calendar/i);
    expect(html).not.toMatch(/pictures and videos from public links/i);
    expect(html).toContain('save individual posts as drafts, without replies');
    expect(html).not.toMatch(/permanently delete waiting drafts/i);
    expect(html).toContain('publish or schedule');
    expect(html).toContain('change or delete scheduled or published posts');
    expect(html).toContain('An authorised team member can schedule drafts in Calendar');
  });

  it.each([[true, false], [false, true], [true, true], [false, false]])(
    'requires separate opt-ins (delete %s, import %s) and clears both on untick', async (remove, upload) => {
      request.mockReset().mockRejectedValueOnce(new Error('offline'));
      const page = render(createElement(ConsentPage, { logged: true }));
      try {
        const save = screen.getByRole('checkbox');
        fireEvent.click(save);
        const deletion = () => screen.getByRole('checkbox', { name: /Permanently delete waiting drafts.*any assistant.*past connections.*replies.*undo/ });
        const media = () => screen.getByRole('checkbox', { name: /Import pictures.*source receives a request.*Anyone with the new link can view the copy.*replace the imported file/ });
        for (const extra of [deletion(), media()]) {
          expect((extra as HTMLInputElement).checked).toBe(false);
          fireEvent.click(extra);
        }
        fireEvent.click(save);
        expect(screen.getAllByRole('checkbox')).toHaveLength(1);
        fireEvent.click(save);
        if (remove) fireEvent.click(deletion());
        if (upload) fireEvent.click(media());
        fireEvent.click(screen.getByTestId('consent-allow'));
        await screen.findByRole('alert');
        expect(JSON.parse(request.mock.calls[0][1].body).kanosena_connector).toMatchObject({
          allowWrite: true, allowDelete: remove, allowImport: upload,
        });
      } finally { page.unmount(); }
    }
  );

  it('offers scheduling only where the server does, says it can’t see the chat, and clears it on untick', async () => {
    request.mockReset().mockRejectedValue(new Error('offline'));
    status.scheduling = { leastNoticeMinutes: 15, postsADay: 30 };
    const page = render(createElement(ConsentPage, { logged: true }));
    const cannot = () => screen.getByTestId('consent-cannot').textContent;
    const sent = async (call: number) => {
      fireEvent.click(screen.getByTestId('consent-allow'));
      await waitFor(() => expect(request).toHaveBeenCalledTimes(call));
      await screen.findByRole('alert');
      return JSON.parse(request.mock.calls[call - 1][1].body).kanosena_connector;
    };
    try {
      const save = screen.getByRole('checkbox');
      fireEvent.click(save);
      const schedule = () => screen.getByRole('checkbox', {
        name: /Schedule the drafts it saves, without you pressing Schedule.*can’t see that chat, so it can’t check.*email you each time.*15 minutes ahead, up to 30 a day/,
      }) as HTMLInputElement;
      expect(schedule().checked).toBe(false);
      expect(screen.getByRole('status').textContent).toContain('No scheduling.');
      expect(cannot()).toContain('can’t approve, publish or schedule');
      fireEvent.click(schedule());
      expect(screen.getByRole('status').textContent).toContain('Schedule the drafts it saves.');
      expect(cannot()).toContain('can’t post at once, or change or stop a scheduled post');
      expect(cannot()).not.toContain('can’t approve, publish or schedule');
      expect(await sent(1)).toMatchObject({ allowWrite: true, allowSchedule: true });
      fireEvent.click(save);
      expect(cannot()).toContain('can’t approve, publish or schedule');
      fireEvent.click(save);
      expect(schedule().checked).toBe(false);
      expect(await sent(2)).not.toHaveProperty('allowSchedule');
    } finally {
      status.scheduling = undefined;
      page.unmount();
    }
  });

  it('hides unavailable choices after ticking saves', () => {
    status.mediaImport = status.draftDelete = false;
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByRole('checkbox'));
      expect(screen.getAllByRole('checkbox')).toHaveLength(1);
      expect(screen.queryByText(/Optional extras/)).toBeNull();
      expect(screen.getByRole('status').textContent).not.toMatch(/media import|draft deletion/);
    } finally {
      status.mediaImport = status.draftDelete = true;
      page.unmount();
    }
  });

  it('omits media import when it is absent from the draft catalogue', () => {
    status.mediaImport = false;
    try {
      expect(renderConsent(true)).not.toMatch(/pictures and videos from public links|changes to drafts and media/);
    } finally {
      status.mediaImport = true;
    }
  });

  it.each([[false, false], [false, true], [true, true]])(
    'describes only enabled lookups (Discord %s, Pinterest %s)', (discord, pinterest) => {
      const previous = status.lookups;
      try {
        status.lookups = { discord, pinterest };
        const html = renderConsent(false);
        expect(html.includes('Discord servers')).toBe(discord);
        expect(html.includes('Pinterest accounts for board names and IDs')).toBe(pinterest);
        expect(html.includes('destination lookups')).toBe(discord || pinterest);
      } finally {
        status.lookups = previous;
      }
    }
  );

  it.each([undefined, { id: '', name: 'Demo' }, { id: 'other', name: '  ' }])(
    'allows cancellation but refuses access without a named organisation (%j)',
    (workspace) => {
      const previous = status.workspace;
      status.workspace = workspace;
      request.mockReset();
      const page = render(createElement(ConsentPage, { logged: true }));
      try {
        const allow = screen.getByRole('button', { name: 'Allow access' });
        expect(allow.hasAttribute('disabled')).toBe(true);
        expect(screen.queryByTestId('consent-destination')).toBeNull();
        expect(screen.queryByRole('status')).toBeNull();
        fireEvent.click(allow);
        expect(request).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(false);
      } finally {
        status.workspace = previous;
        page.unmount();
      }
    }
  );

  it('requires a fresh choice when another tab switches the business', async () => {
    request.mockReset().mockResolvedValueOnce(new Response(null, { status: 409 }));
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      const allow = screen.getByRole('button', { name: 'Allow access' });
      fireEvent.click(allow);
      expect((await screen.findByRole('alert')).textContent).toContain('organisation changed');
      expect(allow.hasAttribute('disabled')).toBe(true);
      expect(screen.queryByTestId('consent-destination')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
      expect(JSON.parse(request.mock.calls[0][1].body).organization_id).toBe('org-q');
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      page.unmount();
    }
  });

  // OURS (2026-12-15): refuse unbound choices and suppress late callbacks.
  it('allows only Cancel when the session check is missing', () => {
    const previous = status.consent.check;
    status.consent.check = '';
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      expect(screen.getByTestId('consent-allow').hasAttribute('disabled')).toBe(true);
      expect(screen.getByTestId('consent-deny').hasAttribute('disabled')).toBe(false);
    } finally {
      status.consent.check = previous;
      page.unmount();
    }
  });

  it('does not follow an approval after a same-business login change', async () => {
    request.mockReset().mockResolvedValueOnce(Response.json({ redirect: '#wrong-login' }));
    recheck.mockReset().mockResolvedValueOnce({ ...status, consent: { ...status.consent, check: 'b'.repeat(64) } });
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByTestId('consent-allow'));
      expect((await screen.findByRole('alert')).textContent).toContain('sign-in');
      expect(screen.getByTestId('consent-allow').hasAttribute('disabled')).toBe(true);
      expect(window.location.hash).toBe('');
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      page.unmount();
      window.location.hash = '';
    }
  });

  it('keeps an approved callback on hold if the final sign-in check fails', async () => {
    request.mockReset().mockResolvedValueOnce(Response.json({ redirect: '#unconfirmed' }));
    recheck.mockReset().mockRejectedValueOnce(new Error('offline'));
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByTestId('consent-allow'));
      expect((await screen.findByRole('alert')).textContent).toContain('Check Connected apps');
      expect(screen.getByTestId('consent-allow').hasAttribute('disabled')).toBe(true);
      expect(window.location.hash).toBe('');
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      page.unmount();
      window.location.hash = '';
    }
  });

  it('ignores a reply after leaving consent and allows a fresh decision', async () => {
    let resolve!: (response: Response) => void;
    request.mockReset().mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }))
      .mockResolvedValueOnce(Response.json({ redirect: '#fresh' }));
    recheck.mockReset().mockResolvedValue(status);
    const page = render(createElement(ConsentPage, { logged: true }));
    try {
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByTestId('consent-allow'));
      page.rerender(createElement(ConsentPage, { logged: false }));
      page.rerender(createElement(ConsentPage, { logged: true }));
      await act(async () => { resolve(Response.json({ redirect: '#old' })); });
      expect(window.location.hash).toBe('');
      expect(recheck).not.toHaveBeenCalled();
      expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
      fireEvent.click(screen.getByTestId('consent-allow'));
      await waitFor(() => expect(window.location.hash).toBe('#fresh'));
      expect(recheck).toHaveBeenCalledTimes(1);
    } finally {
      page.unmount();
      window.location.hash = '';
    }
  });

  it('explains who can receive unpublished work before approval, even with profile sharing off', () => {
    const text = renderConsent(false);
    const warning = 'Even with read-only access, this app and its provider can receive your team’s unpublished posts and media links.';
    expect(text).toContain(warning);
    expect(text.indexOf(warning)).toBeLessThan(text.indexOf('data-testid="consent-allow"'));
    expect(text).not.toContain('contact details');
    expect(renderConsent(true)).toContain('Shared business facts can include contact details.');
  });

  it('mentions checked facts, sources and writing preferences only when shared', () => {
    const shared = renderConsent(true);
    expect(shared).toContain('checked business facts, their sources and any writing preferences');
    expect(shared).toContain('change your business profile');
    expect(renderConsent(false)).not.toMatch(/business facts|sources|writing preferences|business profile/i);
  });
});

describe('consent screen return address', () => {
  it('uses the checked address of an app that registered itself', () => {
    expect(returnPlace(returnAddress('pcd_abc', 'https://claude.ai/api/mcp/auth_callback', null))).toEqual({
      host: 'claude.ai',
      loopback: false,
    });
  });

  it('uses the address saved on any other app, not the one in the link', () => {
    const back = returnPlace(
      returnAddress('pca_abc', 'https://claude.ai/api/mcp/auth_callback', 'https://evil.example/callback')
    );
    expect(back.host).toBe('evil.example');
  });

  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'shows the local return host %s with the warning and no port, path or query',
    (host) => {
      const target = returnAddress('pcd_abc', `http://${host}:33418/callback?client=sample`, null);
      expect(returnPlace(target)).toEqual({ host, loopback: true });
    }
  );

  it('names nothing when there is no address', () => {
    expect(returnPlace(returnAddress('pca_abc', 'https://claude.ai/x', null)).host).toBe('');
  });
});

describe('consent screen answer', () => {
  it('adds our issuer to the answer, allowed or denied (RFC 9207)', () => {
    const allowed = new URL(
      withIssuer('https://chatgpt.com/connector_platform_oauth_redirect?code=abc&state=s1', 'https://app.kanosena.com')
    );
    expect(allowed.searchParams.get('iss')).toBe('https://app.kanosena.com');
    expect(allowed.searchParams.get('code')).toBe('abc');
    expect(allowed.searchParams.get('state')).toBe('s1');
    const denied = new URL(withIssuer('https://claude.ai/api/mcp/auth_callback?error=access_denied', 'https://app.kanosena.com'));
    expect(denied.searchParams.get('iss')).toBe('https://app.kanosena.com');
  });

  it('keeps an app on this computer and other address types working', () => {
    expect(new URL(withIssuer('http://127.0.0.1:7777/oauth/callback?code=x', 'https://app.kanosena.com')).searchParams.get('iss')).toBe(
      'https://app.kanosena.com'
    );
    expect(withIssuer('cursor://anysphere.cursor-mcp/oauth/callback?code=x', 'https://app.kanosena.com')).toContain(
      'iss=https%3A%2F%2Fapp.kanosena.com'
    );
    expect(withIssuer('https://claude.ai/cb?code=x')).toBe('https://claude.ai/cb?code=x');
  });
});
