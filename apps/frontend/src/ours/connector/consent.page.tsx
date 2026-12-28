'use client';
// OURS (2026-12-23): a separate tick for scheduling, where the server offers it.
// OURS (2026-12-15): keep the identity, disclosures and current choice together.
// OURS (2026-12-14): show validated permissions and require a separate choice for writes.
// OURS (2026-12-12): the consent screen of the assistant connector. Claude (or another MCP
// app) sends the owner here to sign in and allow access. It says plainly what
// the app can and can't do, and where the owner goes back to. It uses
// upstream's OAuth endpoints (GET /oauth/authorize to check the request,
// POST /oauth/authorize to allow or deny); only the screen is ours, so
// upstream's own screen at /oauth/authorize is left as it is.
import { type Consent, consentChoice, reviewQuery, withIssuer } from '@gitroom/helpers/ours/consent.form';
import { connectionGuidance } from './assistant.setup';
import { FC, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR, { SWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Logo } from '@gitroom/frontend/components/new-layout/logo';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useConnectorStatus } from '@gitroom/frontend/ours/connector/connector.hooks';

export { consentChoice, reviewQuery, withIssuer };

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

// Where the owner goes back to after choosing. A loopback address is an app
// on this computer, which any program could pretend to be, so it says so.
export const returnPlace = (redirectUri?: string) => {
  try {
    const url = new URL(redirectUri || '');
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    // OURS (2026-12-15): show the return hostname for desktop clients too.
    return { host: url.hostname, loopback };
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

const Problem: FC<{ message: string }> = ({ message }) => (
  <Frame>
    <h1 className="text-[20px] font-[600]" data-testid="consent-problem">
      We can’t connect this app
    </h1>
    <p className="text-[15px] leading-[1.6] text-textItemBlur">{message}</p>
  </Frame>
);

const SignedIn: FC<{
  consent: Consent;
  params: ReturnType<typeof useOAuthParams>;
  appName: string;
  savedRedirect?: string | null;
}> = ({ params, appName, savedRedirect, consent }) => {
  const [allowWrite, setAllowWrite] = useState(false);
  const [allowDelete, setAllowDelete] = useState(false);
  const [allowImport, setAllowImport] = useState(false);
  const [allowSchedule, setAllowSchedule] = useState(false);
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
              allowSchedule: allowSchedule && !!connector.scheduling,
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
    [fetch, params, connector, login, recheck, submitting, switched, workspace, consent, allowWrite, allowDelete, allowImport, allowSchedule]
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
  const offersDrafts = consent.scope === 'mcp:read mcp:write' && connector.draftSave;
  const destinations = connector.lookups?.discord || connector.lookups?.pinterest;
  const returnDetails = back.host && (
    <>
      <p><span className="text-textItemBlur">Return to</span> <bdi className="font-semibold">{back.host}</bdi></p>
      {back.loopback && <p className="w-full text-sm">This address points to an app on this computer. Only allow access if you just started connecting from that app.</p>}
    </>
  );
  const unconfirmed = 'We couldn’t confirm your account and business. Reload this page before allowing access.';
  // Global styles suppress outlines, and WebKit drops box shadows on native checkboxes.
  const focus = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-newTextColor focus-visible:!outline-offset-2';
  const checkbox = 'size-5 shrink-0 accent-btnPrimary ' + focus;
  const button = 'min-h-[44px] flex-[1_0_auto] rounded-lg px-3 py-2 font-semibold disabled:opacity-50 ' + focus;
  return (
    <main className="m-auto w-full min-w-0 max-w-[74rem] sm:p-3 text-newTextColor [overflow-wrap:anywhere]">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-3 bg-newBgColorInner p-3 text-sm sm:text-[0.9375rem] sm:leading-[1.45] sm:rounded-2xl sm:border sm:border-newBorder sm:px-6 sm:pb-4">
        <div aria-hidden="true" className="[&>*]:!mt-0 [&>*]:!size-[44px] [&>*]:!min-h-0 [&>*]:!min-w-0 [&_svg]:size-[44px]">
          <Logo />
        </div>
        <h1 className="self-center text-xl font-bold sm:text-2xl" data-testid="consent-heading">
          Connect <bdi>{appName}</bdi> to {brand.name}?
        </h1>
        <div className="col-span-full flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-xl bg-newBgColor px-3 py-2">
          <div data-testid="consent-workspace"
            className={workspace ? 'grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 md:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]' : ''}>
            {workspace ? (
              <>
                <span className="text-textItemBlur">Account</span>
                <bdi className="font-semibold">{login.account}</bdi>
                <span className="text-textItemBlur md:ms-4">Business</span>
                <strong><bdi>{workspace.name}</bdi></strong>
              </>
            ) : (
              unconfirmed
            )}
          </div>
          {returnDetails && (
            <div className="flex flex-wrap items-baseline gap-1 md:contents" data-testid="consent-return">
              {returnDetails}
            </div>
          )}
        </div>
        <div className="col-span-full grid gap-3 md:grid-cols-2 md:gap-x-6">
          <section className="space-y-1.5">
            <h2 className="text-lg font-semibold">What the app can read</h2>
            <p>
              Even with read-only access, this app and its provider can receive your team’s unpublished posts and media links.
              {connector.profileShared && ' Shared business facts can include contact details.'}
            </p>
            <ul className="list-disc space-y-1 ps-5" data-testid="consent-can">
              <li>It can view connected channels, posting rules, media library and upload status.</li>
              <li>It can read draft, scheduled, published and failed posts in your calendar, including their settings.</li>
              {connector.profileShared && <li>It can read checked business facts, their sources and any writing preferences.</li>}
            </ul>
          </section>
          {offersDrafts && (
            <section className="md:col-start-2 md:row-span-2 md:row-start-1 md:border-s md:border-newBorder md:ps-6">
              <h2 className="text-lg font-semibold">Choose access</h2>
              <p id="draft-choice">The app also asks to save drafts. Leave unticked for read-only access.</p>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 py-1 font-semibold">
                <input type="checkbox" className={checkbox} disabled={locked} checked={allowWrite}
                  onChange={(event) => {
                    setAllowWrite(event.target.checked);
                    setAllowDelete(false);
                    setAllowImport(false);
                    setAllowSchedule(false);
                  }} aria-describedby="draft-choice draft-permissions" />
                Allow draft saves{destinations && ' and destination lookups'}
              </label>
              <div id="draft-permissions" className="space-y-1 text-sm">
                <p>
                  If ticked, the app can save individual posts as drafts, without replies. Saves need a connected channel and an active plan or trial.
                  {connector.lookups?.discord && ' It can ask connected Discord servers for channel names and IDs.'}
                  {connector.lookups?.pinterest && ' It can ask connected Pinterest accounts for board names and IDs.'}
                </p>
                <p>Checks may fetch media links for attachments{connector.mediaImport && ' even without import'}. Shortening links can send the URLs and your business ID to the link service.</p>
              </div>
              {allowWrite && (connector.draftDelete || connector.mediaImport || connector.scheduling) && (
                <fieldset className="mt-3 min-w-0 space-y-2 text-sm">
                  <legend className="pb-1 font-semibold">Optional extras · you can save drafts without these</legend>
                  {connector.mediaImport && (
                    <label className="flex min-h-[44px] cursor-pointer items-start gap-2">
                      <input type="checkbox" className={checkbox} checked={allowImport} disabled={locked}
                        onChange={event => setAllowImport(event.target.checked)} />
                      <span><strong>Import pictures and videos from public links.</strong> The source receives a request.
                        Anyone with the new link can view the copy. Adjusting it can replace the imported file.</span>
                    </label>
                  )}
                  {connector.draftDelete && (
                    <label className="flex min-h-[44px] cursor-pointer items-start gap-2">
                      <input type="checkbox" className={checkbox} checked={allowDelete} disabled={locked}
                        onChange={event => setAllowDelete(event.target.checked)} />
                      <span><strong>Permanently delete waiting drafts</strong> from any assistant in this business, including past connections,
                        and all replies on those drafts. You can’t undo this.</span>
                    </label>
                  )}
                  {connector.scheduling && (
                    <label className="flex min-h-[44px] cursor-pointer items-start gap-2">
                      <input type="checkbox" className={checkbox} checked={allowSchedule} disabled={locked}
                        onChange={event => setAllowSchedule(event.target.checked)} />
                      <span><strong>Schedule the drafts it saves, without you pressing Schedule.</strong> The app is told to show you each post
                        and wait for your yes in the chat. {brand.name} can’t see that chat, so it can’t check. We’ll email you each time.
                        Posts must be at least {connector.scheduling.leastNoticeMinutes} minutes ahead, up to {connector.scheduling.postsADay} a day.</span>
                    </label>
                  )}
                </fieldset>
              )}
            </section>
          )}
          <section className={offersDrafts ? 'md:col-start-1 md:row-start-2' : ''} data-testid="consent-cannot">
            <h2 className="text-lg font-semibold">{allowSchedule ? 'What the app can’t do' : 'Scheduling stays with your team'}</h2>
            <p className="mt-1">
              {allowSchedule ? (
                <><strong>This connection can’t post at once, or change or stop a scheduled post.</strong> You can stop one in Calendar at any time before it goes out.</>
              ) : (
                <><strong>This connection can’t approve, publish or schedule posts.</strong> An authorised team member can schedule drafts in Calendar after review.</>
              )}
            </p>
            <p className="mt-1">
              It can’t change or delete scheduled or published posts{connector.profileShared && ', change your business profile'} or see your password or payment details.
            </p>
          </section>
        </div>
        <div className="col-span-full space-y-2 border-t border-newBorder pt-2 text-sm text-textItemBlur">
          <p><strong className="text-newTextColor">Your choice applies only to this connection.</strong> {connectionGuidance}</p>
          <p id="consent-cancel">Cancel leaves existing connections unchanged. So does closing this page before choosing. Closing it after approval won’t undo it.</p>
        </div>
        {error && (
          <p className="col-span-full text-sm text-red-800 dark:text-red-300" role="alert">
            {error}
          </p>
        )}
        <div className="col-span-full flex flex-wrap items-center gap-3 rounded-xl bg-newBgColor p-3">
          <div className="min-w-0 flex-[1_1_22rem]" id="consent-decision">
            {!workspace && <p>{unconfirmed}</p>}
            {workspace && !switched && (
              <>
                {offersDrafts && <h2 className="font-semibold">Your choice</h2>}
                <div id="consent-choice" role={offersDrafts ? 'status' : undefined} aria-atomic={offersDrafts || undefined}>
                  {allowWrite ? (
                    <p>
                      <strong>{destinations ? 'Read, save drafts and look up destinations.' : 'Read and save drafts.'}</strong>
                      {connector.mediaImport && (allowImport ? ' Import media from public links.' : ' No media import.')}
                      {connector.draftDelete && (allowDelete ? ' Permanently delete any assistant’s waiting drafts and their replies.' : ' No draft deletion.')}
                      {connector.scheduling && (allowSchedule ? ' Schedule the drafts it saves.' : ' No scheduling.')}
                    </p>
                  ) : (
                    <p><strong>Read-only access.</strong> This connection can’t contact connected platforms, upload media, save drafts or delete them.</p>
                  )}
                </div>
                <div className="mt-2 space-y-1 md:hidden" data-testid="consent-destination">
                  <p><span className="text-textItemBlur">Business</span> <strong><bdi>{workspace.name}</bdi></strong></p>
                  {returnDetails}
                </div>
              </>
            )}
          </div>
          <div className="flex flex-[1_1_18rem] flex-wrap gap-3 md:max-w-[19rem]">
            <button type="button" aria-describedby="consent-cancel" className={button + ' border border-newTextColor/50 hover:bg-newBgLineColor'}
              disabled={submitting} onClick={() => choose('deny')} data-testid="consent-deny">
              Cancel
            </button>
            <button type="button" className={button + ' bg-btnPrimary text-white'} aria-describedby="consent-decision"
              disabled={locked} onClick={() => choose('approve')} data-testid="consent-allow">
              Allow access
            </button>
          </div>
        </div>
      </div>
    </main>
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
