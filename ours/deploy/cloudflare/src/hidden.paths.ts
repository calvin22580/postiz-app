// OURS: paths of the app that are not for visitors, and the few path
// rewrites the Worker makes on the way to the container.
//
// Upstream's API serves its Swagger reference at /docs (with /docs-json and
// /docs-yaml), which names Postiz, so the Worker answers "not found" for
// /api/docs and everything under it before the request reaches the app.
// /api/ours/health counts late and failed posts for our alerts (alerts.ts),
// which ask the container directly, so visitors get "not found" there too.
// The check reads the path the way the container's nginx does: every %XX
// decoded as a byte (also %2F, and bytes that are not UTF-8), repeated
// slashes merged, and "." and ".." segments resolved. Express matches routes
// whatever their letter case, so the check ignores case too.
const HIDDEN = ['/api/docs', '/api/ours/health'];

const decodeBytes = (pathname: string) =>
  pathname.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

const segments = (pathname: string) => decodeBytes(pathname).split('/');

// The path nginx routes and proxies.
export function normalisePath(pathname: string): string {
  const kept: string[] = [];
  for (const segment of segments(pathname)) {
    if (!segment || segment === '.') continue;
    if (segment === '..') kept.pop();
    else kept.push(segment);
  }
  return '/' + kept.join('/');
}

// OAuth discovery documents live at the root of the site (RFC 8414, RFC 9728),
// and so does ChatGPT's domain check file, but the backend that serves them is
// under /api. The assistant connector
// (libraries/nestjs-libraries/src/ours/connector) answers them there. The same
// goes for the short address of an owner's counted link, /go/<code>
// (libraries/nestjs-libraries/src/ours/brought). A path
// with "." or ".." segments is never rewritten, so it cannot step out of
// /api/.well-known into another /api route.
export function containerPath(pathname: string): string {
  if (segments(pathname).some((segment) => segment === '.' || segment === '..')) return pathname;
  if (/^\/go\/[a-z0-9]+\/?$/i.test(pathname)) return `/api/ours${pathname}`;
  return pathname.startsWith('/.well-known/oauth-authorization-server') ||
    pathname.startsWith('/.well-known/oauth-protected-resource') ||
    pathname === '/.well-known/openai-apps-challenge'
    ? `/api${pathname}`
    : pathname;
}

// The address the Worker asks the container for. The path is set on its own,
// so a path starting with "//" stays a path and is never read as a host.
export function containerUrl(incoming: URL): URL {
  const target = new URL(`http://${incoming.host}`);
  target.pathname = containerPath(incoming.pathname);
  target.search = incoming.search;
  return target;
}

export function isHiddenPath(request: Request): boolean {
  const incoming = new URL(request.url);
  // as the visitor sent it, and as the container will receive it
  return [incoming.pathname, containerUrl(incoming).pathname].some((path) => {
    const seen = normalisePath(path).toLowerCase();
    return HIDDEN.some((prefix) => seen === prefix || seen.startsWith(prefix + '/') || seen.startsWith(prefix + '-'));
  });
}

export function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}
