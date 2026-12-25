// OURS (2026-12-14): new grants use connector-specific codes and tokens.
// OURS: the AI assistant connector (MCP). Customers add Kanosena to Claude (or
// another MCP app) and ask it to write posts; every post it saves waits for
// the owner's approval in the app. Off unless OURS_MCP_CONNECTOR=true.
//
// Sign-in reuses upstream's OAuth server (/oauth/register, /oauth/token, its
// revocable grants and Approved Apps). What is ours: the MCP address, the tools it
// offers, the discovery documents (built from the public backend URL with its
// /api path kept, which upstream's start.mcp.ts drops) and the consent screen.

// The customer-facing name, in the MCP server info and the consent screen.
export const connectorName = (env: NodeJS.ProcessEnv = process.env) =>
  (env.NEXT_PUBLIC_BRAND_NAME || 'Kanosena').trim() || 'Kanosena';

export const connectorOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.OURS_MCP_CONNECTOR === 'true';

// The assistant can read the business profile (and the brand memory's style
// notes when memory is on), so posts use checked facts. On with the
// connector; OURS_MCP_CONNECTOR_PROFILE=false switches it off.
export const connectorProfileOn = (env: NodeJS.ProcessEnv = process.env) =>
  connectorOn(env) && env.OURS_MCP_CONNECTOR_PROFILE !== 'false';

// Upstream's own MCP routes (/mcp, /mcp/:apiKey, /mcp-oauth-*, /sse/:apiKey)
// accept ordinary OAuth tokens with upstream's whole toolset (AI images,
// deleting any post), so they stay off while ours is on, unless
// OURS_UPSTREAM_MCP=true. With the connector off, nothing changes.
export const upstreamMcpOn = (env: NodeJS.ProcessEnv = process.env) =>
  !connectorOn(env) || env.OURS_UPSTREAM_MCP === 'true';

// OURS (2026-12-15): keep the public API restriction on self-registered
// clients. Their ordinary tokens cannot be used on the connector either.
export const connectorOnlyToken = (
  authorization: { oauthApp?: { dynamic?: boolean | null } | null },
  env = process.env
) => connectorOn(env) && !!authorization.oauthApp?.dynamic;

export const CONNECTOR_PATH = '/connector';
export const CONNECTOR_SCOPES = ['mcp:read', 'mcp:write'];

const trimSlash = (url: string) => url.replace(/\/+$/, '');
const list = (value?: string) => (value || '').split(',').map((v) => v.trim()).filter(Boolean);

// The backend as the outside world reaches it, e.g. https://app.kanosena.com/api
export const backendUrl = (env: NodeJS.ProcessEnv = process.env) =>
  trimSlash((env.NEXT_PUBLIC_BACKEND_URL || '').trim());

export const frontendUrl = (env: NodeJS.ProcessEnv = process.env) =>
  trimSlash((env.FRONTEND_URL || '').trim());

// What the customer pastes into Claude: https://app.kanosena.com/api/connector
export const connectorUrl = (env: NodeJS.ProcessEnv = process.env) =>
  backendUrl(env) + CONNECTOR_PATH;

// Our authorisation server is identified by the backend's origin, so its
// RFC 8414 metadata sits at the root: /.well-known/oauth-authorization-server.
// On the live site the Worker sends that root path to the backend
// (ours/deploy/cloudflare/src/index.ts).
export const issuer = (env: NodeJS.ProcessEnv = process.env) =>
  new URL(backendUrl(env)).origin;

// The same, or undefined while NEXT_PUBLIC_BACKEND_URL is missing or not a full
// address (the connector then doesn't start; see startConnector).
export const issuerIfSet = (env: NodeJS.ProcessEnv = process.env) => {
  try {
    return issuer(env);
  } catch {
    return undefined;
  }
};

// ChatGPT's app directory checks the domain with this text before listing an
// app (upstream's variable name, spelling included).
export const openAiChallenge = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OPENAI_APP_CHALLANGE || '').trim();

// RFC 9728 path-inserted location of the protected resource metadata, which
// the 401 points to: /.well-known/oauth-protected-resource/api/connector
export const resourceMetadataPath = (env: NodeJS.ProcessEnv = process.env) =>
  '/.well-known/oauth-protected-resource' + new URL(connectorUrl(env)).pathname;

// Our consent screen. Its path starts with /oauth/authorize so upstream's
// proxy lets signed-out visitors open it (they sign in and come back).
export const CONSENT_PATH = '/oauth/authorize-connector';

export const authorizationServerMetadata = (env: NodeJS.ProcessEnv = process.env) => ({
  issuer: issuer(env),
  authorization_endpoint: frontendUrl(env) + CONSENT_PATH,
  token_endpoint: backendUrl(env) + '/oauth/token',
  registration_endpoint: backendUrl(env) + '/oauth/register',
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
  code_challenge_methods_supported: ['S256'],
  scopes_supported: CONNECTOR_SCOPES,
  // RFC 9207: our consent screen adds `iss` (this issuer) to every answer it
  // sends back, allowed or denied (consent.page.tsx). ChatGPT then uses its
  // stable callback address, and no client can be tricked into sending our
  // code to another server.
  authorization_response_iss_parameter_supported: true,
  service_documentation: frontendUrl(env) + '/connect-claude',
});

export const protectedResourceMetadata = (env: NodeJS.ProcessEnv = process.env) => ({
  resource: connectorUrl(env),
  authorization_servers: [issuer(env)],
  scopes_supported: CONNECTOR_SCOPES,
  bearer_methods_supported: ['header'],
  resource_name: connectorName(env),
});

// A link that opens Claude's "Add custom connector" dialog with our name and
// address filled in. The customer still reviews and confirms it there.
// https://claude.com/docs/connectors/building/directory-vs-custom
export const claudeInstallLink = (env: NodeJS.ProcessEnv = process.env) => {
  const url = new URL('https://claude.ai/customize/connectors');
  url.searchParams.set('modal', 'add-custom-connector');
  url.searchParams.set('connectorName', connectorName(env));
  url.searchParams.set('connectorUrl', connectorUrl(env));
  return url.toString();
};

// Where the owner reviews what the assistant saved.
export const reviewUrl = (env: NodeJS.ProcessEnv = process.env) =>
  frontendUrl(env) + '/connect-claude';

// OURS (2026-12-20): platforms the app shows but a platform review still
// limits, e.g. "threads,tiktok,linkedin-page", set beside HIDDEN_PROVIDERS. The
// assistant is told so instead of treating them as ready.
export const restrictedProviders = (env: NodeJS.ProcessEnv = process.env) => list(env.OURS_RESTRICTED_PROVIDERS);

export const RESTRICTED_NOTE =
  'Limited until the platform finishes reviewing this app. Connecting may fail or be limited to test accounts, and posts may stay private until the review passes.';

// OURS (2026-12-22): an app on the owner's own computer, such as Claude Code,
// opens a free port each time it signs in, so for those addresses only the
// port may differ from the registered one (RFC 8252, section 7.3).
const LOOPBACK = /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d{1,5})?(?=[/?]|$)/;
export const registeredRedirect = (registered: string[], uri?: string) =>
  !!uri && (registered.includes(uri) ||
    (URL.canParse(uri) && LOOPBACK.test(uri) && registered.some((r) => LOOPBACK.test(r) && r.replace(LOOPBACK, '$1') === uri.replace(LOOPBACK, '$1'))));

// OURS (2026-12-23): letting an assistant schedule a draft after the owner
// says yes in the chat (connector.schedule.service.ts). The server can't see the chat,
// so this is a standing permission and only for the businesses named here, by
// ID. There is no value for every business on purpose: our privacy policy
// tells customers an assistant can never schedule.
export const schedulingBusinesses = (env: NodeJS.ProcessEnv = process.env) =>
  connectorOn(env) ? list(env.OURS_MCP_CONNECTOR_SCHEDULE) : [];

export const schedulingAllowed = (orgId: string, env: NodeJS.ProcessEnv = process.env) =>
  schedulingBusinesses(env).includes(orgId);

// What the consent screen tells the owner, and connector.schedule.service.ts enforces.
export const SCHEDULING_LIMITS = { leastNoticeMinutes: 15, postsADay: 30 };

// The platforms it works on, e.g. "facebook". None when unset. Leave out one
// with its own posting panel or a charge for each post
// (ours/docs/assistant-scheduling.md).
export const schedulingPlatforms = (env: NodeJS.ProcessEnv = process.env) =>
  list(env.OURS_MCP_CONNECTOR_SCHEDULE_PLATFORMS);
