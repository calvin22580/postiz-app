// OURS: security headers on every app response, added at the
// Worker so upstream's Next.js and Express code stays untouched. A header
// the app already sets is kept. X-Powered-By only names the framework, so
// it is dropped. kanosena.com's own Worker sets the same headers.
const DEFAULTS: [string, string][] = [
  // HTTPS only, for a year. No includeSubDomains or preload: those reach
  // other kanosena.com hosts and are hard to undo.
  ['Strict-Transport-Security', 'max-age=31536000'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
];

export function withSecurityHeaders(response: Response): Response {
  // A WebSocket upgrade or other informational answer is passed on untouched.
  if (response.status < 200 || (response as { webSocket?: unknown }).webSocket) return response;
  const secured = new Response(response.body, response);
  for (const [name, value] of DEFAULTS) {
    if (!secured.headers.has(name)) secured.headers.set(name, value);
  }
  secured.headers.delete('X-Powered-By');
  return secured;
}
