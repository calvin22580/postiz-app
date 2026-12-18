// OURS (2026-12-16): maintenance is closed on first contact. Neither HTTP
// nor the minute tick may launch or replace a combined publishing worker.
// OURS (2026-12-18): offline prototype entry, moved here from index.ts. It is
// not the Worker's `main` and must not become it: check-maintenance.mjs
// refuses any deploy whose entry imports it. See maintenance.md.
import { Maintenance, type Readiness, type SettlementAuthority } from './maintenance';
import { DurableObject } from 'cloudflare:workers';

// Changed from 'app' on 20/11/2026: a settings-API edit left the 'app'
// instance without a container (ctx.container undefined) even after
// redeploys, so the app now runs in a fresh instance.
const INSTANCE_NAME = 'app-2';
const PORT = 5000;
// Longer than the 1-minute cron, so the container never idles out between ticks.
const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
// Memory is most of the bill. The app uses about 2 GiB (2.5 GiB at most, at
// start-up), so 3 GiB leaves room (cut from 4 GiB on 11/12/2026). The disk
// stays at 16 GB because Cloudflare needs it to be at least the image size
// (about 8 GB). CPU is billed only when used, so fewer vCPUs would save nothing.
// Changing the size also requires a controlled transition.
const INSTANCE = { vcpu: 1, memoryMib: 3072, diskMb: 16000 };

type Env = {
  APP: DurableObjectNamespace<AppContainer>;
  SETTLEMENT?: SettlementAuthority;
} & Record<string, unknown>;

export class AppContainer extends DurableObject<Env> {
  private readonly gate: Maintenance;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container!;
    this.gate = new Maintenance(
      ctx,
      async () => {
        const image = container.images.base;
        return { image, fingerprint: await fingerprint(image, containerEnv(env)) };
      },
      async boot => {
        container.start({
          image: boot.image,
          labels: { boot: boot.id },
          instance: INSTANCE,
          enableInternet: true,
          env: { ...containerEnv(env), OURS_MANAGED_BOOT: boot.id },
        });
        await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
      },
      (boot, signal, serving) => checkReadiness(container, boot.id, signal, serving),
      () => env.SETTLEMENT,
    );
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() =>
        container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS)
      );
    }
  }

  // Private Durable Object RPC only. No HTTP control route.
  hold() { return this.gate.hold(); }
  maintenance() { return this.gate.status(); }
  advance(challenge: string) { return this.gate.advance(challenge); }

  async fetch(request: Request): Promise<Response> {
    const incoming = new URL(request.url);
    const headers = new Headers(request.headers);
    // Keep the public host so the app builds correct links and redirects.
    headers.set('Host', incoming.host);
    headers.set('X-Forwarded-Proto', 'https');
    headers.set('X-Forwarded-Host', incoming.host);
    const target = new URL(containerPath(incoming.pathname) + incoming.search, `http://${incoming.host}`);
    let pending: Promise<Response> | undefined;
    try {
      await this.gate.admit(() => {
        pending = this.ctx.container!.getTcpPort(PORT).fetch(new Request(target, {
          method: request.method, headers, body: request.body, redirect: 'manual',
        }));
      });
      if (!pending) {
        return new Response('Maintenance in progress', {
          status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '60' },
        });
      }
      const response = await pending;
      if (request.method !== 'GET' || !request.headers.get('accept')?.includes('text/html') ||
          response.status < 502 || response.status > 504) return response;
      await response.body?.cancel();
    } catch {
      return holdingPage(true);
    }
    return holdingPage(false);
  }

  async keepAlive(): Promise<void> {
    const container = this.ctx.container!;
    if (container.running) await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    if (!await this.gate.admit()) await this.gate.drain();
  }
}

// Private, read-only probes. Check both nginx upstreams and the actual
// orchestrator process. No incoming request data goes to the probe ports.
async function checkReadiness(
  container: Container, id: string, signal: AbortSignal, serving: boolean,
): Promise<Readiness> {
  async function probe(port: number, path: string): Promise<boolean> {
    const response = await container.getTcpPort(port).fetch('http://localhost' + path, {
      signal, redirect: 'manual',
    }).catch(() => null);
    try {
      if (port === 3002 && response && (response.headers.get('x-managed-boot') !== id ||
          response.status === 503)) throw Error('Orchestrator failed');
      if (response?.status !== (port === 3002 ? 204 : 200)) {
        if (serving) throw Error('Lost serving upstream');
        return false;
      }
      if (path === '/api/' && await response.text() !== 'App is running!') {
        throw Error('Unexpected backend');
      }
      return true;
    } finally {
      if (response && !response.bodyUsed) void response.body?.cancel().catch(() => {});
    }
  }

  // A definitive failure must not wait on another port or response body.
  const checks = await Promise.all([
    probe(3002, '/kanosena-ready'), probe(PORT, '/api/'), probe(PORT, '/favicon.ico'),
  ]);
  return checks.every(Boolean) ? 'ready' : 'waiting';
}

function containerEnv(env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key !== 'SETTLEMENT' && key !== 'OURS_MANAGED_BOOT' && typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

// A hash of the image, the instance size and every value passed to the
// container, so a changed secret or size closes admission without the
// secret itself being stored.
async function fingerprint(image: string, env: Record<string, string>): Promise<string> {
  const sorted = Object.keys(env).sort().map((key) => [key, env[key]]);
  const data = new TextEncoder().encode(JSON.stringify([image, sorted, INSTANCE]));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function holdingPage(failed: boolean): Response {
  const message = failed
    ? 'The app is having trouble starting. Please try again in a few minutes.'
    : 'The app is starting up. This page will refresh by itself.';
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="15"><title>Starting up</title>
<style>body{font-family:system-ui,sans-serif;background:#f7f7f5;color:#1d2322;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.25rem;font-weight:600;margin:0 0 .5rem}p{margin:0;line-height:1.5;color:#4a5452}</style>
</head><body><main><h1>Just a moment</h1><p>${message}</p></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '15', 'cache-control': 'no-store' },
  });
}

// OAuth discovery documents live at the root of the site (RFC 8414, RFC 9728),
// and so does ChatGPT's domain check file, but the backend that serves them is
// under /api. The assistant connector
// (libraries/nestjs-libraries/src/ours/connector) answers them there.
function containerPath(pathname: string): string {
  return pathname.startsWith('/.well-known/oauth-authorization-server') ||
    pathname.startsWith('/.well-known/oauth-protected-resource') ||
    pathname === '/.well-known/openai-apps-challenge'
    ? `/api${pathname}`
    : pathname;
}

// Any other host on this Worker (the old app.steadylamp.com address) gets a
// permanent redirect to the same path on FRONTEND_URL. 308 keeps the method.
function redirectToCanonical(request: Request, env: Env): Response | undefined {
  if (typeof env.FRONTEND_URL !== 'string' || !env.FRONTEND_URL) return undefined;
  const canonical = new URL(env.FRONTEND_URL);
  const url = new URL(request.url);
  if (url.host === canonical.host) return undefined;
  url.protocol = canonical.protocol;
  url.host = canonical.host;
  return Response.redirect(url.toString(), 308);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return redirectToCanonical(request, env) ?? env.APP.getByName(INSTANCE_NAME).fetch(request);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(env.APP.getByName(INSTANCE_NAME).keepAlive());
  },
} satisfies ExportedHandler<Env>;
