// OURS (2026-12-15): share the consent form fields and redirect with the HTTP tests.
export interface Consent {
  resource: string;
  scope: 'mcp:read' | 'mcp:read mcp:write';
}

// OURS (2026-12-15): only the approval body carries the displayed session check.
export const consentChoice = (
  consent: Consent, save: boolean, login?: { check: string; revision: string },
  extras: { allowDelete: boolean; allowImport: boolean; allowSchedule?: boolean } = { allowDelete: false, allowImport: false }
) => {
  const allowWrite = !!login && save && consent.scope === 'mcp:read mcp:write';
  return {
    ...(login ? { consentCheck: login.check, revision: login.revision } : {}),
    resource: consent.resource, scope: consent.scope, allowWrite,
    allowDelete: allowWrite && extras.allowDelete,
    allowImport: allowWrite && extras.allowImport,
    // OURS (2026-12-23): sent only when chosen, on the screens that offer it.
    ...(allowWrite && extras.allowSchedule ? { allowSchedule: true } : {}),
  };
};

export const reviewQuery = (params: { client_id?: string; redirect_uri?: string; code_challenge?: string }, scope: string) =>
  new URLSearchParams({
    consent: '2', client_id: params.client_id || '', redirect_uri: params.redirect_uri || '',
    code_challenge: params.code_challenge || '', scope,
  }).toString();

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
