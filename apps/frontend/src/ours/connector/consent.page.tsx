'use client';
// OURS (2026-12-14): show validated permissions and require a separate choice for writes.
// OURS (2026-12-12): the consent screen of the assistant connector. Claude (or another MCP
// app) sends the owner here to sign in and allow access. It says plainly what
// the app can and can't do, and where the owner goes back to. It uses
// upstream's OAuth endpoints (GET /oauth/authorize to check the request,
// POST /oauth/authorize to allow or deny); only the screen is ours, so
// upstream's own screen at /oauth/authorize is left as it is.
import { connectionGuidance } from './assistant.setup';
import { FC, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR, { SWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Logo } from '@gitroom/frontend/components/new-layout/logo';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useConnectorStatus } from '@gitroom/frontend/ours/connector/connector.hooks';

interface Consent {
  resource: string;
  scope: 'mcp:read' | 'mcp:read mcp:write';
}

interface OAuthRequest {
  connector?: Consent;
  app: { name: string; description?: string | null; redirectUrl?: string | null };
}

const useOAuthParams = () => {
  const searchParams = useSearchParams();
  return useMemo(() => {
    const pick = (key: string) => searchParams.get(key) || undefined;
    return {
      client_id: pick('client_id'),
      response_type: pick('response_type'),
      state: pick('state'),
      redirect_uri: pick('redirect_uri'),
      code_challenge: pick('code_challenge'),
      code_challenge_method: pick('code_challenge_method'),
      kanosena_connector: '1',
      resource: searchParams.getAll('resource').length === 1 ? pick('resource') : undefined,
      scope: searchParams.getAll('scope').length > 1 ? '' : searchParams.get('scope') ?? undefined,
    };
  }, [searchParams]);
};

// upstream checks the client, its redirect address and PKCE before anything is shown
const useOAuthRequest = (params: ReturnType<typeof useOAuthParams>) => {
  const fetch = useFetch();
  const query = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][]
  ).toString();
  return useSWR<OAuthRequest>(
    params.client_id && params.resource && params.response_type === 'code' ? `ours-connector-consent-${query}` : null,
    async () => {
      const res = await fetch(`/oauth/authorize?${query}`);
      if (!res.ok) {
        throw new Error((await readError(res)) || 'This connection request isn’t valid.');
      }
      return res.json();
    },
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
};

// Where upstream really sends the owner after they choose (POST
// /oauth/authorize): a self-registered client (pcd_) goes back to the address
// it asked for, which upstream checked against the ones it registered; any
// other app goes back to the address saved on the app, whatever the link says.
export const returnAddress = (clientId?: string, redirectUri?: string, savedRedirect?: string | null) =>
  clientId?.startsWith('pcd_') ? redirectUri : savedRedirect || undefined;

// RFC 9207: every answer carries our issuer, so the app knows it came from us
// (we say so in our OAuth metadata, authorization_response_iss_parameter_supported).
export const withIssuer = (redirect: string, issuer?: string) => {
  if (!issuer) return redirect;
  try {
    const url = new URL(redirect);
    url.searchParams.set('iss', issuer);
    return url.toString();
  } catch {
    return redirect;
  }
};

// Where the owner goes back to after choosing. A loopback address is an app
// on this computer, which any program could pretend to be, so it says so.
export const returnPlace = (redirectUri?: string) => {
  try {
    const url = new URL(redirectUri || '');
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return { host: loopback ? 'an app on this computer' : url.hostname, loopback };
  } catch {
    return { host: '', loopback: false };
  }
};

const Frame: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-1 items-center justify-center p-[20px] text-newTextColor">
    <div className="w-full max-w-[480px] flex flex-col items-center gap-[24px]">
      <Logo />
      <div className="w-full rounded-[16px] border border-newBorder bg-newBgColor p-[28px] mobile:p-[20px] flex flex-col gap-[20px]">
        {children}
      </div>
    </div>
  </div>
);

const primary = 'flex-1 h-[42px] rounded-[8px] bg-btnPrimary text-white text-[15px] font-[600] disabled:opacity-50';
const secondary = 'flex-1 h-[42px] rounded-[8px] border border-newBorder text-[15px] font-[500] hover:bg-newBgLineColor disabled:opacity-50';

const Problem: FC<{ message: string }> = ({ message }) => (
  <Frame>
    <h1 className="text-[20px] font-[600]" data-testid="consent-problem">
      We can’t connect this app
    </h1>
    <p className="text-[15px] leading-[1.6] text-textItemBlur">{message}</p>
  </Frame>
);

// OURS (2026-12-15): only the approval body carries the displayed session check.
export const consentChoice = (
  consent: Consent, save: boolean, login?: { check: string; revision: string },
  extras = { allowDelete: false, allowImport: false }
) => {
  const allowWrite = !!login && save && consent.scope === 'mcp:read mcp:write';
  return {
    ...(login ? { consentCheck: login.check, revision: login.revision } : {}),
    resource: consent.resource, scope: consent.scope, allowWrite,
    allowDelete: allowWrite && extras.allowDelete,
    allowImport: allowWrite && extras.allowImport,
  };
};

export const reviewQuery = (params: { client_id?: string; redirect_uri?: string; code_challenge?: string }, scope: string) =>
  new URLSearchParams({
    consent: '2', client_id: params.client_id || '', redirect_uri: params.redirect_uri || '',
    code_challenge: params.code_challenge || '', scope,
  }).toString();

const SignedIn: FC<{
  consent: Consent;
  params: ReturnType<typeof useOAuthParams>;
  appName: string;
  savedRedirect?: string | null;
}> = ({ params, appName, savedRedirect, consent }) => {
  const [allowWrite, setAllowWrite] = useState(false);
  const [allowDelete, setAllowDelete] = useState(false);
  const [allowImport, setAllowImport] = useState(false);
  const fetch = useFetch();
  const { data: connector, error: connectorError, recheck } = useConnectorStatus(reviewQuery(params, consent.scope));
  const login = connector?.consent;
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    const leave = () => { active.current = false; };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', restore);
    return () => {
      leave();
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [switched, setSwitched] = useState(false);
  const current = connector?.workspace;
  const workspace = current?.id && current.name?.trim() && login?.account?.trim() &&
    /^[a-f0-9]{64}$/.test(login.check) && /^[a-f0-9]{64}$/.test(login.revision) ? current : null;
  const [error, setError] = useState('');
  const back = returnPlace(returnAddress(params.client_id, params.redirect_uri, savedRedirect));

  const choose = useCallback(
    async (action: 'approve' | 'deny') => {
      if (!active.current || submitting || (action === 'approve' && (!workspace || switched))) return;
      const stop = (message: string) => {
        setSwitched(true);
        setError(message);
        setSubmitting(false);
      };
      setSubmitting(true);
      setError('');
      const res = await fetch('/oauth/authorize', {
        method: 'POST',
        body: JSON.stringify({
          client_id: params.client_id,
          state: params.state,
          action,
          kanosena_connector: consentChoice(consent, allowWrite && !!connector.draftSave,
            action === 'approve' ? login : undefined, {
              allowDelete: allowDelete && !!connector.draftDelete, allowImport: allowImport && !!connector.mediaImport,
            }),
          ...(action === 'approve' && workspace ? { organization_id: workspace.id } : {}),
          ...(params.redirect_uri ? { redirect_uri: params.redirect_uri } : {}),
          ...(params.code_challenge ? { code_challenge: params.code_challenge } : {}),
          ...(params.code_challenge_method ? { code_challenge_method: params.code_challenge_method } : {}),
        }),
      }).catch((): null => null);
      if (!active.current) return;
      if (res?.status === 409) {
        return stop('Your sign-in, permissions or organisation changed. Reload this page and review them before allowing access.');
      }
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (!active.current) return;
      if (body?.redirect) {
        if (action === 'approve') {
          const latest = await recheck().catch((): null => null);
          if (!active.current) return;
          if (!latest?.on || latest.consent?.check !== login?.check) {
            return stop('We couldn’t confirm your sign-in and permissions after approval. Check Connected apps under AI assistants before trying again.');
          }
        }
        window.location.href = withIssuer(body.redirect, connector?.issuer);
        return;
      }
      // The server may already have accepted the decision. Never repeat it
      // automatically or claim the connection succeeded after a lost reply.
      const problem = res && !res.ok ? await readError(res) : null;
      if (!active.current) return;
      setError(problem || 'We couldn’t confirm your choice. Please check Connected apps under AI assistants before trying again.');
      setSubmitting(false);
    },
    [fetch, params, connector, login, recheck, submitting, switched, workspace, consent, allowWrite, allowDelete, allowImport]
  );

  if (connectorError) {
    return <Problem message="We couldn’t load this page. Please try again." />;
  }
  if (!connector) {
    return (
      <Frame>
        <div className="h-[220px] rounded-[10px] bg-newBgLineColor animate-pulse" aria-busy="true" />
      </Frame>
    );
  }
  if (!connector.on) {
    return <Problem message={`Connecting AI assistants to ${brand.name} isn’t available yet.`} />;
  }

  const locked = submitting || switched || !workspace;
  const checkbox = 'mt-[3px] size-[18px] shrink-0 focus-visible:ring-2';
  return (
    <Frame>
      <h1 className="text-[22px] font-[600] leading-[1.3] [overflow-wrap:anywhere]" data-testid="consent-heading">
        Connect <bdi>{appName}</bdi> to {brand.name}?
      </h1>
      <p className="text-[15px] leading-[1.5] [overflow-wrap:anywhere]" data-testid="consent-workspace">
        {workspace ? (
          <>You’re signed in as <bdi>{login.account}</bdi>. This connection is for <strong><bdi>{workspace.name}</bdi></strong>. Check both before you continue.</>
        ) : (
          'We couldn’t confirm your account and business. Reload this page before allowing access.'
        )}
      </p>
      {back.host && (
        <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="consent-return">
          After you choose, you’ll return to <bdi className="font-[600] text-newTextColor [overflow-wrap:anywhere]">{back.host}</bdi>.
          {back.loopback && ' Only allow this if you started connecting from an app on this computer just now.'}
        </p>
      )}
      <div className="flex flex-col gap-[8px]">
        <p className="text-[15px] leading-[1.5]">
          Even with read-only access, this app and its provider can receive your team’s unpublished posts and media links.
          {connector.profileShared && ' Shared business facts can include contact details.'}
        </p>
        <p className="text-[15px] font-[600]">This connection can</p>
        <ul className="flex flex-col gap-[6px] text-[15px] leading-[1.5] list-disc ps-[20px]" data-testid="consent-can">
          <li>view your connected channels, posting rules, media library and upload status</li>
          <li>read draft, scheduled, published and failed posts in your calendar, including their settings</li>
          {connector.profileShared && <li>read checked business facts, their sources and any writing preferences</li>}
        </ul>
      </div>
      {consent.scope === 'mcp:read mcp:write' && connector.draftSave && (
        <div className="flex flex-col gap-[8px] text-[15px] leading-[1.5]">
          <label className="flex items-start gap-[8px] font-[600]">
            <input type="checkbox" className={checkbox} disabled={locked} checked={allowWrite}
              onChange={(event) => {
                setAllowWrite(event.target.checked);
                setAllowDelete(false);
                setAllowImport(false);
              }} aria-describedby="draft-permissions" />
            Allow draft saves{(connector.lookups?.discord || connector.lookups?.pinterest) && ' and destination lookups'}
          </label>
          <div id="draft-permissions" className="ps-[26px]">
            This connection can save individual posts as drafts, without replies, during an active plan or trial.
            {connector.lookups?.discord && ' It can ask connected Discord servers for channel names and IDs.'}
            {connector.lookups?.pinterest && ' It can ask connected Pinterest accounts for board names and IDs.'}
            {' '}Checks may fetch media links. Shortening links can send them to another service.
          </div>
          {allowWrite && (connector.draftDelete || connector.mediaImport) && (
            <fieldset className="flex flex-col gap-[12px] ps-[26px]">
              <legend className="pb-[8px] font-[600]">Optional extras · you can save drafts without these</legend>
              {connector.mediaImport && (
                <label className="flex items-start gap-[8px]">
                  <input type="checkbox" className={checkbox} checked={allowImport} disabled={locked}
                    onChange={event => setAllowImport(event.target.checked)} />
                  <span><strong>Import pictures and videos from public links.</strong> The source receives a request.
                    Anyone with the new link can view the copy. Adjusting it can replace the imported file.</span>
                </label>
              )}
              {connector.draftDelete && (
                <label className="flex items-start gap-[8px]">
                  <input type="checkbox" className={checkbox} checked={allowDelete} disabled={locked}
                    onChange={event => setAllowDelete(event.target.checked)} />
                  <span><strong>Permanently delete waiting drafts</strong> saved for this business by any assistant, including past connections,
                    along with any replies on those drafts. You can’t undo this.</span>
                </label>
              )}
            </fieldset>
          )}
        </div>
      )}
      {!allowWrite && <p className="text-[15px] font-[600]">Read-only access. This connection can’t contact connected platforms, upload media, save drafts or delete them.</p>}
      <div className="flex flex-col gap-[8px]">
        <p className="text-[15px] font-[600]">This connection can’t</p>
        <ul className="flex flex-col gap-[6px] text-[15px] leading-[1.5] list-disc ps-[20px]" data-testid="consent-cannot">
          <li>publish or schedule posts. An authorised team member can schedule drafts in Calendar.</li>
          <li>change or delete scheduled or published posts</li>
          {connector.profileShared && <li>change your business profile</li>}
          <li>see your password or payment details</li>
        </ul>
      </div>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        Your choice applies only to this connection. {connectionGuidance}
      </p>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        Cancel leaves existing connections unchanged. So does closing this page before choosing. Closing it after approval won’t undo it.
      </p>
      {error && (
        <p className="text-[14px] text-red-500" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-[12px]">
        <button type="button" className={secondary} disabled={submitting} onClick={() => choose('deny')} data-testid="consent-deny">
          Cancel
        </button>
        <button type="button" className={primary} disabled={submitting || !workspace || switched} onClick={() => choose('approve')} data-testid="consent-allow">
          Allow access
        </button>
      </div>
    </Frame>
  );
};

export const ConsentPage: FC<{ logged: boolean }> = ({ logged }) => {
  const params = useOAuthParams();
  const { data, error } = useOAuthRequest(params);

  if (!params.client_id || !params.response_type || !params.resource) {
    return <Problem message="This link is missing some details. Start connecting again from the app." />;
  }
  if (params.response_type !== 'code') {
    return <Problem message="This app asked to connect in a way we don’t support." />;
  }
  if (error) {
    return <Problem message={(error as Error).message} />;
  }
  if (!data) {
    return (
      <Frame>
        <div className="h-[160px] rounded-[10px] bg-newBgLineColor animate-pulse" aria-busy="true" />
      </Frame>
    );
  }

  if (data.connector?.resource !== params.resource ||
      !['mcp:read', 'mcp:read mcp:write'].includes(data.connector.scope)) {
    return <Problem message="We couldn’t confirm the requested permissions. Start connecting again from the app." />;
  }
  const appName = data.app?.name?.trim() || 'this app';
  if (!logged) {
    return (
      <Frame>
        <h1 className="text-[22px] font-[600] leading-[1.3] [overflow-wrap:anywhere]" data-testid="consent-heading">
          Connect <bdi>{appName}</bdi> to {brand.name}
        </h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Sign in first. You’ll come straight back here to see what this app can do before you allow access.
        </p>
        <div className="flex">
          <button
            type="button"
            className={primary}
            data-testid="consent-sign-in"
            onClick={() => {
              window.location.href = `/auth/login?returnUrl=${encodeURIComponent(window.location.href)}`;
            }}
          >
            Sign in to {brand.name}
          </button>
        </div>
      </Frame>
    );
  }
  // A fresh review must never inherit an earlier tab or login's cached status.
  return (
    <SWRConfig key={JSON.stringify(params)} value={{ provider: () => new Map() }}>
      <SignedIn consent={data.connector} params={params} appName={appName} savedRedirect={data.app?.redirectUrl} />
    </SWRConfig>
  );
};
